const RegrasDaSacola = (() => {
  const tamanhoIndefinido = 'A confirmar';
  const limiteQuantidade = 99;
  const limiteLinhas = 35;

  function variante(peca, modelo) {
    return peca.variantes?.find((opcao) => opcao.id === modelo);
  }

  function tamanhos(peca, modelo) {
    const opcoes = variante(peca, modelo)?.tamanhos;
    return opcoes?.length ? opcoes : peca.tamanhos ?? [];
  }

  function preco(peca, modelo) {
    return variante(peca, modelo)?.preco ?? peca.preco;
  }

  function mesmaLinha(a, b) {
    return a.id === b.id && a.modelo === b.modelo && a.tamanho === b.tamanho;
  }

  function selecao(pecas, linha) {
    const peca = pecas.get(linha?.id);
    if (!peca) return null;
    const modelo = linha.modelo || '';
    if (peca.variantes?.length && !variante(peca, modelo)) return null;
    if (modelo && !variante(peca, modelo)) return null;
    const tamanho = tamanhos(peca, modelo).includes(linha.tamanho) ? linha.tamanho : tamanhoIndefinido;
    return { id: peca.id, modelo, tamanho };
  }

  function limpar(pecas, itens) {
    const linhas = [];
    if (!Array.isArray(itens)) return linhas;
    for (const item of itens.slice(0, limiteLinhas)) {
      const alvo = selecao(pecas, item);
      if (!alvo || !Number.isInteger(item.quantidade) || item.quantidade < 1) continue;
      const existente = linhas.find((linha) => mesmaLinha(linha, alvo));
      const quantidade = Math.min(limiteQuantidade, item.quantidade);
      if (existente) existente.quantidade = Math.min(limiteQuantidade, existente.quantidade + quantidade);
      else linhas.push({ ...alvo, quantidade });
    }
    return linhas;
  }

  function mesclar(pecas, anterior, visitante) {
    const linhas = limpar(pecas, anterior);
    for (const item of limpar(pecas, visitante)) {
      const existente = linhas.find((linha) => mesmaLinha(linha, item));
      if (existente) existente.quantidade = Math.max(existente.quantidade, item.quantidade);
      else if (linhas.length < limiteLinhas) linhas.push(item);
    }
    return linhas;
  }

  function alterar(pecas, itens, acao) {
    const linhas = limpar(pecas, itens);
    const alvo = selecao(pecas, acao?.item);
    if (!alvo) return linhas;
    const indice = linhas.findIndex((item) => mesmaLinha(item, alvo));
    const item = linhas[indice];

    if (acao.tipo === 'adicionar') {
      if (item) item.quantidade = Math.min(limiteQuantidade, item.quantidade + 1);
      else if (linhas.length < limiteLinhas) linhas.push({ ...alvo, quantidade: 1 });
    } else if (item && acao.tipo === 'remover') {
      linhas.splice(indice, 1);
    } else if (item && acao.tipo === 'quantidade' && (acao.passo === 1 || acao.passo === -1)) {
      item.quantidade = Math.min(limiteQuantidade, Math.max(1, item.quantidade + acao.passo));
    } else if (item && acao.tipo === 'tamanho') {
      const novo = selecao(pecas, { ...item, tamanho: acao.tamanho });
      if (novo.tamanho === item.tamanho) return linhas;
      const existente = linhas.find((linha) => mesmaLinha(linha, novo));
      if (existente) {
        existente.quantidade = Math.min(limiteQuantidade, existente.quantidade + item.quantidade);
        linhas.splice(indice, 1);
      } else {
        item.tamanho = novo.tamanho;
      }
    }
    return linhas;
  }

  return { alterar, limpar, mesclar, mesmaLinha, variante, tamanhos, preco, tamanhoIndefinido, limiteQuantidade };
})();

if (typeof module !== 'undefined') module.exports = RegrasDaSacola;
