import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cabecalhosSeguros, criarBackend } from './backend.mjs';
import { integracaoCrevipa } from './integracao-crevipa.mjs';

const raiz = dirname(fileURLToPath(import.meta.url));
const pastaDados = resolve(process.env.LIPE_DATA_DIR || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'LipeImports'));
const producao = process.env.NODE_ENV === 'production';
const origemConfigurada = process.env.LIPE_ORIGIN && new URL(process.env.LIPE_ORIGIN).origin;
if (producao && !origemConfigurada?.startsWith('https://')) {
  throw new Error('Configure LIPE_ORIGIN com o endereço HTTPS da loja.');
}

mkdirSync(pastaDados, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(pastaDados, 'loja.sqlite'), { timeout: 5000 });
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const arquivoCodigo = join(pastaDados, 'codigo-admin.txt');
const arquivoCrevipa = join(pastaDados, 'crevipa-chave.bin');
let codigoAdmin = process.env.LIPE_ADMIN_SETUP_TOKEN;

function chaveCrevipa() {
  try { writeFileSync(arquivoCrevipa, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
  catch (erro) { if (erro.code !== 'EEXIST') throw erro; }
  return readFileSync(arquivoCrevipa);
}

const crevipa = integracaoCrevipa(db, {
  origemUrl: process.env.LIPE_CREVIPA_ORIGEM, producao, chaveLocal: chaveCrevipa,
  vinculoAtivo: process.env.LIPE_CREVIPA_VINCULO === '1',
});
const backend = criarBackend({
  db, transacao, crevipa, origemConfigurada, codigoAdmin: () => codigoAdmin,
  aposConfigurar: () => rmSync(arquivoCodigo, { force: true }),
});
if (!producao && !codigoAdmin && !backend.existeAdmin()) {
  if (!existsSync(arquivoCodigo)) writeFileSync(arquivoCodigo, randomBytes(18).toString('base64url'), { mode: 0o600, flag: 'wx' });
  codigoAdmin = readFileSync(arquivoCodigo, 'utf8').trim();
}

function transacao(operacao) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = operacao();
    db.exec('COMMIT');
    return resultado;
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

const rotasEstaticas = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/admin', 'admin.html'], ['/admin/', 'admin.html'],
  ...['styles.css', 'loja.js', 'catalogo.js', 'regras.js', 'cliente.js', 'conta.js', 'admin.css', 'admin.js', 'admin-painel.js'].map((nome) => ['/' + nome, nome]),
]);
const tipos = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function falhar(status, mensagem) {
  throw Object.assign(new Error(mensagem), { status });
}

function json(res, status, valor) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(valor));
}

const servidor = createServer(async (req, res) => {
  for (const [nome, valor] of Object.entries(cabecalhosSeguros)) res.setHeader(nome, valor);
  try {
    const { pathname: caminho, searchParams } = new URL(req.url, 'http://loja.local');
    if (caminho.startsWith('/api/')) {
      json(res, 200, await backend.api(req, res, caminho, searchParams));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') falhar(405, 'Método não permitido.');
    if (caminho.startsWith('/media/') ) {
      const foto = backend.obterFoto(req, caminho.slice(7));
      if (!foto) falhar(404, 'Foto não encontrada.');
      res.writeHead(200, { 'Content-Type': foto.tipo, 'Cache-Control': 'no-cache', 'Content-Length': foto.corpo.byteLength });
      res.end(req.method === 'HEAD' ? undefined : foto.corpo);
      return;
    }
    const relativo = rotasEstaticas.get(caminho) || (/^\/assets\/(images|fonts)\/[a-zA-Z0-9_.-]+$/.test(caminho) ? caminho.slice(1) : '');
    const arquivo = join(raiz, relativo);
    const tipo = tipos[extname(arquivo)];
    if (!relativo || !tipo || !existsSync(arquivo)) falhar(404, 'Página não encontrada.');
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': statSync(arquivo).size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(arquivo).pipe(res);
  } catch (erro) {
    if (res.headersSent) return res.destroy();
    if (!erro.status) console.error(erro);
    json(res, erro.status || 500, { erro: erro.status ? erro.message : 'O serviço encontrou um erro. Tente novamente.' });
  }
});

const porta = Number(process.env.PORT || 5501);
const host = process.env.HOST || '127.0.0.1';
servidor.listen(porta, host, () => {
  console.log('Lipe Imports disponível em http://' + host + ':' + servidor.address().port);
  if (codigoAdmin && !backend.existeAdmin() && existsSync(arquivoCodigo)) console.log('Código do administrador disponível em ' + arquivoCodigo);
});
