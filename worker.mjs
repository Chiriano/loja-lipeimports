import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import { cabecalhosSeguros, criarBackend } from './backend.mjs';
import { integracaoCrevipa } from './integracao-crevipa.mjs';

function adaptarSqlite(sql) {
  return {
    exec: (instrucoes) => sql.exec(instrucoes).toArray(),
    prepare(instrucoes) {
      const executar = (...valores) => sql.exec(instrucoes, ...valores.map((valor) => {
        if (!(valor instanceof Uint8Array)) return valor;
        return valor.buffer.slice(valor.byteOffset, valor.byteOffset + valor.byteLength);
      }));
      return {
        all: (...valores) => executar(...valores).toArray(),
        get: (...valores) => executar(...valores).toArray()[0],
        run(...valores) {
          const cursor = executar(...valores);
          cursor.toArray();
          return { changes: cursor.rowsWritten };
        },
      };
    },
  };
}

export class BancoLoja extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const db = adaptarSqlite(ctx.storage.sql);
    const crevipa = integracaoCrevipa(db, {
      origemUrl: env.LIPE_CREVIPA_ORIGEM,
      producao: true,
      chaveLocal: () => Buffer.from(env.LIPE_CREVIPA_CRYPTO_KEY || '', 'base64url'),
      vinculoAtivo: env.LIPE_CREVIPA_VINCULO === '1',
    });
    this.backend = criarBackend({
      db, crevipa,
      transacao: (operacao) => ctx.storage.transactionSync(operacao),
      codigoAdmin: () => env.LIPE_ADMIN_SETUP_TOKEN,
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const headers = new Headers(cabecalhosSeguros);
    headers.set('Cache-Control', 'no-store');
    const req = {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      socket: { remoteAddress: request.headers.get('CF-Connecting-IP') || 'local' },
      seguro: url.protocol === 'https:',
      async *[Symbol.asyncIterator]() {
        if (request.body) yield* request.body;
      },
    };
    const res = { setHeader: (nome, valor) => headers.set(nome, valor) };

    try {
      if (url.pathname.startsWith('/api/')) {
        const resultado = await this.backend.api(req, res, url.pathname, url.searchParams, url.origin);
        return Response.json(resultado, { headers });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return Response.json({ erro: 'Método não permitido.' }, { status: 405, headers });
      }
      const foto = this.backend.obterFoto(req, url.pathname.slice(7));
      if (!foto) return Response.json({ erro: 'Foto não encontrada.' }, { status: 404, headers });
      headers.set('Content-Type', foto.tipo);
      headers.set('Content-Length', foto.corpo.byteLength);
      return new Response(req.method === 'HEAD' ? null : foto.corpo, { headers });
    } catch (erro) {
      if (!erro.status) console.error(erro);
      return Response.json({ erro: erro.status ? erro.message : 'O serviço encontrou um erro. Tente novamente.' }, {
        status: erro.status || 500, headers,
      });
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/')) {
      const id = env.BANCO.idFromName('catalogo-lipe-v1');
      return env.BANCO.get(id).fetch(request);
    }
    const painel = url.pathname === '/admin' || url.pathname === '/admin/' || url.pathname === '/admin.html';
    if (painel) url.pathname = '/admin.html';
    if (url.pathname === '/') url.pathname = '/index.html';
    const arquivo = await env.ARQUIVOS.fetch(new Request(url, request));
    const resposta = new Response(arquivo.body, arquivo);
    for (const [nome, valor] of Object.entries(cabecalhosSeguros)) resposta.headers.set(nome, valor);
    if (painel) resposta.headers.set('Cache-Control', 'no-store');
    return resposta;
  },
};
