import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';

const PADRAO_CHAVE = /^crv_[A-Za-z0-9_-]{43}$/;
const CAMPOS_VENDAS = ['vendidoHoje', 'vendidoMes', 'recebidoMes', 'qtdVendasHoje', 'qtdVendasMes', 'qtdRecebimentosMes'];
const TEMPO_CACHE = 60_000;

export function integracaoCrevipa(db, { origemUrl, producao, chaveLocal, vinculoAtivo = false }) {
  const origem = new URL(origemUrl || 'https://www.crevipa.com.br');
  const local = !producao && origem.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origem.hostname);
  if (origem.protocol !== 'https:' && !local) throw new Error('LIPE_CREVIPA_ORIGEM precisa usar HTTPS.');
  const endpoint = new URL('/api/integracoes/vendas', origem);
  const endpointVinculo = new URL('/api/integracoes/loja/concluir', origem);
  let cache;

  function chaveDaIntegracao() {
    const chave = chaveLocal();
    if (chave.length !== 32) throw new Error('Chave local da integração inválida.');
    return chave;
  }

  function guardarChave(chave) {
    const iv = randomBytes(12);
    const cifra = createCipheriv('aes-256-gcm', chaveDaIntegracao(), iv);
    return Buffer.concat([iv, cifra.update(chave, 'utf8'), cifra.final(), cifra.getAuthTag()]).toString('base64url');
  }

  function recuperarChave(chaveCifrada) {
    const corpo = Buffer.from(chaveCifrada, 'base64url');
    const decifra = createDecipheriv('aes-256-gcm', chaveDaIntegracao(), corpo.subarray(0, 12));
    decifra.setAuthTag(corpo.subarray(-16));
    return Buffer.concat([decifra.update(corpo.subarray(12, -16)), decifra.final()]).toString('utf8');
  }

  async function consultar(chave) {
    let resposta;
    try {
      resposta = await fetch(endpoint, {
        headers: { Authorization: 'Bearer ' + chave, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(5500),
      });
    } catch {
      return { estado: 'indisponivel' };
    }
    if (resposta.status === 401 || resposta.status === 403) return { estado: 'sem-acesso' };
    if (!resposta.ok && resposta.status !== 402) return { estado: 'indisponivel' };

    const dados = await resposta.json().catch(() => null);
    if (!dados?.loja?.id || typeof dados.loja.nome !== 'string') return { estado: 'indisponivel' };
    const assinatura = dados.assinatura;
    if (resposta.status === 402) {
      if (!['teste-encerrado', 'pagamento-pendente'].includes(assinatura?.estado)) return { estado: 'indisponivel' };
      return { estado: 'pagamento-pendente', loja: dados.loja.nome, assinatura: { estado: assinatura.estado } };
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(dados.vendas?.mes || '')
      || !CAMPOS_VENDAS.every((campo) => Number.isFinite(dados.vendas[campo]))) {
      return { estado: 'indisponivel' };
    }
    const vendas = Object.fromEntries(CAMPOS_VENDAS.map((campo) => [campo, dados.vendas[campo]]));
    vendas.mes = dados.vendas.mes;
    const testeAte = assinatura?.estado === 'em-teste' ? Date.parse(assinatura.testeAte) : NaN;
    return { estado: 'conectado', loja: dados.loja.nome, vendas, atualizadoEm: Date.now(),
      assinatura: Number.isFinite(testeAte) ? { estado: 'em-teste', testeAte } : undefined };
  }

  function guardarCache(chave, leitura) {
    const entrada = { chave, vence: Date.now() + TEMPO_CACHE, leitura: leitura.then((resultado) => {
      if (resultado.assinatura?.estado === 'em-teste') entrada.vence = Math.min(entrada.vence, resultado.assinatura.testeAte);
      if (resultado.estado === 'pagamento-pendente') entrada.vence = Math.min(entrada.vence, Date.now() + 15_000);
      return resultado;
    }) };
    cache = entrada;
  }

  async function resumo() {
    const conexao = db.prepare('SELECT chave,loja FROM integracao_crevipa WHERE id=1').get();
    if (!conexao) return { estado: 'desconectado' };
    if (cache?.chave !== conexao.chave || cache.vence <= Date.now()) {
      let leitura;
      try {
        leitura = consultar(recuperarChave(conexao.chave));
      } catch {
        leitura = Promise.resolve({ estado: 'indisponivel' });
      }
      guardarCache(conexao.chave, leitura);
    }
    return { loja: conexao.loja, ...await cache.leitura };
  }

  async function conectar(chave, antesDeSalvar = () => {}) {
    if (typeof chave !== 'string' || !PADRAO_CHAVE.test(chave)) {
      throw Object.assign(new Error('Cole a chave gerada nas configurações do Crevipa.'), { status: 400 });
    }
    const dados = await consultar(chave);
    if (dados.estado !== 'conectado' && dados.estado !== 'pagamento-pendente') {
      const semAcesso = dados.estado === 'sem-acesso';
      throw Object.assign(new Error(semAcesso
        ? 'A chave foi recusada. Confira a chave e a situação da loja no Crevipa.'
        : 'O Crevipa está indisponível para conectar. Tente novamente em instantes.'), { status: semAcesso ? 422 : 503 });
    }
    const chaveCifrada = guardarChave(chave);
    antesDeSalvar();
    db.prepare('INSERT INTO integracao_crevipa (id,chave,loja) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET chave=excluded.chave,loja=excluded.loja')
      .run(chaveCifrada, dados.loja);
    guardarCache(chaveCifrada, Promise.resolve(dados));
    return dados;
  }

  function exigirVinculoAtivo() {
    if (!vinculoAtivo) throw Object.assign(new Error('A vinculação automática está indisponível neste ambiente.'), { status: 503 });
    chaveDaIntegracao();
  }

  function enderecoAutorizacao(estado, desafio) {
    exigirVinculoAtivo();
    const url = new URL('/integracao/loja', origem);
    url.search = new URLSearchParams({ estado, desafio }).toString();
    return url.href;
  }

  async function concluirVinculo(codigo, verificador, antesDeSalvar) {
    exigirVinculoAtivo();
    const resposta = await fetch(endpointVinculo, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ codigo, verificador }),
      redirect: 'error',
      signal: AbortSignal.timeout(5500),
    }).catch(() => null);
    const dados = resposta?.ok ? await resposta.json().catch(() => null) : null;
    if (!PADRAO_CHAVE.test(dados?.chave || '')) {
      const expirou = resposta?.status === 401 || resposta?.status === 403;
      throw Object.assign(new Error(expirou
        ? 'A autorização do Crevipa expirou ou foi recusada. Inicie novamente.'
        : 'Não foi possível concluir a vinculação com o Crevipa. Tente novamente.'), { status: expirou ? 403 : 503 });
    }
    return conectar(dados.chave, antesDeSalvar);
  }

  function desconectar() {
    db.prepare('DELETE FROM integracao_crevipa WHERE id=1').run();
    cache = undefined;
    return { estado: 'desconectado' };
  }

  return { resumo, conectar, desconectar, vinculoAtivo, enderecoAutorizacao, concluirVinculo,
    enderecoConfiguracao: new URL('/configuracoes#integracao-loja', origem).href,
    enderecoPagamento: new URL('/dashboard', origem).href };
}
