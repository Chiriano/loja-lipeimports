import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import dadosIniciais from './catalogo.js';
import sacola from './regras.js';

export const cabecalhosSeguros = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

export function criarBackend({ db, transacao, crevipa, origemConfigurada, codigoAdmin, aposConfigurar = () => {} }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS contas (
      id TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      cidade TEXT NOT NULL,
      telefone TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      senha TEXT NOT NULL,
      papel TEXT NOT NULL CHECK (papel IN ('cliente','admin')),
      sacola TEXT NOT NULL DEFAULT '[]',
      favoritos TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS sessoes (
      chave TEXT PRIMARY KEY,
      conta TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      vence INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS produtos (
      id TEXT PRIMARY KEY,
      dados TEXT NOT NULL,
      ativo INTEGER NOT NULL CHECK (ativo IN (0,1)),
      versao INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS fotos (
      id TEXT PRIMARY KEY,
      produto TEXT NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      corpo BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (chave TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS limites_acesso (
      chave TEXT PRIMARY KEY,
      total INTEGER NOT NULL,
      vence INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS limites_acesso_vence ON limites_acesso(vence);
    CREATE TABLE IF NOT EXISTS integracao_crevipa (
      id INTEGER PRIMARY KEY CHECK (id=1),
      chave TEXT NOT NULL,
      loja TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS vinculos_crevipa (
      sessao TEXT PRIMARY KEY REFERENCES sessoes(chave) ON DELETE CASCADE,
      estado TEXT NOT NULL,
      verificador TEXT NOT NULL,
      vence INTEGER NOT NULL
    );
  `);

  transacao(() => {
    const contas = db.prepare('PRAGMA table_info(contas)').all().map((campo) => campo.name);
    const sessoes = db.prepare('PRAGMA table_info(sessoes)').all().map((campo) => campo.name);
    if (!contas.includes('criada_em')) db.exec('ALTER TABLE contas ADD COLUMN criada_em INTEGER');
    if (!contas.includes('ultimo_acesso_em')) db.exec('ALTER TABLE contas ADD COLUMN ultimo_acesso_em INTEGER');
    if (!sessoes.includes('atividade_em')) db.exec('ALTER TABLE sessoes ADD COLUMN atividade_em INTEGER');
    db.exec('CREATE INDEX IF NOT EXISTS sessoes_conta_atividade ON sessoes(conta, atividade_em, vence)');
  });

  if (!db.prepare("SELECT 1 FROM meta WHERE chave = 'catalogo-inicial'").get()) {
    transacao(() => {
      const inserir = db.prepare('INSERT OR IGNORE INTO produtos (id,dados,ativo) VALUES (?,?,1)');
      for (const peca of dadosIniciais.catalogo) {
        const fotos = [{ src: 'assets/images/' + peca.imagem + '.webp', alt: peca.alt, rotulo: peca.fotoOriginal ? 'No modelo' : '' }];
        if (peca.fotoOriginal) fotos.push({ src: 'assets/images/' + peca.fotoOriginal + '.webp', alt: peca.altOriginal, rotulo: 'Foto da loja' });
        inserir.run(peca.id, JSON.stringify({ ...peca, fotos, variantes: [] }));
      }
      db.prepare("INSERT OR IGNORE INTO meta (chave) VALUES ('catalogo-inicial')").run();
    });
  }

  const scryptAsync = promisify(scrypt);
  const scryptOpcoes = { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 * 1024 };
  const diasSessao = 30;
  const cookie = 'lipe_sessao';
  const tempoOnline = 90_000;
  let filaSenhas = Promise.resolve();

  function derivarSenha(senha, sal) {
    const tarefa = filaSenhas.then(() => scryptAsync(senha, sal, 64, scryptOpcoes));
    filaSenhas = tarefa.catch(() => {});
    return tarefa;
  }

  function existeAdmin() {
    return Boolean(db.prepare("SELECT 1 FROM contas WHERE papel = 'admin' LIMIT 1").get());
  }

  function obterFoto(req, id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
    const foto = db.prepare('SELECT fotos.tipo,fotos.corpo,produtos.ativo FROM fotos JOIN produtos ON produtos.id=fotos.produto WHERE fotos.id=?').get(id);
    if (!foto || (!foto.ativo && usuarioDoPedido(req)?.papel !== 'admin')) return null;
    return { tipo: foto.tipo, corpo: Buffer.from(foto.corpo) };
  }

  function falhar(status, mensagem) {
    throw Object.assign(new Error(mensagem), { status });
  }

  function texto(valor, limite) {
    return typeof valor === 'string' ? valor.trim().replace(/\s+/g, ' ').slice(0, limite) : '';
  }

  function telefoneBrasileiro(valor) {
    const formato = texto(valor, 40);
    if (!/^[+\d\s().-]+$/.test(formato)) return '';
    let digitos = formato.replace(/\D/g, '');
    if (digitos.length > 11 && digitos.startsWith('55')) digitos = digitos.slice(2);
    return /^[1-9]\d{9,10}$/.test(digitos) ? digitos : '';
  }

  function hash(chave) {
    return createHash('sha256').update(chave).digest('hex');
  }

  async function senhaGuardada(senha) {
    const sal = randomBytes(16).toString('hex');
    const derivada = await derivarSenha(senha, sal);
    return sal + ':' + derivada.toString('hex');
  }

  async function senhaConfere(senha, guardada) {
    const [sal, valor] = (guardada || '0'.repeat(32) + ':' + '0'.repeat(128)).split(':');
    const derivada = await derivarSenha(senha, sal);
    return timingSafeEqual(derivada, Buffer.from(valor, 'hex'));
  }

  function limitar(chave, limite) {
    const agora = Date.now();
    const registro = db.prepare(`
      INSERT INTO limites_acesso (chave,total,vence) VALUES (?,1,?)
      ON CONFLICT(chave) DO UPDATE SET
        total=CASE WHEN vence>? THEN total+1 ELSE 1 END,
        vence=CASE WHEN vence>? THEN vence ELSE excluded.vence END
      RETURNING total
    `).get(chave, agora + 15 * 60 * 1000, agora, agora);
    if (Math.random() < .04) db.prepare('DELETE FROM limites_acesso WHERE vence<=?').run(agora);
    if (registro.total > limite) falhar(429, 'Muitas tentativas. Tente novamente em alguns minutos.');
  }

  function usuarioDoPedido(req) {
    const token = chaveSessao(req);
    if (!token) return null;
    return db.prepare('SELECT contas.* FROM contas JOIN sessoes ON contas.id=sessoes.conta WHERE sessoes.chave=? AND sessoes.vence>?')
      .get(token, Date.now()) ?? null;
  }

  function chaveSessao(req) {
    const token = req.headers.cookie?.match(/(?:^|;\s*)lipe_sessao=([a-f0-9]{64})(?:;|$)/)?.[1];
    return token ? hash(token) : null;
  }

  function exigirConta(req, papel) {
    const usuario = usuarioDoPedido(req);
    if (!usuario) falhar(401, 'Entre na sua conta para continuar.');
    if (papel && usuario.papel !== papel) falhar(403, 'Acesso reservado à administração.');
    return usuario;
  }

  function gravarCookie(res, token, maxAge, req) {
    res.setHeader('Set-Cookie', cookie + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge
      + ((req.seguro || origemConfigurada?.startsWith('https://')) ? '; Secure' : ''));
  }

  function iniciarSessao(req, res, usuario) {
    const token = randomBytes(32).toString('hex');
    const segundos = diasSessao * 86400;
    const agora = Date.now();
    transacao(() => {
      db.prepare('DELETE FROM sessoes WHERE vence<=? OR chave=?').run(agora, chaveSessao(req) || '');
      db.prepare('INSERT INTO sessoes (chave,conta,vence,atividade_em) VALUES (?,?,?,?)')
        .run(hash(token), usuario.id, agora + segundos * 1000, agora);
      db.prepare('UPDATE contas SET ultimo_acesso_em=? WHERE id=?').run(agora, usuario.id);
    });
    gravarCookie(res, token, segundos, req);
  }

  function registrarPresenca(req) {
    const usuario = exigirConta(req);
    if (usuario.papel !== 'cliente') return { ok: true };
    const agora = Date.now();
    transacao(() => {
      const atualizou = db.prepare('UPDATE sessoes SET atividade_em=? WHERE chave=? AND vence>? AND (atividade_em IS NULL OR atividade_em<?)')
        .run(agora, chaveSessao(req), agora, agora - 12_000);
      if (atualizou.changes) db.prepare('UPDATE contas SET ultimo_acesso_em=? WHERE id=?').run(agora, usuario.id);
    });
    return { ok: true };
  }

  function lerProduto(registro) {
    return { ...JSON.parse(registro.dados), ativo: Boolean(registro.ativo), versao: registro.versao };
  }

  function listarProdutos(admin = false) {
    return db.prepare('SELECT dados,ativo,versao FROM produtos WHERE ativo=1 OR ?=1 ORDER BY rowid').all(Number(admin)).map(lerProduto);
  }

  function pecasDisponiveis() {
    return new Map(listarProdutos().map((peca) => [peca.id, peca]));
  }

  function dadosDaConta(usuario, pecas) {
    if (!usuario) return { usuario: null, sacola: [], favoritos: [] };
    pecas ??= pecasDisponiveis();
    const { id, nome, cidade, telefone, email, papel } = usuario;
    return {
      usuario: { id, nome, cidade, telefone, email, papel },
      sacola: sacola.limpar(pecas, JSON.parse(usuario.sacola)),
      favoritos: JSON.parse(usuario.favoritos).filter((id) => pecas.has(id)),
    };
  }

  async function corpoJson(req, limite = 48 * 1024) {
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) falhar(415, 'Envie os dados em JSON.');
    if (Number(req.headers['content-length']) > limite) falhar(413, 'O envio passou do tamanho permitido.');
    const partes = [];
    let total = 0;
    for await (const parte of req) {
      total += parte.length;
      if (total > limite) falhar(413, 'O envio passou do tamanho permitido.');
      partes.push(parte);
    }
    let resultado;
    try { resultado = JSON.parse(Buffer.concat(partes).toString('utf8')); }
    catch { falhar(400, 'Os dados enviados são inválidos.'); }
    if (!resultado || typeof resultado !== 'object' || Array.isArray(resultado)) falhar(400, 'Os dados enviados são inválidos.');
    return resultado;
  }

  async function cadastrar(req, res, admin) {
    limitar('cadastro:' + req.socket.remoteAddress, 20);
    const entrada = await corpoJson(req);
    if (admin && (existeAdmin() || !codigoAdmin() || !timingSafeEqual(
      Buffer.from(hash(texto(entrada.codigo, 200))), Buffer.from(hash(codigoAdmin())),
    ))) falhar(403, 'O código de configuração está incorreto ou já foi usado.');
    const nome = texto(entrada.nome, 100);
    const cidade = texto(entrada.cidade, 100);
    const email = texto(entrada.email, 150).toLowerCase();
    const telefone = telefoneBrasileiro(entrada.telefone);
    const senha = entrada.senha;
    if (nome.length < 3 || !cidade || !telefone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      falhar(400, 'Confira o nome completo, a cidade, o WhatsApp com DDD e o e-mail.');
    }
    if (typeof senha !== 'string' || senha.length < 8 || senha.length > 128) falhar(400, 'Use uma senha de 8 a 128 caracteres.');
    if (senha !== entrada.repetirSenha) falhar(400, 'As duas senhas precisam ser iguais.');
    const guardada = await senhaGuardada(senha);
    const pecas = pecasDisponiveis();
    const usuario = transacao(() => {
      if (admin && existeAdmin()) falhar(403, 'O administrador já foi configurado.');
      if (db.prepare('SELECT id FROM contas WHERE telefone=? OR email=?').get(telefone, email)) {
        falhar(409, 'Este e-mail ou WhatsApp já está cadastrado. Use a opção Entrar.');
      }
      const id = randomUUID();
      const itens = JSON.stringify(sacola.limpar(pecas, entrada.sacola));
      db.prepare('INSERT INTO contas (id,nome,cidade,telefone,email,senha,papel,sacola,criada_em) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(id, nome, cidade, telefone, email, guardada, admin ? 'admin' : 'cliente', itens, Date.now());
      return db.prepare('SELECT * FROM contas WHERE id=?').get(id);
    });
    if (admin) aposConfigurar();
    iniciarSessao(req, res, usuario);
    return dadosDaConta(usuario, pecas);
  }

  async function entrar(req, res) {
    limitar('login-ip:' + req.socket.remoteAddress, 80);
    const entrada = await corpoJson(req);
    const identidade = texto(entrada.identidade, 150).toLowerCase();
    const chave = identidade.includes('@') ? identidade : telefoneBrasileiro(identidade);
    limitar('login-conta:' + hash(chave), 12);
    if (!chave || typeof entrada.senha !== 'string' || entrada.senha.length > 128) falhar(401, 'E-mail, celular ou senha incorretos.');
    const achado = db.prepare('SELECT id,senha FROM contas WHERE email=? OR telefone=?').get(chave, chave);
    const confere = await senhaConfere(entrada.senha, achado?.senha);
    if (!achado || !confere) falhar(401, 'E-mail, celular ou senha incorretos.');
    db.prepare('DELETE FROM limites_acesso WHERE chave=?').run('login-conta:' + hash(chave));
    const pecas = pecasDisponiveis();
    const usuario = transacao(() => {
      const atual = db.prepare('SELECT * FROM contas WHERE id=?').get(achado.id);
      atual.sacola = JSON.stringify(sacola.mesclar(pecas, JSON.parse(atual.sacola), entrada.sacola));
      db.prepare('UPDATE contas SET sacola=? WHERE id=?').run(atual.sacola, atual.id);
      return atual;
    });
    iniciarSessao(req, res, usuario);
    return dadosDaConta(usuario, pecas);
  }

  async function alterarConta(req, caminho) {
    const usuario = exigirConta(req);
    const entrada = await corpoJson(req);
    return transacao(() => {
      const atual = db.prepare('SELECT * FROM contas WHERE id=?').get(usuario.id);
      const pecas = pecasDisponiveis();
      if (caminho === '/api/conta/sacola') {
        atual.sacola = JSON.stringify(sacola.alterar(pecas, JSON.parse(atual.sacola), entrada));
        db.prepare('UPDATE contas SET sacola=? WHERE id=?').run(atual.sacola, usuario.id);
      } else {
        if (!pecas.has(entrada.id) || typeof entrada.favorito !== 'boolean') falhar(400, 'Selecione um produto disponível.');
        const favoritos = new Set(dadosDaConta(atual, pecas).favoritos);
        if (entrada.favorito) favoritos.add(entrada.id);
        else favoritos.delete(entrada.id);
        atual.favoritos = JSON.stringify([...favoritos]);
        db.prepare('UPDATE contas SET favoritos=? WHERE id=?').run(atual.favoritos, usuario.id);
      }
      return dadosDaConta(atual, pecas);
    });
  }

  function precoOpcional(valor) {
    if (valor === null || valor === undefined || valor === '') return null;
    if (!Number.isInteger(valor) || valor < 0 || valor > 100000000) falhar(400, 'Informe um valor válido para o preço.');
    return valor;
  }

  function listaTamanhos(valores) {
    if (!Array.isArray(valores)) falhar(400, 'Informe os tamanhos separados por vírgula.');
    if (valores.length > 40) falhar(400, 'Use até 40 tamanhos por produto ou modelo.');
    return [...new Set(valores.map((valor) => texto(valor, 30)).filter(Boolean))];
  }

  function fotoNova(codigo, id) {
    const partes = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(codigo || '');
    if (!partes) falhar(400, 'Use fotos em JPG, PNG ou WebP.');
    const corpo = Buffer.from(partes[2], 'base64');
    const tipo = partes[1];
    const valido = tipo === 'image/jpeg' ? corpo[0] === 255 && corpo[1] === 216 && corpo[2] === 255
      : tipo === 'image/png' ? corpo.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      : corpo.toString('ascii', 0, 4) === 'RIFF' && corpo.toString('ascii', 8, 12) === 'WEBP';
    if (!valido || corpo.length > 2 * 1024 * 1024) falhar(400, 'Cada foto deve ter até 2 MB e estar em JPG, PNG ou WebP.');
    return { id, tipo, corpo };
  }

  async function salvarProduto(req, id) {
    exigirConta(req, 'admin');
    const entrada = await corpoJson(req, 18 * 1024 * 1024);
    const nome = texto(entrada.nome, 120);
    const departamento = texto(entrada.departamento, 35);
    const estilo = texto(entrada.estilo, 45);
    const descricao = typeof entrada.descricao === 'string' ? entrada.descricao.trim().slice(0, 2500) : '';
    if (!nome || !Object.hasOwn(dadosIniciais.departamentos, departamento) || !descricao) falhar(400, 'Preencha o nome, o departamento e a descrição do produto.');
    if (estilo && dadosIniciais.estilos[estilo]?.departamento !== departamento) falhar(400, 'Escolha um tipo válido para o departamento.');
    if (!Array.isArray(entrada.fotos) || entrada.fotos.length < 1 || entrada.fotos.length > 6) falhar(400, 'Adicione de 1 a 6 fotos.');
    if (!Array.isArray(entrada.variantes) || entrada.variantes.length > 12) falhar(400, 'Adicione até 12 modelos.');
    if (typeof entrada.ativo !== 'boolean') falhar(400, 'Informe se o produto deve aparecer na loja.');
    const atual = id ? db.prepare('SELECT dados,ativo,versao FROM produtos WHERE id=?').get(id) : null;
    if (id && !atual) falhar(404, 'Produto não encontrado.');
    if (atual && entrada.versao !== atual.versao) falhar(409, 'O produto mudou em outra janela. Reabra o produto antes de gravar.');
    const anterior = atual ? lerProduto(atual) : null;
    const novos = [];
    const fotosAtuais = new Map((anterior?.fotos || []).map((foto) => [foto.src, foto]));
    const fotos = entrada.fotos.map((foto) => {
      if (!foto || typeof foto !== 'object') falhar(400, 'Foto inválida.');
      if (fotosAtuais.has(foto.src)) return fotosAtuais.get(foto.src);
      const nova = fotoNova(foto.dados, randomUUID());
      novos.push(nova);
      return { src: '/media/' + nova.id, alt: nome };
    });
    const variantesAnteriores = new Set(anterior?.variantes?.map((opcao) => opcao.id));
    const idsVariantes = new Set();
    const variantes = entrada.variantes.map((opcao) => {
      const nomeOpcao = texto(opcao?.nome, 60);
      const idOpcao = variantesAnteriores.has(opcao?.id) ? opcao.id : randomUUID();
      if (!nomeOpcao || idsVariantes.has(idOpcao)) falhar(400, 'Preencha o nome de cada modelo.');
      idsVariantes.add(idOpcao);
      return {
        id: idOpcao, nome: nomeOpcao, tamanhos: listaTamanhos(opcao.tamanhos), preco: precoOpcional(opcao.preco),
        foto: fotos[opcao.foto]?.src || '',
      };
    });
    const manteveCapa = anterior?.fotos[0]?.src === fotos[0].src;
    const produto = {
      id: id || randomUUID(), nome, departamento, estilo, descricao, preco: precoOpcional(entrada.preco),
      tamanhos: listaTamanhos(entrada.tamanhos), fotos, variantes,
      tags: texto(entrada.tags, 250), referencia: entrada.referencia === true,
      origem: anterior?.origem || '', enquadramento: manteveCapa ? anterior.enquadramento : '',
      imagemMenor: manteveCapa ? anterior.imagemMenor : '',
    };
    const ativo = Number(entrada.ativo);
    const versao = transacao(() => {
      if (atual) {
        const mudou = db.prepare('UPDATE produtos SET dados=?,ativo=?,versao=versao+1 WHERE id=? AND versao=?')
          .run(JSON.stringify(produto), ativo, produto.id, atual.versao);
        if (!mudou.changes) falhar(409, 'Este produto mudou em outra janela.');
      } else {
        db.prepare('INSERT INTO produtos (id,dados,ativo) VALUES (?,?,?)').run(produto.id, JSON.stringify(produto), ativo);
      }
      for (const nova of novos) db.prepare('INSERT INTO fotos (id,produto,tipo,corpo) VALUES (?,?,?,?)').run(nova.id, produto.id, nova.tipo, nova.corpo);
      for (const foto of fotosAtuais.values()) {
        if (foto.src.startsWith('/media/') && !fotos.some((usada) => usada.src === foto.src)) {
          db.prepare('DELETE FROM fotos WHERE id=? AND produto=?').run(foto.src.slice(7), produto.id);
        }
      }
      return atual ? atual.versao + 1 : 1;
    });
    return { ...produto, ativo: Boolean(ativo), versao };
  }

  const clienteOnline = 'EXISTS (SELECT 1 FROM sessoes s WHERE s.conta=c.id AND s.atividade_em>=? AND s.vence>?)';

  function listarClientes(parametros) {
    const agora = Date.now();
    const busca = texto(parametros.get('busca'), 100);
    const buscaTelefone = /^[+\d\s().-]+$/.test(busca) ? telefoneBrasileiro(busca) || busca.replace(/\D/g, '') : '';
    const apenasOnline = parametros.get('status') === 'online';
    const filtro = `WHERE c.papel='cliente' AND (?='' OR instr(lower(c.nome),lower(?))>0 OR instr(lower(c.cidade),lower(?))>0
      OR instr(lower(c.email),lower(?))>0 OR (?<>'' AND instr(c.telefone,?)>0))`;
    const condicao = apenasOnline ? filtro + ' AND ' + clienteOnline : filtro;
    const args = [busca, busca, busca, busca, buscaTelefone, buscaTelefone];
    if (apenasOnline) args.push(agora - tempoOnline, agora);
    const total = db.prepare('SELECT COUNT(*) AS total FROM contas c ' + condicao).get(...args).total;
    const limite = 24;
    const paginas = Math.max(1, Math.ceil(total / limite));
    const pagina = Math.max(1, Math.min(paginas, Math.trunc(Number(parametros.get('pagina')) || 1)));
    const registros = db.prepare(`SELECT c.id,c.nome,c.cidade,c.telefone,c.email,c.criada_em AS criadoEm,c.ultimo_acesso_em AS ultimoAcessoEm,
      ${clienteOnline} AS online FROM contas c ${condicao} ORDER BY c.rowid DESC LIMIT ? OFFSET ?`)
      .all(agora - tempoOnline, agora, ...args, limite, (pagina - 1) * limite);
    return { clientes: registros.map((registro) => ({ ...registro, online: Boolean(registro.online) })), total, pagina, paginas };
  }

  async function resumoDoPainel() {
    const agora = Date.now();
    const { produtos } = db.prepare('SELECT COUNT(*) AS produtos FROM produtos WHERE ativo=1').get();
    const { clientes, online } = db.prepare(`SELECT COUNT(*) AS clientes, COALESCE(SUM(${clienteOnline}),0) AS online FROM contas c WHERE c.papel='cliente'`)
      .get(agora - tempoOnline, agora);
    return { produtos, clientes, online, crevipa: await crevipa.resumo(),
      enderecoCrevipa: crevipa.enderecoConfiguracao, enderecoPagamentoCrevipa: crevipa.enderecoPagamento };
  }

  function iniciarVinculoCrevipa(req) {
    const usuario = exigirConta(req, 'admin');
    limitar('vinculo-crevipa:' + usuario.id, 30);
    const estado = randomBytes(32).toString('base64url');
    const verificador = randomBytes(32).toString('base64url');
    const desafio = createHash('sha256').update(verificador).digest('base64url');
    const url = crevipa.enderecoAutorizacao(estado, desafio);
    const agora = Date.now();
    transacao(() => {
      db.prepare('DELETE FROM vinculos_crevipa WHERE vence<=?').run(agora);
      db.prepare(`INSERT INTO vinculos_crevipa (sessao,estado,verificador,vence) VALUES (?,?,?,?)
        ON CONFLICT(sessao) DO UPDATE SET estado=excluded.estado,verificador=excluded.verificador,vence=excluded.vence`)
        .run(chaveSessao(req), hash(estado), verificador, agora + 20 * 60_000);
    });
    return { url };
  }

  async function concluirVinculoCrevipa(req) {
    exigirConta(req, 'admin');
    const { estado, codigo } = await corpoJson(req);
    const valorValido = (valor) => typeof valor === 'string' && /^[A-Za-z0-9_-]{43}$/.test(valor);
    if (!valorValido(estado) || !valorValido(codigo)) falhar(400, 'O retorno do Crevipa está incompleto. Inicie a vinculação novamente.');
    const vinculo = db.prepare(`DELETE FROM vinculos_crevipa WHERE sessao=? AND estado=? AND vence>?
      RETURNING verificador`).get(chaveSessao(req), hash(estado), Date.now());
    if (!vinculo) falhar(403, 'O pedido de vinculação expirou ou pertence a outra sessão. Inicie novamente.');
    return crevipa.concluirVinculo(codigo, vinculo.verificador, () => exigirConta(req, 'admin'));
  }

  async function api(req, res, caminho, parametros, origemPedido) {
    if (req.method !== 'GET') {
      const origem = origemConfigurada || origemPedido || 'http://' + req.headers.host;
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== origem)) {
        falhar(403, 'Abra a loja pelo endereço oficial.');
      }
    }
    const rota = req.method + ' ' + caminho;
    switch (rota) {
      case 'GET /api/produtos': return { produtos: listarProdutos() };
      case 'GET /api/conta': return dadosDaConta(usuarioDoPedido(req));
      case 'GET /api/admin/configuracao': return {
        podeConfigurar: !existeAdmin() && Boolean(codigoAdmin()),
        vinculoCrevipa: crevipa.vinculoAtivo,
      };
      case 'POST /api/conta/cadastro': return cadastrar(req, res, false);
      case 'POST /api/conta/presenca': return registrarPresenca(req);
      case 'POST /api/admin/configuracao': return cadastrar(req, res, true);
      case 'POST /api/conta/login': return entrar(req, res);
      case 'POST /api/conta/sair': {
        const chave = chaveSessao(req);
        if (chave) db.prepare('DELETE FROM sessoes WHERE chave=?').run(chave);
        gravarCookie(res, '', 0, req);
        return { ok: true };
      }
      case 'POST /api/conta/sacola':
      case 'POST /api/conta/favoritos': return alterarConta(req, caminho);
      case 'GET /api/admin/produtos': exigirConta(req, 'admin'); return { produtos: listarProdutos(true) };
      case 'POST /api/admin/produtos': return salvarProduto(req, null);
      case 'GET /api/admin/dashboard': exigirConta(req, 'admin'); return resumoDoPainel();
      case 'GET /api/admin/clientes': exigirConta(req, 'admin'); return listarClientes(parametros);
      case 'POST /api/admin/crevipa/iniciar': return iniciarVinculoCrevipa(req);
      case 'POST /api/admin/crevipa/concluir': return concluirVinculoCrevipa(req);
      case 'POST /api/admin/crevipa': {
        const usuario = exigirConta(req, 'admin');
        limitar('crevipa:' + usuario.id, 30);
        const dados = await corpoJson(req);
        return crevipa.conectar(typeof dados.chave === 'string' ? dados.chave.trim() : dados.chave);
      }
      case 'DELETE /api/admin/crevipa': exigirConta(req, 'admin'); return crevipa.desconectar();
      default: {
        const id = caminho.startsWith('/api/admin/produtos/') && caminho.slice('/api/admin/produtos/'.length);
        if (req.method === 'PUT' && id && /^[a-z0-9-]{1,80}$/.test(id)) return salvarProduto(req, id);
        falhar(404, 'Endereço não encontrado.');
      }
    }
  }

  return { api, obterFoto, existeAdmin };
}
