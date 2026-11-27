# Lipe Imports

Loja da Lipe Imports, em Santa Amélia, PR. Para iniciar a vitrine, o painel e as contas localmente, use Node.js 22.16 ou superior:

```powershell
node server.mjs
```

A vitrine fica em `http://127.0.0.1:5501/` e o painel em `http://127.0.0.1:5501/admin`. No primeiro acesso ao painel, clique em **Configurar primeiro acesso**, informe o código do arquivo `codigo-admin.txt` e escolha seus dados e sua senha. O servidor mostra no terminal onde encontrar o arquivo. O código é descartado depois da configuração.

Em desenvolvimento, as contas, os produtos e as fotos enviadas ficam em `loja.sqlite`, na pasta `%LOCALAPPDATA%\LipeImports` no Windows. Para outra porta ou pasta de dados, configure `PORT` ou `LIPE_DATA_DIR`.

## Hospedagem na Cloudflare

O projeto usa Cloudflare Workers Free com Durable Objects SQLite para o catálogo, as contas, as sessões e as fotos enviadas pelo painel. O banco online começa com a seleção inicial do catálogo. Os dados da loja criada com `node server.mjs` ficam no ambiente local.

Para testar a configuração da Cloudflare no computador, use `npx --yes wrangler@4 dev --local`. No primeiro deploy com a conta Cloudflare vinculada, rode `npx --yes wrangler@4 login` e `npx --yes wrangler@4 deploy`. O Wrangler executa `node preparar-publicacao.mjs` para copiar os arquivos públicos para `dist-public`. O domínio inicial termina em `workers.dev`. Se a publicação foi criada com `deploy --temporary`, use o link privado de vinculação dentro do prazo informado pelo Wrangler para manter o mesmo projeto na sua conta.

Cadastre `LIPE_ADMIN_SETUP_TOKEN` e `LIPE_CREVIPA_CRYPTO_KEY` como segredos do Worker. O primeiro libera a criação do administrador uma única vez, em `/admin`. O segundo, de 32 bytes em Base64 URL, protege a chave do Crevipa no banco. Preserve esse segredo nas atualizações depois de conectar o Crevipa. É possível trocar o código de primeiro acesso enquanto ainda não existe um administrador.

## Demonstração da compra

1. Escolha um departamento ou busque uma peça.
2. Abra a foto ou o nome de um produto para ver as imagens, o preço, o tamanho e os modelos cadastrados. Na sacola, você pode ajustar a quantidade e remover peças.
3. Clique em **Finalizar pedido** e informe seu nome e sua cidade.
4. Clique em **Continuar no WhatsApp**. O site abre o contato **(43) 99174-9991** com nome, cidade e itens do pedido na mensagem, pronta para o visitante enviar e combinar a entrega ou retirada.

Visitantes podem comprar com a sacola do navegador. Quem cria uma conta pode guardar a sacola e os favoritos entre dispositivos. O login aceita e-mail ou WhatsApp com DDD e senha. O atendimento da loja confirma disponibilidade, tamanhos, valores, entrega e retirada.

## Atualizar o catálogo

No painel, use **Novo produto** ou abra um produto existente. Informe o departamento, a descrição, o preço opcional e as fotos. Os modelos podem ter foto, preço e tamanhos próprios. **Mostrar na vitrine** controla a publicação do produto. A vitrine mostra **Valor sob consulta** quando o preço está em branco.

[catalogo.js](catalogo.js) fornece as categorias e a seleção inicial de produtos. O servidor importa os produtos iniciais na primeira execução. Depois disso, as alterações feitas no painel ficam no banco.

A blusa de cerejas e o short jeans usam os valores da [publicação da loja](https://www.instagram.com/p/DfsFlGKG69K/). Polos, surf e oversized têm atalhos de consulta enquanto faltam produtos confirmados. As camisas de futebol exibem a identificação **Imagem de referência**.

O menu e os filtros têm links diretos como `#futebol`, `#clubes-internacionais` e `#selecoes`.

## Painel administrativo

- **Visão geral** mostra produtos ativos, clientes cadastrados e clientes online. Depois da conexão, também mostra os totais de vendas e recebimentos do Crevipa.
- **Clientes** lista as contas da vitrine e o status de presença. Um cliente aparece online quando uma sessão válida registrou atividade nos últimos 90 segundos. A vitrine atualiza a presença enquanto a página está visível. O histórico de contas anteriores à atualização mantém a data de cadastro vazia.
- **Configurações** mostra os dados do administrador e a opção para conectar ou desconectar o Crevipa.

### Conectar o Crevipa

Com o vínculo automático ativado, o primeiro acesso ao painel abre o formulário de criação do administrador. Ao salvar, o painel abre o Crevipa para o titular entrar com a conta existente e confirmar a loja. O retorno conclui o vínculo e abre a **Visão geral**. Um administrador que já tem conta pode iniciar o mesmo fluxo em **Configurações → Vincular ao Crevipa**.

Publique as rotas do projeto FiadoPro e as migrações `0079_store_sales_connections.sql` e `0080_store_sales_connection_codes.sql`. Defina `CREVIPA_STOREFRONT_ORIGIN` no Crevipa com a origem HTTPS exata da vitrine e `LIPE_CREVIPA_VINCULO=1` na vitrine. O ambiente local permite uma origem HTTP em loopback. A configuração por chave continua disponível nos ambientes em que o vínculo automático está desativado.

O painel lê apenas os totais da loja vinculada. Para invalidar a credencial, use **Revogar chave** no Crevipa. O servidor usa `https://www.crevipa.com.br` por padrão. A variável `LIPE_CREVIPA_ORIGEM` permite apontar para outro ambiente. Na cópia de segurança do banco local da vitrine, inclua também o arquivo `crevipa-chave.bin` se o painel tiver uma conexão configurada.

A **Visão geral** usa o prazo de teste da assinatura já existente no Crevipa. Ao vencer, o painel mostra **Pagar no Crevipa**, que abre o fluxo de pagamento do plano da loja. O catálogo e a administração de produtos funcionam durante esse período. Os totais reaparecem após a confirmação da assinatura pelo Crevipa.

### Camisas de time

A seleção inclui os cinco primeiros clubes do levantamento de vendas de camisas de 2025 da Euroméricas, conforme divulgado pela [MLS](https://es.mlssoccer.com/noticias/mas-efecto-messi-inter-miami-ya-es-top-5-mundial-venta-camisetas). O levantamento compara clubes. O catálogo usa modelos de referência para consulta com a loja.

- Bayern de Munique branca e dourada, baseada na foto enviada na conversa.
- Real Madrid 26/27, Barcelona 26/27, PSG 26/27 e Inter Miami 25/26, baseadas nas imagens de [Real Madrid](https://www.adidas.com.br/camisa-i-real-madrid-26-27/JZ7206.html), [Barcelona](https://store.fcbarcelona.com/pages/home-26-27), [PSG](https://www.psg.fr/en/content/actu_en_-paris-saint-germain-and-nike-unveil-the-2026-2027-psg-club-news-25-26) e [Inter Miami](https://www.adidas.com.br/camisa-i-inter-miami-cf-25-26/JJ1392.html).
- Brasil, Corinthians e Flamengo, com as referências que já faziam parte da vitrine.

## Logo e fotografias

A identidade vem da [foto de perfil da loja](https://www.instagram.com/lipe_imports2001/). O cabeçalho, o login e o rodapé usam uma versão horizontal transparente da águia e do nome da Lipe Imports. O banner da coleção é uma composição de campanha em estúdio criada a partir das fotos das peças da loja, com enquadramentos próprios para computador e celular. Nos detalhes das peças, **Foto da loja** abre a imagem original.

| Fotos da loja | Publicação |
| --- | --- |
| Blusa de cerejas e short jeans | [Foto original](https://www.instagram.com/p/DfsFlGKG69K/) |
| Camiseta off-white | [Foto original](https://www.instagram.com/p/DfZt8aZG7x5/) |
| Conjunto verde | [Foto original](https://www.instagram.com/p/DfHvjVXkT85/) |
| Conjunto branco e preto | [Foto original](https://www.instagram.com/p/DfHriaukbmF/) |
| Conjunto esportivo preto | [Foto original](https://www.instagram.com/p/Dd9DITrEbH-/) |
| Look areia | [Foto original](https://www.instagram.com/p/Dd9d6T7G2_R/) |
| Fachada | [Foto original](https://www.instagram.com/p/DHTjhU6xi3i/) |

A faixa de marcas usa versões WebP dos logotipos da [Nike](https://commons.wikimedia.org/wiki/File:Logo_NIKE.svg), [Adidas](https://commons.wikimedia.org/wiki/File:Adidas_Logo.svg), [Lacoste](https://corporate.lacoste.com/), [Hugo Boss](https://commons.wikimedia.org/wiki/File:Hugo_Boss_logo_2021.svg), [Puma](https://about.puma.com/en/newsroom/images-and-footage), [Oakley](https://visionsourceshowcase.luxottica.com/brands/oakley/) e [New Balance](https://commons.wikimedia.org/wiki/File:New_Balance_logo.svg).
