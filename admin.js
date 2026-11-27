const buscar = (seletor, elemento = document) => elemento.querySelector(seletor);
const editor = buscar('#admin-product');
const campo = (nome) => editor.elements.namedItem(nome);
const acesso = buscar('#admin-access');
const trabalho = buscar('#admin-workspace');
const login = buscar('#admin-login');
const configuracao = buscar('#admin-setup');
const formatoPreco = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
let produtosAdmin = [];
let editando = null;
let fotosEditor = [];
let podeConfigurar = false;
let vinculoAutomatico = false;

function aviso(id, mensagem = '') {
  const painel = buscar(id);
  painel.hidden = !mensagem;
  painel.textContent = mensagem;
}

function mostrarAcesso(modo = 'login', mensagem = '') {
  trabalho.hidden = true;
  buscar('#admin-entry').hidden = false;
  buscar('#admin-entry-header').hidden = false;
  acesso.hidden = false;
  login.hidden = modo !== 'login';
  configuracao.hidden = modo !== 'configuracao';
  buscar('#admin-show-setup').hidden = !podeConfigurar;
  buscar('#access-title').textContent = modo === 'configuracao' ? 'Primeiro acesso' : 'Painel da loja';
  buscar('#access-description').textContent = modo === 'configuracao'
    ? vinculoAutomatico ? 'Crie seu acesso ao painel. Em seguida, confirme o vínculo usando sua conta do Crevipa.'
      : 'Informe o código de configuração e escolha os dados de acesso do administrador.'
    : 'Acesse sua conta para gerenciar os produtos da Lipe Imports.';
  aviso('#admin-access-feedback', mensagem);
}

async function atualizarCatalogoAdmin() {
  const estado = await apiLoja('admin/produtos');
  produtosAdmin = estado.produtos;
  listarNoPainel();
}

async function entrarNoPainel(usuario) {
  buscar('#admin-access-logout').hidden = !usuario;
  if (usuario?.papel !== 'admin') {
    mostrarAcesso('login', usuario ? 'Esta conta é de cliente. Entre com a conta do administrador.' : '');
    return;
  }
  await atualizarCatalogoAdmin();
  buscar('#admin-entry').hidden = true;
  buscar('#admin-entry-header').hidden = true;
  acesso.hidden = true;
  trabalho.hidden = false;
  document.dispatchEvent(new CustomEvent('lipe-admin', { detail: usuario }));
}

function normalizado(valor) {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function listarNoPainel() {
  const busca = normalizado(buscar('#admin-search').value.trim());
  const resultados = produtosAdmin.filter((produto) => normalizado(
    produto.nome + ' ' + departamentos[produto.departamento].nome + ' ' + (estilos[produto.estilo]?.nome || ''),
  ).includes(busca));
  const ativos = produtosAdmin.filter((produto) => produto.ativo).length;
  buscar('#admin-summary').textContent = produtosAdmin.length + ' produtos · ' + ativos + ' visíveis na loja';
  const lista = buscar('#admin-products');
  const linhas = resultados.map((produto) => {
    const item = document.createElement('li');
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'admin-product-card';
    if (editando?.id === produto.id) botao.setAttribute('aria-current', 'true');
    const imagem = document.createElement('img');
    imagem.src = produto.fotos[0].src;
    imagem.alt = '';
    imagem.loading = 'lazy';
    const dados = document.createElement('span');
    dados.textContent = produto.nome;
    const status = document.createElement('small');
    status.textContent = departamentos[produto.departamento].nome + ' · ' + (produto.ativo ? 'Visível' : 'Oculto');
    dados.append(status);
    botao.append(imagem, dados);
    botao.addEventListener('click', () => abrirEditor(produto));
    item.append(botao);
    return item;
  });
  lista.replaceChildren(...linhas);
  buscar('#admin-empty').hidden = Boolean(linhas.length);
}

function atualizarTipos(valor = '') {
  const tipos = Object.entries(estilos).filter(([, estilo]) => estilo.departamento === campo('departamento').value);
  campo('estilo').replaceChildren(new Option('Selecione se houver', ''), ...tipos.map(([id, estilo]) => new Option(estilo.nome, id)));
  campo('estilo').value = valor;
}

function valorEmReais(centavos) {
  return Number.isInteger(centavos) ? formatoPreco.format(centavos / 100).replace(/^R\$\s*/, '') : '';
}

function valorEmCentavos(campoPreco) {
  const entrada = campoPreco.value.trim();
  if (!entrada) return null;
  const brasileiro = /^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/;
  const decimalComPonto = /^\d+\.\d{1,2}$/;
  const numero = brasileiro.test(entrada) ? Number(entrada.replaceAll('.', '').replace(',', '.'))
    : decimalComPonto.test(entrada) ? Number(entrada) : NaN;
  if (!Number.isFinite(numero) || numero > 1000000) {
    campoPreco.focus();
    throw new Error('Informe um preço válido, como 129,90.');
  }
  return Math.round(numero * 100);
}

function listaDeTamanhos(valor) {
  return valor.split(',').map((tamanho) => tamanho.trim()).filter(Boolean);
}

function atualizarSeletorDeFotos(seletor, valor = seletor.value) {
  seletor.replaceChildren(
    new Option('Usar foto da capa', ''),
    ...fotosEditor.map((foto, indice) => new Option('Foto ' + (indice + 1), foto.chave)),
  );
  seletor.value = fotosEditor.some((foto) => foto.chave === valor) ? valor : '';
}

function botaoFoto(rotulo, evento) {
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'text-button';
  botao.textContent = rotulo;
  botao.addEventListener('click', evento);
  return botao;
}

function mostrarFotosEditor() {
  const grade = buscar('#admin-photos');
  const cartoes = fotosEditor.map((foto, indice) => {
    const cartao = document.createElement('div');
    cartao.className = 'admin-photo';
    const imagem = document.createElement('img');
    imagem.src = foto.src || foto.dados;
    imagem.alt = 'Foto ' + (indice + 1) + ' do produto';
    const acoes = document.createElement('div');
    acoes.className = 'admin-photo-actions';
    if (!indice) {
      const capa = document.createElement('span');
      capa.textContent = 'Capa';
      acoes.append(capa);
    } else {
      acoes.append(botaoFoto('Usar como capa', () => {
        fotosEditor.unshift(...fotosEditor.splice(indice, 1));
        mostrarFotosEditor();
      }));
    }
    const remover = botaoFoto('Remover', () => {
      fotosEditor.splice(indice, 1);
      mostrarFotosEditor();
    });
    remover.setAttribute('aria-label', 'Remover foto ' + (indice + 1));
    acoes.append(remover);
    cartao.append(imagem, acoes);
    return cartao;
  });
  grade.replaceChildren(...cartoes);
  for (const seletor of editor.querySelectorAll('.variant-photo')) atualizarSeletorDeFotos(seletor);
}

function inserirModelo(modelo = {}) {
  const area = buscar('#admin-variants');
  if (area.children.length >= 12) {
    aviso('#admin-edit-feedback', 'Este produto já tem o limite de 12 modelos.');
    return;
  }
  const linha = buscar('#admin-variant').content.firstElementChild.cloneNode(true);
  linha.dataset.id = modelo.id || '';
  buscar('.variant-name', linha).value = modelo.nome || '';
  buscar('.variant-price', linha).value = valorEmReais(modelo.preco);
  buscar('.variant-sizes', linha).value = (modelo.tamanhos || []).join(', ');
  atualizarSeletorDeFotos(buscar('.variant-photo', linha), modelo.foto || '');
  buscar('.remove-model', linha).addEventListener('click', () => {
    linha.remove();
    buscar('#add-variant').focus();
  });
  area.append(linha);
  if (!modelo.nome) buscar('.variant-name', linha).focus();
}

function abrirEditor(produto = null) {
  editando = produto;
  editor.reset();
  buscar('#admin-variants').replaceChildren();
  campo('departamento').value = produto?.departamento || '';
  atualizarTipos(produto?.estilo || '');
  campo('nome').value = produto?.nome || '';
  campo('preco').value = valorEmReais(produto?.preco);
  campo('descricao').value = produto?.descricao || '';
  campo('tags').value = produto?.tags || '';
  campo('tamanhos').value = produto?.tamanhos?.join(', ') || '';
  campo('ativo').checked = produto?.ativo ?? true;
  campo('referencia').checked = produto?.referencia ?? false;
  fotosEditor = (produto?.fotos ?? []).map((foto) => ({ ...foto, chave: foto.src }));
  mostrarFotosEditor();
  for (const modelo of produto?.variantes ?? []) inserirModelo(modelo);
  buscar('#editor-title').textContent = produto ? 'Editar produto' : 'Novo produto';
  buscar('#editor-hint').textContent = produto ? produto.nome : 'Preencha os dados que aparecem na vitrine.';
  aviso('#admin-edit-feedback');
  aviso('#admin-page-feedback');
  editor.hidden = false;
  listarNoPainel();
  campo('nome').focus();
}

function fecharEditor() {
  editando = null;
  editor.hidden = true;
  editor.reset();
  fotosEditor = [];
  buscar('#admin-photos').replaceChildren();
  buscar('#admin-variants').replaceChildren();
  listarNoPainel();
}

function lerFoto(blob) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(leitor.result);
    leitor.onerror = () => reject(new Error('Não foi possível ler uma das fotos.'));
    leitor.readAsDataURL(blob);
  });
}

async function prepararFoto(foto) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(foto.type) || foto.size > 18 * 1024 * 1024) {
    throw new Error('Escolha fotos JPG, PNG ou WebP de até 18 MB.');
  }
  let imagem;
  try { imagem = await createImageBitmap(foto); }
  catch { throw new Error('Não foi possível abrir uma das fotos.'); }
  try {
    const fator = Math.min(1, 1500 / Math.max(imagem.width, imagem.height));
    if (fator === 1 && foto.size <= 2 * 1024 * 1024) return await lerFoto(foto);
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(imagem.width * fator));
    tela.height = Math.max(1, Math.round(imagem.height * fator));
    tela.getContext('2d').drawImage(imagem, 0, 0, tela.width, tela.height);
    const menor = await new Promise((resolve) => tela.toBlob(resolve, 'image/webp', .84));
    if (!menor || menor.size > 2 * 1024 * 1024) throw new Error('Esta foto ainda é grande demais. Escolha uma imagem menor.');
    return await lerFoto(menor);
  } finally {
    imagem.close();
  }
}

buscar('#admin-upload').addEventListener('change', async (evento) => {
  const seletor = evento.currentTarget;
  const novos = [...seletor.files];
  seletor.value = '';
  if (!novos.length) return;
  if (fotosEditor.length + novos.length > 6) {
    aviso('#admin-edit-feedback', 'O produto pode ter até 6 fotos.');
    return;
  }
  const fotosAntes = fotosEditor;
  const salvar = buscar('button[type="submit"]', editor);
  seletor.disabled = true;
  salvar.disabled = true;
  aviso('#admin-edit-feedback', 'Preparando as fotos…');
  try {
    const imagens = await Promise.all(novos.map(prepararFoto));
    if (fotosEditor !== fotosAntes || editor.hidden) return;
    fotosEditor.push(...imagens.map((dados) => ({ dados, chave: window.crypto.randomUUID() })));
    mostrarFotosEditor();
    aviso('#admin-edit-feedback');
  } catch (erro) {
    aviso('#admin-edit-feedback', erro.message);
  } finally {
    seletor.disabled = false;
    salvar.disabled = false;
  }
});

editor.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const botao = buscar('button[type="submit"]', editor);
  if (!fotosEditor.length) {
    aviso('#admin-edit-feedback', 'Adicione pelo menos uma foto do produto.');
    buscar('#admin-upload').focus();
    return;
  }
  const atual = editando;
  botao.disabled = true;
  try {
    const variantes = [...editor.querySelectorAll('.admin-variant')].map((linha) => ({
      id: linha.dataset.id,
      nome: buscar('.variant-name', linha).value,
      preco: valorEmCentavos(buscar('.variant-price', linha)),
      tamanhos: listaDeTamanhos(buscar('.variant-sizes', linha).value),
      foto: fotosEditor.findIndex((foto) => foto.chave === buscar('.variant-photo', linha).value),
    }));
    const dados = {
      nome: campo('nome').value, departamento: campo('departamento').value, estilo: campo('estilo').value,
      descricao: campo('descricao').value, tags: campo('tags').value, preco: valorEmCentavos(campo('preco')),
      tamanhos: listaDeTamanhos(campo('tamanhos').value), variantes,
      fotos: fotosEditor.map(({ src, dados }) => ({ src, dados })), ativo: campo('ativo').checked,
      referencia: campo('referencia').checked, versao: atual?.versao,
    };
    const salvo = await apiLoja('admin/produtos' + (atual ? '/' + atual.id : ''), { metodo: atual ? 'PUT' : 'POST', dados });
    produtosAdmin = atual
      ? produtosAdmin.map((produto) => produto.id === salvo.id ? salvo : produto)
      : [...produtosAdmin, salvo];
    if (editando === atual && !editor.hidden) {
      abrirEditor(salvo);
      aviso('#admin-edit-feedback', salvo.ativo ? 'Produto salvo na vitrine.' : 'Produto salvo como oculto.');
    } else {
      listarNoPainel();
      aviso('#admin-page-feedback', 'Produto salvo.');
    }
  } catch (erro) {
    aviso('#admin-edit-feedback', erro.message);
  } finally {
    botao.disabled = false;
  }
});

async function abrirVinculoCrevipa() {
  const { url } = await apiLoja('admin/crevipa/iniciar', { metodo: 'POST' });
  window.location.assign(url);
}

async function concluirRetornoCrevipa() {
  const fragmento = window.location.hash;
  if (!fragmento.startsWith('#crevipa?')) return '';
  history.replaceState(null, '', '/admin#dashboard');
  const params = new URLSearchParams(fragmento.slice('#crevipa?'.length));
  if (params.get('falha') === 'titular') return 'Entre no Crevipa como titular de uma loja ativa e tente vincular novamente.';
  if (params.has('falha')) return 'Não foi possível vincular a loja. Tente de novo em Configurações.';
  try {
    await apiLoja('admin/crevipa/concluir', { metodo: 'POST', dados: { estado: params.get('estado'), codigo: params.get('codigo') } });
    return 'Sua loja do Crevipa foi vinculada.';
  } catch (erro) {
    return erro.message;
  }
}

async function enviarAcesso(formulario, caminho) {
  const botao = buscar('button[type="submit"]', formulario);
  const dados = Object.fromEntries(new FormData(formulario));
  botao.disabled = true;
  aviso('#admin-access-feedback', 'Aguarde um instante.');
  try {
    const estado = await apiLoja(caminho, { metodo: 'POST', dados });
    formulario.reset();
    let mensagem = '';
    if (caminho === 'admin/configuracao') {
      podeConfigurar = false;
      if (vinculoAutomatico) {
        try {
          await abrirVinculoCrevipa();
          return;
        } catch (erro) {
          mensagem = 'Conta criada. ' + erro.message;
        }
      }
    }
    await entrarNoPainel(estado.usuario);
    aviso('#dashboard-vinculo-feedback', mensagem);
  } catch (erro) {
    aviso('#admin-access-feedback', erro.message);
  } finally {
    botao.disabled = false;
  }
}

login.addEventListener('submit', (evento) => {
  evento.preventDefault();
  enviarAcesso(login, 'conta/login');
});
configuracao.addEventListener('submit', (evento) => {
  evento.preventDefault();
  enviarAcesso(configuracao, 'admin/configuracao');
});
buscar('#admin-show-setup').addEventListener('click', () => {
  mostrarAcesso('configuracao');
  buscar('input', configuracao).focus();
});
buscar('#admin-show-login').addEventListener('click', () => mostrarAcesso());
async function sairDoPainel(evento) {
  const botao = evento.currentTarget;
  botao.disabled = true;
  try {
    await apiLoja('conta/sair', { metodo: 'POST' });
    produtosAdmin = [];
    fecharEditor();
    buscar('#admin-access-logout').hidden = true;
    document.dispatchEvent(new CustomEvent('lipe-admin', { detail: null }));
    mostrarAcesso();
  } catch (erro) {
    aviso(acesso.hidden ? '#admin-sessao-feedback' : '#admin-access-feedback', erro.message);
  } finally {
    botao.disabled = false;
  }
}
buscar('#admin-logout').addEventListener('click', sairDoPainel);
buscar('#admin-access-logout').addEventListener('click', sairDoPainel);
buscar('#admin-search').addEventListener('input', listarNoPainel);
buscar('#new-product').addEventListener('click', () => abrirEditor());
buscar('#close-editor').addEventListener('click', () => {
  fecharEditor();
  buscar('#new-product').focus();
});
buscar('#add-variant').addEventListener('click', () => inserirModelo());
campo('departamento').replaceChildren(
  new Option('Selecione um departamento', ''),
  ...Object.entries(departamentos).map(([id, departamento]) => new Option(departamento.nome, id)),
);
campo('departamento').addEventListener('change', () => atualizarTipos());

Promise.all([apiLoja('conta'), apiLoja('admin/configuracao')])
  .then(async ([estado, inicio]) => {
    podeConfigurar = inicio.podeConfigurar;
    vinculoAutomatico = inicio.vinculoCrevipa === true;
    if (podeConfigurar && !estado.usuario && !window.location.hash.startsWith('#crevipa?')) return mostrarAcesso('configuracao');
    const mensagem = await concluirRetornoCrevipa();
    await entrarNoPainel(estado.usuario);
    if (mensagem) aviso(estado.usuario?.papel === 'admin' ? '#dashboard-vinculo-feedback' : '#admin-access-feedback', mensagem);
  })
  .catch((erro) => mostrarAcesso('login', erro.message));
