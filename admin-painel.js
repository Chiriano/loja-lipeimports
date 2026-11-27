const secoesPainel = [...document.querySelectorAll('[data-admin-section]')];
const navPainel = [...document.querySelectorAll('[data-admin-nav]')];
const barrasEstreitas = window.matchMedia('(max-width: 800px)');
const dataBR = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });
const dataLongaBR = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' });
const horaBR = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const mesBR = new Intl.DateTimeFormat('pt-BR', { year: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });
const quantidadeBR = new Intl.NumberFormat('pt-BR');
const estadoIntegracao = {
  desconectado: { titulo: 'Sem conexão', mensagem: 'Conecte o Crevipa para acompanhar o valor vendido e recebido pela sua loja.' },
  conectado: { titulo: 'Conectado' },
  'pagamento-pendente': { titulo: 'Aguardando pagamento' },
  'sem-acesso': { titulo: 'Chave sem acesso', mensagem: 'Confira a chave e a situação da loja no Crevipa.' },
  indisponivel: { titulo: 'Indisponível', mensagem: 'O Crevipa está temporariamente indisponível.' },
};

let administradorPainel = null;
let secaoPainel = 'dashboard';
let paginaClientes = 1;
let atualizacaoPainel = 0;
let atualizacaoClientes = 0;
let atualizacaoIntegracao = 0;
let esperaBusca;

function menuPainel(aberto, restaurarFoco = false) {
  const barra = buscar('#admin-sidebar');
  const botao = buscar('#sidebar-toggle');
  const mostrando = aberto && barrasEstreitas.matches;
  barra.classList.toggle('is-open', mostrando);
  buscar('#sidebar-backdrop').hidden = !mostrando;
  buscar('.admin-body').inert = mostrando;
  botao.setAttribute('aria-expanded', String(mostrando));
  if (mostrando) (barra.querySelector('[aria-current]') || barra.querySelector('[data-admin-nav]')).focus();
  else if (restaurarFoco && barrasEstreitas.matches) botao.focus();
}

function abrirSecaoPainel(focar = false) {
  const solicitada = window.location.hash.slice(1);
  const alvo = secoesPainel.find((secao) => secao.dataset.adminSection === solicitada) || secoesPainel[0];
  secaoPainel = alvo.dataset.adminSection;
  for (const secao of secoesPainel) secao.hidden = secao !== alvo;
  for (const link of navPainel) {
    if (link.dataset.adminNav === secaoPainel) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const titulo = alvo.querySelector('h1');
  menuPainel(false);
  if (focar) {
    window.scrollTo(0, 0);
    titulo.focus({ preventScroll: true });
  }
  atualizarSecaoPainel();
}

function mostrarNumero(id, valor) {
  buscar(id).textContent = quantidadeBR.format(valor);
}

function formatarTelefone(telefone) {
  const p = telefone.match(/^(\d{2})(\d{4,5})(\d{4})$/);
  return p ? '(' + p[1] + ') ' + p[2] + '-' + p[3] : telefone;
}

function textoQuantidade(valor, singular, plural) {
  return quantidadeBR.format(valor) + ' ' + (valor === 1 ? singular : plural);
}

function atualizarConexao(conexao) {
  const { estado, loja, vendas, atualizadoEm, assinatura } = conexao;
  const rotulos = estadoIntegracao[estado] || estadoIntegracao.indisponivel;
  for (const id of ['#dashboard-crevipa-status', '#config-crevipa-status']) {
    const pill = buscar(id);
    pill.dataset.status = estado;
    pill.textContent = rotulos.titulo;
  }
  buscar('#dashboard-crevipa-loja').textContent = loja ?? '';
  const configLoja = buscar('#config-crevipa-loja');
  configLoja.hidden = !loja;
  configLoja.textContent = loja ? 'Loja vinculada: ' + loja : '';
  buscar('#config-conectar').textContent = loja ? 'Atualizar conexão' : 'Conectar Crevipa';
  buscar('#config-crevipa-manual').hidden = vinculoAutomatico;
  buscar('#config-crevipa-instrucoes').hidden = !vinculoAutomatico;
  const vincular = buscar('#config-vincular');
  const pagamentoPendente = estado === 'pagamento-pendente';
  vincular.hidden = !vinculoAutomatico || estado === 'conectado' || pagamentoPendente;
  vincular.textContent = loja ? 'Vincular novamente' : 'Vincular ao Crevipa';
  buscar('#config-desconectar').hidden = !loja;
  buscar('#dashboard-conectar').textContent = loja ? 'Gerenciar conexão' : vinculoAutomatico ? 'Vincular ao Crevipa' : 'Conectar Crevipa';
  buscar('#dashboard-vendas').hidden = !vendas;
  buscar('#dashboard-crevipa-cobranca').hidden = !pagamentoPendente;
  if (pagamentoPendente) {
    buscar('#dashboard-crevipa-cobranca-title').textContent = assinatura?.estado === 'teste-encerrado'
      ? 'Seu teste grátis do Crevipa terminou' : 'Pagamento pendente no Crevipa';
  }
  const teste = buscar('#dashboard-crevipa-teste');
  const testeAte = assinatura?.estado === 'em-teste' ? assinatura.testeAte : null;
  teste.hidden = !Number.isFinite(testeAte);
  teste.textContent = teste.hidden ? '' : 'Teste grátis até ' + dataBR.format(testeAte);
  const mensagem = buscar('#dashboard-crevipa-mensagem');
  if (!vendas) {
    mensagem.textContent = rotulos.mensagem || '';
    return;
  }
  buscar('#crevipa-hoje').textContent = formatoPreco.format(vendas.vendidoHoje);
  buscar('#crevipa-mes').textContent = formatoPreco.format(vendas.vendidoMes);
  buscar('#crevipa-recebido').textContent = formatoPreco.format(vendas.recebidoMes);
  buscar('#crevipa-qtd-hoje').textContent = textoQuantidade(vendas.qtdVendasHoje, 'venda', 'vendas');
  buscar('#crevipa-qtd-mes').textContent = textoQuantidade(vendas.qtdVendasMes, 'venda', 'vendas');
  buscar('#crevipa-qtd-recebido').textContent = textoQuantidade(vendas.qtdRecebimentosMes, 'recebimento', 'recebimentos');
  const data = new Date(vendas.mes + '-15T12:00:00Z');
  mensagem.textContent = mesBR.format(data) + ' · atualizado às ' + horaBR.format(atualizadoEm);
}

async function carregarDashboard() {
  const pedido = ++atualizacaoPainel;
  const conexao = atualizacaoIntegracao;
  try {
    const resumo = await apiLoja('admin/dashboard');
    if (pedido !== atualizacaoPainel || !administradorPainel) return;
    mostrarNumero('#dashboard-produtos', resumo.produtos);
    mostrarNumero('#dashboard-clientes', resumo.clientes);
    mostrarNumero('#dashboard-online', resumo.online);
    buscar('#dashboard-crevipa-pagar').href = resumo.enderecoPagamentoCrevipa;
    if (conexao === atualizacaoIntegracao) atualizarConexao(resumo.crevipa);
    buscar('#config-abrir-crevipa').href = resumo.enderecoCrevipa;
    aviso('#dashboard-feedback');
  } catch (erro) {
    if (pedido !== atualizacaoPainel || !administradorPainel) return;
    aviso('#dashboard-feedback', erro.message);
    if (conexao === atualizacaoIntegracao) atualizarConexao({ estado: 'indisponivel' });
  }
}

function linhaCliente(cliente) {
  const linha = document.createElement('tr');
  const nome = document.createElement('strong');
  nome.textContent = cliente.nome;
  const email = document.createElement('span');
  email.className = 'admin-muted';
  email.textContent = cliente.email;
  linha.insertCell().append(nome, email);
  linha.insertCell().textContent = cliente.cidade;
  linha.insertCell().textContent = formatarTelefone(cliente.telefone);
  linha.insertCell().textContent = cliente.criadoEm ? dataBR.format(cliente.criadoEm) : '—';
  const status = document.createElement('span');
  status.className = 'pill';
  status.dataset.status = cliente.online ? 'online' : 'offline';
  status.textContent = cliente.online ? 'Online' : 'Offline';
  const detalhe = document.createElement('span');
  detalhe.className = 'admin-muted';
  if (!cliente.online && cliente.ultimoAcessoEm) {
    detalhe.textContent = 'Visto em ' + dataBR.format(cliente.ultimoAcessoEm) + ', ' + horaBR.format(cliente.ultimoAcessoEm);
  }
  linha.insertCell().append(status, detalhe);
  return linha;
}

async function carregarClientes() {
  const pedido = ++atualizacaoClientes;
  const busca = buscar('#clientes-busca').value.trim();
  const status = buscar('#clientes-status').value;
  const params = new URLSearchParams({ pagina: String(paginaClientes), busca, status });
  try {
    const resposta = await apiLoja('admin/clientes?' + params.toString());
    if (secaoPainel !== 'clientes' || pedido !== atualizacaoClientes || !administradorPainel) return;
    const { clientes, total, pagina, paginas } = resposta;
    paginaClientes = pagina;
    buscar('#clientes-linhas').replaceChildren(...clientes.map(linhaCliente));
    buscar('#clientes-tabela').hidden = !clientes.length;
    const vazio = buscar('#clientes-vazio');
    vazio.hidden = Boolean(clientes.length);
    vazio.textContent = busca || status === 'online'
      ? 'Nenhum cliente encontrado com este filtro.'
      : 'As contas criadas na vitrine aparecem aqui.';
    buscar('#clientes-paginacao').hidden = !total;
    buscar('#clientes-contagem').textContent = textoQuantidade(total, 'cliente', 'clientes') + ' · Página ' + pagina + ' de ' + paginas;
    buscar('#clientes-anterior').disabled = pagina <= 1;
    buscar('#clientes-proxima').disabled = pagina >= paginas;
    aviso('#clientes-feedback');
  } catch (erro) {
    if (secaoPainel === 'clientes' && pedido === atualizacaoClientes && administradorPainel) aviso('#clientes-feedback', erro.message);
  }
}

function atualizarSecaoPainel() {
  if (!administradorPainel) return;
  if (secaoPainel === 'clientes') carregarClientes();
  if (secaoPainel === 'dashboard' || secaoPainel === 'configuracoes') carregarDashboard();
}

function mudarFiltroClientes() {
  ++atualizacaoClientes;
  paginaClientes = 1;
  clearTimeout(esperaBusca);
  esperaBusca = setTimeout(carregarClientes, 220);
}

function preencherPerfil(usuario) {
  const primeiroNome = usuario.nome.split(' ')[0];
  buscar('#sidebar-nome').textContent = usuario.nome;
  buscar('#sidebar-iniciais').textContent = usuario.nome.split(' ').slice(0, 2).map((parte) => parte[0]).join('').toUpperCase();
  buscar('#dashboard-ola').textContent = 'Olá, ' + primeiroNome + '. Acompanhe a atividade da sua loja.';
  buscar('#dashboard-data').textContent = dataLongaBR.format(Date.now());
  buscar('#config-nome').textContent = usuario.nome;
  buscar('#config-email').textContent = usuario.email;
  buscar('#config-telefone').textContent = formatarTelefone(usuario.telefone);
  buscar('#config-cidade').textContent = usuario.cidade;
}

async function alterarIntegracao(metodo, chave) {
  const versao = ++atualizacaoIntegracao;
  const botao = buscar('#config-conectar');
  const desligar = buscar('#config-desconectar');
  botao.disabled = true;
  desligar.disabled = true;
  aviso('#config-crevipa-feedback', metodo === 'POST' ? 'Validando a chave…' : 'Desconectando…');
  try {
    const conexao = await apiLoja('admin/crevipa', { metodo, dados: chave === undefined ? undefined : { chave } });
    if (versao !== atualizacaoIntegracao || !administradorPainel) return;
    buscar('#config-crevipa-form').reset();
    atualizarConexao(conexao);
    aviso('#config-crevipa-feedback', metodo === 'POST' ? 'Crevipa conectado.' : 'Crevipa desconectado.');
  } catch (erro) {
    if (versao === atualizacaoIntegracao && administradorPainel) aviso('#config-crevipa-feedback', erro.message);
  } finally {
    if (versao === atualizacaoIntegracao) {
      botao.disabled = false;
      desligar.disabled = false;
    }
  }
}

document.addEventListener('lipe-admin', (evento) => {
  administradorPainel = evento.detail;
  if (!administradorPainel) {
    ++atualizacaoPainel;
    ++atualizacaoClientes;
    ++atualizacaoIntegracao;
    clearTimeout(esperaBusca);
    menuPainel(false);
    buscar('#clientes-linhas').replaceChildren();
    buscar('#config-crevipa-form').reset();
    buscar('#config-conectar').disabled = false;
    buscar('#config-desconectar').disabled = false;
    buscar('#config-vincular').disabled = false;
    aviso('#config-crevipa-feedback');
    aviso('#dashboard-vinculo-feedback');
    atualizarConexao({ estado: 'desconectado' });
    return;
  }
  preencherPerfil(administradorPainel);
  abrirSecaoPainel();
});

window.addEventListener('hashchange', () => {
  if (administradorPainel) abrirSecaoPainel(true);
});
for (const link of navPainel) {
  link.addEventListener('click', () => {
    if (link.dataset.adminNav === secaoPainel) menuPainel(false, true);
  });
}
buscar('#sidebar-toggle').addEventListener('click', () => menuPainel(true));
buscar('#sidebar-backdrop').addEventListener('click', () => menuPainel(false, true));
barrasEstreitas.addEventListener('change', () => menuPainel(false));
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && buscar('#admin-sidebar').classList.contains('is-open')) menuPainel(false, true);
});
buscar('#dashboard-novo-produto').addEventListener('click', () => {
  if (window.location.hash !== '#produtos') history.pushState(null, '', '#produtos');
  abrirSecaoPainel();
  abrirEditor();
});
buscar('#clientes-busca').addEventListener('input', mudarFiltroClientes);
buscar('#clientes-status').addEventListener('change', mudarFiltroClientes);
buscar('#clientes-anterior').addEventListener('click', () => { paginaClientes--; carregarClientes(); });
buscar('#clientes-proxima').addEventListener('click', () => { paginaClientes++; carregarClientes(); });
buscar('#config-crevipa-form').addEventListener('submit', (evento) => {
  evento.preventDefault();
  alterarIntegracao('POST', buscar('#config-crevipa-chave').value.trim());
});
buscar('#config-vincular').addEventListener('click', async (evento) => {
  const botao = evento.currentTarget;
  botao.disabled = true;
  aviso('#config-crevipa-feedback', 'Abrindo o Crevipa…');
  try {
    await abrirVinculoCrevipa();
  } catch (erro) {
    aviso('#config-crevipa-feedback', erro.message);
    botao.disabled = false;
  }
});
buscar('#config-desconectar').addEventListener('click', () => alterarIntegracao('DELETE'));
function atualizarPainelVisivel() {
  if (document.visibilityState === 'visible' && buscar('#config-conectar').disabled === false) atualizarSecaoPainel();
}
document.addEventListener('visibilitychange', atualizarPainelVisivel);
setInterval(atualizarPainelVisivel, 20_000);
