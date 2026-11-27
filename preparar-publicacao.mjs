import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

const raiz = new URL('./', import.meta.url);
const pastaPublica = new URL('dist-public/', raiz);
const arquivos = [
  'index.html', 'admin.html', 'styles.css', 'admin.css', 'loja.js', 'catalogo.js',
  'regras.js', 'cliente.js', 'conta.js', 'admin.js', 'admin-painel.js', '_headers',
];

for (const [pasta, extensoes] of [
  ['assets/images/', /\.(webp|jpe?g|png)$/i],
  ['assets/fonts/', /\.(woff2|txt)$/i],
]) {
  mkdirSync(new URL(pasta, pastaPublica), { recursive: true });
  const entradas = readdirSync(new URL(pasta, raiz), { withFileTypes: true });
  arquivos.push(...entradas.filter((entrada) => entrada.isFile() && extensoes.test(entrada.name))
    .map((entrada) => pasta + entrada.name));
}

for (const arquivo of arquivos) copyFileSync(new URL(arquivo, raiz), new URL(arquivo, pastaPublica));
