const $ = (selector, within = document) => within.querySelector(selector);
const todos = 'todos';
const { tamanhoIndefinido, limiteQuantidade } = RegrasDaSacola;
const chaveSacola = 'lipe-imports-sacola-v1';
const dinheiro = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const produtosPorId = new Map(catalogo.map((peca) => [peca.id, peca]));
const grade = $('#product-grid');
const detalhes = $('#product-dialog');
const sacola = $('#cart-dialog');
const busca = $('#search-dialog');
const filtros = [...document.querySelectorAll('[data-filter]')];
const gruposDeFiltro = document.querySelectorAll('[data-subfilters]');
const menuCatalogo = document.querySelectorAll('.site-nav [data-jump]');
const cabecalhoLoja = $('.site-header');
const botaoSacola = $('#open-cart');
const formularioPedido = $('#checkout-form');
const faixaMarcas = $('.brands-track');
if (faixaMarcas) {
  const repeticao = faixaMarcas.firstElementChild.cloneNode(true);
  repeticao.setAttribute('aria-hidden', 'true');
  faixaMarcas.append(repeticao);
}

let departamentoAtivo = todos;
let termoBusca = '';
let pecaAberta = null;
let produtos = catalogo;
let usuarioLoja = null;
let favoritosLoja = new Set();
let itens = recuperarSacola();
let filaDaSacola = Promise.resolve();
let mostrarFotoDoModelo;

function atualizarCabecalho() {
  cabecalhoLoja.toggleAttribute('data-scrolled', window.scrollY > 24);
}

window.addEventListener('scroll', atualizarCabecalho, { passive: true });
atualizarCabecalho();

function imagem(nome) {
  return 'assets/images/' + nome + '.webp';
}

function capaDaPeca(peca) {
  return peca.fotos?.[0]?.src ?? imagem(peca.imagem);
}

function formatarPreco(centavos) {
  return typeof centavos === 'number' ? dinheiro.format(centavos / 100) : 'Valor sob consulta';
}

function normalizar(texto) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function linkWhatsApp(mensagem) {
  return 'https://wa.me/' + numeroDaLoja + '?text=' + encodeURIComponent(mensagem);
}

function recuperarSacola() {
  try {
    return RegrasDaSacola.limpar(produtosPorId, JSON.parse(localStorage.getItem(chaveSacola) || '[]'));
  } catch {
    return [];
  }
}

function guardarSacolaVisitante(linhas) {
  try {
    localStorage.setItem(chaveSacola, JSON.stringify(linhas));
  } catch {
    // A sacola continua disponível nesta página se o armazenamento estiver bloqueado.
  }
}

function preencherTamanhos(campo, peca, modelo, selecionado = tamanhoIndefinido) {
  const tamanhos = RegrasDaSacola.tamanhos(peca, modelo);
  const opcoes = [new Option('Confirmar com a loja', tamanhoIndefinido)];
  for (const tamanho of tamanhos) opcoes.push(new Option(tamanho, tamanho));
  campo.replaceChildren(...opcoes);
  campo.value = selecionado;
  campo.closest('label').hidden = !tamanhos.length;
}

function atualizarBotoesFavoritos() {
  for (const botao of document.querySelectorAll('[data-favorite]')) {
    const peca = produtosPorId.get(botao.dataset.favorite);
    if (!peca) continue;
    const salvo = favoritosLoja.has(peca.id);
    botao.setAttribute('aria-pressed', String(salvo));
    botao.setAttribute('aria-label', (salvo ? 'Remover dos favoritos: ' : 'Salvar nos favoritos: ') + peca.nome);
  }
}

function aplicarEstadoConta(estado) {
  usuarioLoja = estado.usuario;
  favoritosLoja = new Set(estado.favoritos);
  itens = usuarioLoja ? RegrasDaSacola.limpar(produtosPorId, estado.sacola) : recuperarSacola();
  atualizarBotoesFavoritos();
  renderizarSacola();
  document.dispatchEvent(new Event('lipe-conta'));
}

function mostrarDetalhes(peca) {
  pecaAberta = peca;
  $('#detail-feedback').hidden = true;
  $('#detail-category').textContent = departamentos[peca.departamento].nome;
  $('#detail-title').textContent = peca.nome;
  $('#detail-description').textContent = peca.descricao;
  const campoModelo = $('#detail-model');
  const modelos = peca.variantes ?? [];
  campoModelo.replaceChildren(...modelos.map((opcao) => new Option(opcao.nome, opcao.id)));
  $('#detail-model-label').hidden = !modelos.length;
  $('#detail-favorite').dataset.favorite = peca.id;
  atualizarBotoesFavoritos();

  const galeria = $('#detail-gallery');
  const foto = $('#detail-image');
  const opcoes = peca.fotos ?? (peca.fotoOriginal
    ? [
        { src: imagem(peca.imagem), alt: peca.alt, rotulo: 'No modelo' },
        { src: imagem(peca.fotoOriginal), alt: peca.altOriginal, rotulo: 'Foto da loja' },
      ]
    : [{ src: imagem(peca.imagem), alt: peca.alt }]);

  const mostrarFoto = (indice) => {
    const opcao = opcoes[indice];
    foto.src = opcao.src;
    foto.alt = opcao.alt || peca.nome;
    for (const botao of galeria.children) {
      botao.setAttribute('aria-pressed', String(Number(botao.dataset.foto) === indice));
    }
  };

  galeria.replaceChildren();
  galeria.hidden = opcoes.length < 2;
  if (opcoes.length > 1) {
    for (const [indice, opcao] of opcoes.entries()) {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.dataset.foto = indice;
      botao.setAttribute('aria-label', opcao.rotulo || 'Mostrar foto ' + (indice + 1));
      const miniatura = document.createElement('img');
      miniatura.src = opcao.src;
      miniatura.alt = '';
      botao.append(miniatura);
      if (opcao.rotulo) {
        const rotulo = document.createElement('span');
        rotulo.textContent = opcao.rotulo;
        botao.append(rotulo);
      }
      botao.addEventListener('click', () => mostrarFoto(indice));
      galeria.append(botao);
    }
  }
  mostrarFotoDoModelo = () => {
    const modelo = campoModelo.value;
    const opcao = RegrasDaSacola.variante(peca, modelo);
    $('#detail-price').textContent = formatarPreco(RegrasDaSacola.preco(peca, modelo));
    preencherTamanhos($('#detail-size'), peca, modelo);
    mostrarFoto(Math.max(0, opcoes.findIndex((cada) => cada.src === opcao?.foto)));
  };
  mostrarFotoDoModelo();
  const origem = $('#detail-source');
  origem.hidden = !peca.origem;
  if (peca.origem) origem.href = peca.origem;
  else origem.removeAttribute('href');
  detalhes.showModal();
}

function cartaoProduto(peca) {
  const cartao = $('#product-template').content.firstElementChild.cloneNode(true);
  const botaoFoto = $('.product-photo', cartao);
  const foto = $('img', botaoFoto);
  foto.src = capaDaPeca(peca);
  if (peca.imagemMenor) {
    foto.srcset = imagem(peca.imagemMenor) + ' 480w, ' + foto.src + ' 900w';
    foto.sizes = '(max-width: 680px) 45vw, (max-width: 930px) 30vw, min(22vw, 347px)';
  }
  foto.alt = peca.fotos?.[0]?.alt || peca.alt || peca.nome;
  foto.dataset.enquadramento = peca.enquadramento || '';
  $('.product-reference', cartao).hidden = !peca.referencia;
  botaoFoto.setAttribute('aria-label', 'Ver detalhes de ' + peca.nome);
  botaoFoto.addEventListener('click', () => mostrarDetalhes(peca));

  const titulo = $('.product-title', cartao);
  titulo.textContent = peca.nome;
  titulo.addEventListener('click', () => mostrarDetalhes(peca));
  const valores = (peca.variantes ?? []).map((opcao) => RegrasDaSacola.preco(peca, opcao.id)).filter(Number.isInteger);
  const preco = valores.length ? Math.min(...valores) : peca.preco;
  const temPrecosVariados = valores.length && (valores.length !== peca.variantes.length || valores.some((valor) => valor !== preco));
  $('.product-price', cartao).textContent = (temPrecosVariados ? 'A partir de ' : '') + formatarPreco(preco);
  const favorito = $('.product-favorite', cartao);
  favorito.dataset.favorite = peca.id;

  const comprar = $('.button-product', cartao);
  const temModelos = Boolean(peca.variantes?.length);
  if (temModelos) comprar.textContent = 'Escolher opções';
  comprar.setAttribute('aria-label', (temModelos ? 'Escolher opções de ' : 'Comprar ') + peca.nome);
  comprar.addEventListener('click', () => temModelos ? mostrarDetalhes(peca) : adicionar(peca, tamanhoIndefinido));
  return cartao;
}

function renderizarCatalogo() {
  const palavras = normalizar(termoBusca).split(/\s+/).filter(Boolean);
  const resultados = produtos.filter((peca) => {
    const categoriaCorresponde = departamentoAtivo === todos
      || peca.departamento === departamentoAtivo
      || peca.estilo === departamentoAtivo;
    const texto = normalizar([
      peca.nome, peca.descricao, peca.tags, departamentos[peca.departamento].nome, estilos[peca.estilo]?.nome,
      ...((peca.variantes ?? []).map((opcao) => opcao.nome)),
    ].filter(Boolean).join(' '));
    return categoriaCorresponde && palavras.every((palavra) => texto.includes(palavra));
  });

  grade.replaceChildren(...resultados.map(cartaoProduto));
  atualizarBotoesFavoritos();
  grade.hidden = resultados.length === 0;

  const estilo = estilos[departamentoAtivo];
  const filtroPrincipal = estilo?.departamento ?? departamentoAtivo;
  $('#catalog-title').textContent = departamentos[filtroPrincipal]?.titulo ?? 'Escolha suas peças';
  for (const grupo of gruposDeFiltro) {
    grupo.hidden = grupo.dataset.subfilters !== filtroPrincipal;
  }
  for (const botao of filtros) {
    botao.setAttribute('aria-pressed', String(botao.dataset.filter === departamentoAtivo));
  }
  for (const link of menuCatalogo) {
    if (link.dataset.jump === filtroPrincipal) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }

  $('#catalog-count').textContent = resultados.length === 1 ? '1 peça' : resultados.length + ' peças';
  $('#search-summary').hidden = !termoBusca;
  $('#search-query').textContent = termoBusca ? 'Busca por “' + termoBusca + '”' : '';
  $('#catalog-empty').hidden = resultados.length > 0;
  if (resultados.length > 0) return;

  const assunto = termoBusca || estilo?.consulta || estilo?.nome.toLowerCase() || 'essas peças';
  $('#empty-title').textContent = estilo && !termoBusca ? estilo.nome + ' sob consulta' : 'Nenhuma peça encontrada';
  $('#empty-description').textContent = estilo && !termoBusca
    ? 'Pergunte à loja quais modelos e tamanhos estão disponíveis.'
    : 'Tente outro termo ou pergunte à loja pelo WhatsApp.';
  $('#empty-link').href = linkWhatsApp('Olá, Lipe Imports! Gostaria de saber quais modelos vocês têm de ' + assunto + '.');
}

function irAoCatalogo() {
  $('#catalog-title').focus({ preventScroll: true });
  $('#catalogo').scrollIntoView({ block: 'start' });
}

function categoriaDoEndereco() {
  const ancora = window.location.hash.slice(1);
  if (Object.hasOwn(departamentos, ancora) || Object.hasOwn(estilos, ancora)) return ancora;
  return ancora === 'catalogo' || !ancora ? todos : null;
}

function selecionarCategoria(categoria) {
  departamentoAtivo = categoria;
  const ancora = categoria === todos ? '#catalogo' : '#' + categoria;
  if (window.location.hash !== ancora) history.pushState(null, '', ancora);
  renderizarCatalogo();
}

function abrirCategoriaDoEndereco() {
  const categoria = categoriaDoEndereco();
  if (!categoria) return;
  departamentoAtivo = categoria;
  termoBusca = '';
  renderizarCatalogo();
  if (window.location.hash) $('#catalogo').scrollIntoView({ block: 'start', behavior: 'instant' });
}

function mudarSacola(acao) {
  const tarefa = filaDaSacola.then(async () => {
    await lojaPronta;
    $('#cart-feedback').hidden = true;
    if (usuarioLoja) {
      const estado = await apiLoja('conta/sacola', { metodo: 'POST', dados: acao });
      if (estado.usuario.id === usuarioLoja?.id) {
        itens = RegrasDaSacola.limpar(produtosPorId, estado.sacola);
        renderizarSacola();
      }
    } else {
      itens = RegrasDaSacola.alterar(produtosPorId, itens, acao);
      guardarSacolaVisitante(itens);
      renderizarSacola();
    }
    return true;
  }).catch((erro) => {
    const aviso = $('#cart-feedback');
    aviso.textContent = erro.message;
    aviso.hidden = false;
    renderizarSacola();
    return false;
  });
  filaDaSacola = tarefa;
  return tarefa;
}

async function adicionar(peca, tamanho, modelo = '') {
  await mudarSacola({ tipo: 'adicionar', item: { id: peca.id, tamanho, modelo } });
  if (detalhes.open) detalhes.close();
  if (!sacola.open) sacola.showModal();
}

function restaurarFoco(item, seletor) {
  if (!sacola.open) return;
  const posicao = item ? itens.findIndex((linha) => RegrasDaSacola.mesmaLinha(linha, item)) : -1;
  const linha = $('#cart-items').children[posicao];
  const alvo = linha && $(seletor, linha);
  if (alvo && !alvo.disabled) alvo.focus({ preventScroll: true });
  else if (linha) $('.cart-remove', linha).focus({ preventScroll: true });
  else {
    const proximo = $('#cart-items .cart-remove') || $('#cart-empty button');
    proximo.focus({ preventScroll: true });
  }
}

function linhaDaSacola(item) {
  const peca = produtosPorId.get(item.id);
  const linha = $('#cart-template').content.firstElementChild.cloneNode(true);
  const modelo = RegrasDaSacola.variante(peca, item.modelo);
  const preco = RegrasDaSacola.preco(peca, item.modelo);
  const foto = $('.cart-photo', linha);
  foto.src = modelo?.foto || (peca.imagemMenor ? imagem(peca.imagemMenor) : capaDaPeca(peca));
  foto.dataset.enquadramento = peca.enquadramento || '';
  $('h3', linha).textContent = peca.nome;
  $('.cart-item-variant', linha).hidden = !modelo;
  $('.cart-item-variant', linha).textContent = modelo?.nome ?? '';
  $('.cart-item-price', linha).textContent = formatarPreco(Number.isInteger(preco) ? preco * item.quantidade : null);
  const tamanho = $('select', linha);
  tamanho.setAttribute('aria-label', 'Tamanho de ' + peca.nome);
  preencherTamanhos(tamanho, peca, item.modelo, item.tamanho);
  tamanho.addEventListener('change', async () => {
    const novo = tamanho.value;
    if (await mudarSacola({ tipo: 'tamanho', item, tamanho: novo })) restaurarFoco({ ...item, tamanho: novo }, 'select');
  });

  $('.quantity-value', linha).textContent = item.quantidade;
  for (const botao of linha.querySelectorAll('[data-quantity]')) {
    const passo = Number(botao.dataset.quantity);
    botao.setAttribute('aria-label', (passo < 0 ? 'Diminuir quantidade de ' : 'Aumentar quantidade de ') + peca.nome);
    botao.disabled = passo < 0 ? item.quantidade === 1 : item.quantidade === limiteQuantidade;
    botao.addEventListener('click', async () => {
      if (await mudarSacola({ tipo: 'quantidade', item, passo })) restaurarFoco(item, '[data-quantity="' + passo + '"]');
    });
  }

  const remover = $('.cart-remove', linha);
  remover.setAttribute('aria-label', 'Remover ' + peca.nome + ' da sacola');
  remover.addEventListener('click', async () => {
    const posicao = itens.findIndex((linha) => RegrasDaSacola.mesmaLinha(linha, item));
    if (await mudarSacola({ tipo: 'remover', item })) restaurarFoco(itens[Math.min(posicao, itens.length - 1)], '.cart-remove');
  });
  return linha;
}

function mostrarEtapaSacola(identificacao) {
  const temItens = itens.length > 0;
  $('#cart-title').textContent = identificacao ? 'Finalizar pedido' : 'Sua sacola';
  $('#cart-empty').hidden = temItens;
  $('#cart-items').hidden = !temItens || identificacao;
  $('#cart-checkout').hidden = !temItens || identificacao;
  $('#save-cart-account').hidden = Boolean(usuarioLoja);
  formularioPedido.hidden = !identificacao;
}

function renderizarSacola() {
  const quantidade = itens.reduce((soma, item) => soma + item.quantidade, 0);
  const marcador = $('#bag-count');
  marcador.textContent = quantidade;
  marcador.hidden = quantidade === 0;
  const rotulo = quantidade === 1 ? '1 peça' : quantidade + ' peças';
  botaoSacola.setAttribute('aria-label', 'Sacola, ' + (quantidade ? rotulo : 'vazia'));

  $('#cart-items').replaceChildren(...itens.map(linhaDaSacola));
  mostrarEtapaSacola(quantidade > 0 && !formularioPedido.hidden);
  if (!quantidade) {
    formularioPedido.reset();
    return;
  }

  const subtotal = itens.reduce((soma, item) => {
    return soma + (RegrasDaSacola.preco(produtosPorId.get(item.id), item.modelo) ?? 0) * item.quantidade;
  }, 0);
  $('#cart-total').hidden = subtotal === 0;
  $('#cart-subtotal').textContent = formatarPreco(subtotal);
}

formularioPedido.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const nome = $('#checkout-name').value.trim();
  const cidade = $('#checkout-city').value.trim();
  if (!itens.length || !nome || !cidade) return;
  const pedido = itens.map((item) => {
    const peca = produtosPorId.get(item.id);
    const modelo = RegrasDaSacola.variante(peca, item.modelo);
    const tamanho = RegrasDaSacola.tamanhos(peca, item.modelo).length ? ' (tamanho: ' + item.tamanho + ')' : '';
    return '• ' + item.quantidade + '× ' + peca.nome + (modelo ? ' · ' + modelo.nome : '') + tamanho;
  });
  const mensagem = [
    'Olá, Lipe! Quero comprar estas peças pelo site.',
    '',
    'Nome: ' + nome,
    'Cidade: ' + cidade,
    '',
    ...pedido,
    '',
    'Você pode confirmar a disponibilidade e os valores? Como podemos combinar a entrega ou retirada?',
  ].join('\n');
  window.open(linkWhatsApp(mensagem), '_blank', 'noopener,noreferrer');
});

$('#start-checkout').addEventListener('click', async () => {
  await filaDaSacola;
  if (!itens.length || !sacola.open) return;
  if (usuarioLoja) {
    $('#checkout-name').value ||= usuarioLoja.nome;
    $('#checkout-city').value ||= usuarioLoja.cidade;
  }
  mostrarEtapaSacola(true);
  $('#checkout-name').focus();
});
$('#back-to-cart').addEventListener('click', () => {
  mostrarEtapaSacola(false);
  $('#start-checkout').focus();
});
sacola.addEventListener('close', () => {
  if (sacola.open) return;
  formularioPedido.reset();
  $('#cart-feedback').hidden = true;
  mostrarEtapaSacola(false);
});

for (const botao of filtros) {
  botao.addEventListener('click', () => {
    selecionarCategoria(botao.dataset.filter);
  });
}

for (const link of document.querySelectorAll('[data-jump]')) {
  link.addEventListener('click', (evento) => {
    if (evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
    evento.preventDefault();
    $('#nav-more').open = false;
    termoBusca = '';
    selecionarCategoria(link.dataset.jump);
    irAoCatalogo();
  });
}

window.addEventListener('hashchange', abrirCategoriaDoEndereco);
document.addEventListener('click', (evento) => {
  const mais = $('#nav-more');
  if (mais.open && !mais.contains(evento.target)) mais.open = false;
});
$('#nav-more').addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape') {
    $('#nav-more').open = false;
    $('#nav-more summary').focus();
  }
});

for (const dialogo of document.querySelectorAll('dialog')) {
  for (const botao of dialogo.querySelectorAll('[data-close]')) {
    botao.addEventListener('click', () => dialogo.close());
  }
  let clicouFora = false;
  dialogo.addEventListener('pointerdown', (evento) => { clicouFora = evento.target === dialogo; });
  dialogo.addEventListener('click', (evento) => {
    if (evento.target !== dialogo || !clicouFora) return;
    const area = dialogo.getBoundingClientRect();
    if (evento.clientX < area.left || evento.clientX > area.right
      || evento.clientY < area.top || evento.clientY > area.bottom) dialogo.close();
  });
}

$('#open-search').addEventListener('click', () => {
  $('#search-input').value = termoBusca;
  busca.showModal();
});
$('#search-form').addEventListener('submit', (evento) => {
  evento.preventDefault();
  termoBusca = $('#search-input').value.trim();
  busca.close();
  selecionarCategoria(todos);
  irAoCatalogo();
});
$('#clear-search').addEventListener('click', () => {
  termoBusca = '';
  renderizarCatalogo();
  $('#catalog-title').focus({ preventScroll: true });
});

botaoSacola.addEventListener('click', () => sacola.showModal());
$('#detail-buy').addEventListener('click', () => adicionar(pecaAberta, $('#detail-size').value, $('#detail-model').value));
$('#detail-model').addEventListener('change', () => mostrarFotoDoModelo());

if (categoriaDoEndereco()) abrirCategoriaDoEndereco();
else renderizarCatalogo();
renderizarSacola();
$('#catalog-toolbar').hidden = false;

async function carregarLoja() {
  if (window.location.protocol === 'file:') return;
  const [publico, conta] = await Promise.allSettled([apiLoja('produtos'), apiLoja('conta')]);
  if (publico.status === 'fulfilled' && Array.isArray(publico.value.produtos)) {
    produtos = publico.value.produtos;
    produtosPorId.clear();
    for (const peca of produtos) produtosPorId.set(peca.id, peca);
    renderizarCatalogo();
  }
  if (conta.status === 'fulfilled' && 'usuario' in conta.value) aplicarEstadoConta(conta.value);
  else {
    itens = recuperarSacola();
    renderizarSacola();
  }
}

const lojaPronta = carregarLoja();
