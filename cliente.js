async function apiLoja(caminho, { metodo = 'GET', dados } = {}) {
  const resposta = await fetch('/api/' + caminho, {
    method: metodo,
    credentials: 'same-origin',
    headers: dados === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: dados === undefined ? undefined : JSON.stringify(dados),
  });
  const conteudo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const erro = new Error(conteudo.erro || 'O serviço está indisponível. Tente novamente.');
    erro.status = resposta.status;
    throw erro;
  }
  return conteudo;
}
