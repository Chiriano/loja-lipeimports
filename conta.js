const contaDialogo = $('#account-dialog');
const favoritosDialogo = $('#favorites-dialog');
const formularioLogin = $('#account-login');
const formularioCadastro = $('#account-signup');
const botaoSenha = $('[data-password-toggle]', formularioLogin);
const campoSenha = $('#account-password');
let modoConta = 'login';
let retornoConta = null;
let filaFavoritos = Promise.resolve();
let tempoFeedback;

function feedbackLoja(seletor, mensagem = '') {
  const aviso = $(seletor);
  aviso.textContent = mensagem;
  aviso.hidden = !mensagem;
  if (seletor === '#shop-feedback') {
    clearTimeout(tempoFeedback);
    if (mensagem) tempoFeedback = setTimeout(() => { aviso.hidden = true; }, 4700);
  }
}

function renderizarConta() {
  const cadastrado = Boolean(usuarioLoja);
  $('#account-title').textContent = cadastrado ? 'Minha conta' : modoConta === 'cadastro' ? 'Criar conta' : 'Minha conta';
  $('#account-description').textContent = cadastrado
    ? 'Olá, ' + usuarioLoja.nome + '.'
    : modoConta === 'cadastro' ? 'Crie sua conta para salvar suas peças e voltar quando quiser.'
      : 'Acesse sua sacola e seus favoritos em qualquer dispositivo.';
  $('#account-label').textContent = cadastrado ? usuarioLoja.nome.split(' ')[0] : 'Minha conta';
  $('#account-contact').textContent = cadastrado ? [usuarioLoja.email, usuarioLoja.cidade].join(' · ') : '';
  $('#account-admin').hidden = usuarioLoja?.papel !== 'admin';
  $('#account-profile').hidden = !cadastrado;
  formularioLogin.hidden = cadastrado || modoConta !== 'login';
  formularioCadastro.hidden = cadastrado || modoConta !== 'cadastro';
}

function trocarModoConta(modo) {
  modoConta = modo;
  mostrarSenha(false);
  feedbackLoja('#account-feedback');
  renderizarConta();
  (modo === 'login' ? formularioLogin : formularioCadastro).querySelector('input').focus();
}

function mostrarSenha(aparente) {
  campoSenha.type = aparente ? 'text' : 'password';
  botaoSenha.setAttribute('aria-pressed', String(aparente));
  $('use', botaoSenha).setAttribute('href', aparente ? '#icon-eye-off' : '#icon-eye');
}

async function abrirConta(retorno = null) {
  await lojaPronta;
  retornoConta = retorno;
  modoConta = 'login';
  feedbackLoja('#account-feedback');
  renderizarConta();
  if (detalhes.open) detalhes.close();
  if (sacola.open) sacola.close();
  if (favoritosDialogo.open) favoritosDialogo.close();
  if (!contaDialogo.open) contaDialogo.showModal();
}

function renderizarFavoritos() {
  const lista = $('#favorites-list');
  const salvos = [...favoritosLoja].map((id) => produtosPorId.get(id)).filter(Boolean);
  const linhas = salvos.map((peca) => {
    const item = document.createElement('li');
    item.className = 'favorite-row';
    const produto = document.createElement('button');
    produto.className = 'favorite-product';
    produto.type = 'button';
    const foto = document.createElement('img');
    foto.src = peca.imagemMenor ? imagem(peca.imagemMenor) : capaDaPeca(peca);
    foto.alt = '';
    const nome = document.createElement('span');
    nome.textContent = peca.nome;
    produto.append(foto, nome);
    produto.addEventListener('click', () => {
      favoritosDialogo.close();
      mostrarDetalhes(peca);
    });
    const remover = document.createElement('button');
    remover.className = 'text-button';
    remover.type = 'button';
    remover.textContent = 'Remover';
    remover.dataset.favorite = peca.id;
    item.append(produto, remover);
    return item;
  });
  lista.replaceChildren(...linhas);
  lista.hidden = !linhas.length;
  $('#favorites-empty').hidden = Boolean(linhas.length);
  atualizarBotoesFavoritos();
}

async function abrirFavoritos() {
  await lojaPronta;
  if (!usuarioLoja) {
    await abrirConta({ tipo: 'favoritos' });
    return;
  }
  feedbackLoja('#favorites-feedback');
  renderizarFavoritos();
  if (contaDialogo.open) contaDialogo.close();
  if (!favoritosDialogo.open) favoritosDialogo.showModal();
}

function mudarFavorito(id, favorito) {
  const tarefa = filaFavoritos.then(async () => {
    const estado = await apiLoja('conta/favoritos', {
      metodo: 'POST',
      dados: { id, favorito: favorito ?? !favoritosLoja.has(id) },
    });
    if (estado.usuario.id === usuarioLoja?.id) {
      favoritosLoja = new Set(estado.favoritos);
      atualizarBotoesFavoritos();
      if (favoritosDialogo.open) {
        renderizarFavoritos();
        const botao = $('#favorites-list button') || $('#favorites-dialog [data-close]');
        botao.focus({ preventScroll: true });
      }
    }
  });
  filaFavoritos = tarefa.catch(() => {});
  return tarefa;
}

document.addEventListener('click', async (evento) => {
  const botao = evento.target.closest('[data-favorite]');
  if (!botao) return;
  await lojaPronta;
  const id = botao.dataset.favorite;
  if (!usuarioLoja) {
    abrirConta({ tipo: 'salvar-favorito', id });
    return;
  }
  botao.disabled = true;
  try {
    await mudarFavorito(id);
  } catch (erro) {
    const seletor = favoritosDialogo.open ? '#favorites-feedback' : detalhes.open ? '#detail-feedback' : '#shop-feedback';
    feedbackLoja(seletor, erro.message);
  } finally {
    botao.disabled = false;
  }
});

async function concluirAcesso(formulario, operacao) {
  const botao = $('button[type="submit"]', formulario);
  const dados = Object.fromEntries(new FormData(formulario));
  if (dados.repetirSenha !== undefined && dados.senha !== dados.repetirSenha) {
    feedbackLoja('#account-feedback', 'As duas senhas precisam ser iguais.');
    return;
  }
  botao.disabled = true;
  feedbackLoja('#account-feedback', 'Aguarde um instante.');
  try {
    await filaDaSacola;
    const estado = await apiLoja('conta/' + operacao, { metodo: 'POST', dados: { ...dados, sacola: itens } });
    guardarSacolaVisitante([]);
    aplicarEstadoConta(estado);
    formulario.reset();
    mostrarSenha(false);
    const retorno = retornoConta;
    retornoConta = null;
    if (retorno?.tipo === 'salvar-favorito' && produtosPorId.has(retorno.id)) {
      await mudarFavorito(retorno.id, true);
      contaDialogo.close();
      feedbackLoja('#shop-feedback', 'Produto salvo nos favoritos.');
    } else if (retorno?.tipo === 'favoritos') {
      await abrirFavoritos();
    } else if (retorno?.tipo === 'sacola') {
      contaDialogo.close();
      sacola.showModal();
    } else {
      feedbackLoja('#account-feedback', operacao === 'cadastro' ? 'Conta criada.' : '');
    }
  } catch (erro) {
    feedbackLoja('#account-feedback', erro.message);
  } finally {
    botao.disabled = false;
  }
}

formularioLogin.addEventListener('submit', (evento) => {
  evento.preventDefault();
  concluirAcesso(formularioLogin, 'login');
});
botaoSenha.addEventListener('click', () => mostrarSenha(campoSenha.type === 'password'));
formularioCadastro.addEventListener('submit', (evento) => {
  evento.preventDefault();
  concluirAcesso(formularioCadastro, 'cadastro');
});
$('#open-account').addEventListener('click', () => abrirConta());
$('#open-favorites').addEventListener('click', abrirFavoritos);
$('#account-favorites').addEventListener('click', abrirFavoritos);
$('#show-signup').addEventListener('click', () => trocarModoConta('cadastro'));
$('#show-login').addEventListener('click', () => trocarModoConta('login'));
$('#save-cart-account').addEventListener('click', () => abrirConta({ tipo: 'sacola' }));
$('#account-cart').addEventListener('click', () => {
  contaDialogo.close();
  sacola.showModal();
});
$('#account-logout').addEventListener('click', async () => {
  try {
    await apiLoja('conta/sair', { metodo: 'POST' });
    modoConta = 'login';
    aplicarEstadoConta({ usuario: null, favoritos: [] });
    feedbackLoja('#account-feedback', 'Você saiu da sua conta.');
  } catch (erro) {
    feedbackLoja('#account-feedback', erro.message);
  }
});
contaDialogo.addEventListener('close', () => {
  if (contaDialogo.open) return;
  retornoConta = null;
  mostrarSenha(false);
  formularioLogin.reset();
  formularioCadastro.reset();
});
document.addEventListener('lipe-conta', renderizarConta);

function informarPresenca() {
  if (usuarioLoja?.papel !== 'cliente' || document.visibilityState !== 'visible') return;
  apiLoja('conta/presenca', { metodo: 'POST' }).catch(() => {});
}

document.addEventListener('lipe-conta', informarPresenca);
document.addEventListener('visibilitychange', informarPresenca);
setInterval(informarPresenca, 30_000);
renderizarConta();
