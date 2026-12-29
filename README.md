# Hestia

App doméstico (PWA) para a família: lista de mercado por setores com monitoramento de preços, receitas extraídas de vídeos, compras da casa por cômodo e cuidados com o pet.

Stack: Next.js 16 (App Router) + TypeScript + Tailwind 4, Supabase (Postgres, Auth, Realtime, RLS), hospedagem no Vercel.

## Fases

| Fase | Conteúdo | Situação |
| --- | --- | --- |
| 1 | Login (Google e e-mail/senha com recuperação), casas, convites por link, PWA, navegação | feito |
| 2 | Lista de mercado: setores, itens fixos, tempo real, preço pago, funciona sem internet | feita |
| 3 | Casa por cômodo (prioridade, preço, link, foto, total) e Salem (ficha, saúde com lembretes, peso, compras com aviso de acabando, anexos) | feita |
| 4 | Receitas a partir de vídeos | feito (legenda + IA; áudio depois) |
| 5 | Preços do Tauste e do Confiança: vincular produto, preço na lista, histórico, painel Preços | feita |
| 6 | Alertas de preço e do Salem, push no celular, central de alertas | feita |
| 7 | Polimento: NFC-e, gráficos, acessibilidade | a fazer |

## Rodar no computador

Precisa de Node 22+ e Docker.

```bash
npm install
npx supabase start          # sobe Postgres, Auth, Realtime e o Mailpit (e-mails) local
cp .env.example .env.local  # use a URL e a chave "publishable" que o comando acima mostrou
npm run dev                 # http://localhost:3000
```

E-mails de confirmação e de recuperação de senha aparecem no Mailpit: http://127.0.0.1:54324

## Testes

```bash
npm test                    # testes de unidade (parser da lista, setores, formatos)
SUPABASE_PUBLISHABLE_KEY=... SUPABASE_SECRET_KEY=... npm run test:db   # RLS, convites, tempo real (Supabase local)
npm run build && GEMINI_API_KEY=teste GEMINI_BASE_URL=http://127.0.0.1:4010 npm start & npm run test:e2e   # fluxos no navegador (o teste de receitas sobe uma IA falsa na porta 4010)
```

## Publicar (Supabase + Vercel, planos gratuitos)

1. **Supabase**: crie um projeto em supabase.com (região São Paulo). Depois, na pasta do app:
   ```bash
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF
   npx supabase db push        # aplica supabase/migrations
   ```
2. **Auth > URL Configuration**: Site URL = endereço do Vercel (ex.: `https://casa-app.vercel.app`); Redirect URLs = `https://casa-app.vercel.app/**` e `http://localhost:3000/**`.
3. **Auth > Providers > Email**: deixe "Confirm email" ligado e senha mínima de 8 caracteres.
4. **Auth > Email Templates** (só depois de configurar um SMTP próprio, passo 7): cole o conteúdo de `supabase/templates/confirmacao.html` em "Confirm signup" e de `supabase/templates/recuperacao.html` em "Reset password" (assuntos em português estão em `supabase/config.jsonc`).
5. **Login com Google**: no Google Cloud Console, crie um "OAuth client ID" do tipo Web com o redirect `https://SEU_PROJECT_REF.supabase.co/auth/v1/callback`. Cole o Client ID e o Secret em Auth > Providers > Google. O botão "Entrar com Google" aparece por padrão; para escondê-lo, crie no Vercel a variável `NEXT_PUBLIC_GOOGLE_LOGIN=off` e publique de novo.
6. **Vercel**: importe o repositório, defina `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` e publique.
7. O servidor de e-mail padrão do Supabase envia poucas mensagens por hora. Para outras famílias usarem, configure um SMTP próprio (Auth > SMTP), por exemplo o e-mail da Hostinger.

## Como o app é organizado

- `supabase/migrations`: tabelas, RLS e funções. Toda tabela da casa tem `household_id`; as políticas usam `is_member()` e `is_owner()`. Casas e membros só são criados pelas funções `create_household` e `accept_invite`.
- `src/proxy.ts`: renova a sessão e manda quem não está logado para `/login`.
- `src/components/household-provider.tsx`: casa atual (dá para pertencer a mais de uma e alternar).
- `src/app/(app)/mercado`: lista por setores na ordem do percurso da loja, com tempo real entre os membros.
- `public/sw.js`: service worker (cache do app e, na Fase 6, push).

## Receitas (Fase 4)

Cole o link (Instagram, TikTok, YouTube) ou a legenda. O servidor busca o texto público do post e a IA (Gemini, do Google) monta a receita para você revisar antes de salvar. Limite de 30 leituras por casa a cada 24 h.

Links de sites também funcionam. Quando a página tem o vídeo da receita, o link dele é guardado em `recipes.video_url` e o vídeo aparece acima do modo de preparo (YouTube, Instagram, TikTok e Vimeo tocam no app; o Dailymotion abre no site dele). O app não copia o vídeo.

Também dá para ler de fotos e prints (livro, caderno, tela), até 6 por receita. As imagens são reduzidas no aparelho, vão direto para o Gemini e não ficam guardadas.

Cada receita tem uma nota da casa em `recipes.rating`, de 0 a 5 com meia estrela, e a lista filtra a partir dela. As duas colunas vêm da migração `20261229000023_receitas_video_nota.sql`, que precisa ser aplicada antes de publicar o código.

A leitura da receita usa a API do Gemini (modelo `gemini-3.8-flash`, com `gemini-3.6-flash` e `gemini-3.5-flash-lite` de reserva quando o principal está sobrecarregado; troque o principal com `GEMINI_MODEL`). A chave fica em Vercel > Settings > Environment Variables como `GEMINI_API_KEY` (projeto do Google AI Studio com faturamento ativo). Sem ela, o app abre o formulário para digitar a receita.

### Modo cozinha

Tempos e gramas saem do texto já salvo; os ingredientes do passo usam também o que está em `recipe_ingredients.used_in`:

- `timers.ts` acha os tempos do passo ("35 a 40 minutos" marca 35 e avisa do limite). O cronômetro guarda a hora de término, então continua certo se o app recarregar. O alarme só toca com o modo cozinha aberto.
- `step-ingredients.ts` mostra os ingredientes citados no passo, já nas porções escolhidas. Na dúvida entre dois (duas farinhas), mostra os dois. Se o mesmo ingrediente está em duas linhas da lista, mostra só a do passo quando todas têm passo guardado; senão, avisa para conferir qual usar.
- `grams.ts` converte xícara (240 ml) e colheres em gramas só para ingredientes da tabela, baseada na [King Arthur Baking](https://www.kingarthurbaking.com/learn/ingredient-weight-chart). Fora dela, não converte.
- `cook-session.ts` guarda no aparelho, por 12 h, o passo, as porções e os cronômetros.

Teste no navegador, sem Docker: `tests/e2e/fluxo-cozinha.mjs` (instruções no começo do arquivo).

### Semana, assistente e nutrição

Precisa da migração `20261229000025_receitas_semana.sql`, aplicada antes de publicar o código.

- **Semana** (`/receitas/semana`): refeições por dia em `meal_plans`. `week.ts` soma os ingredientes numa lista única; xícaras e colheres viram g ou ml quando o peso é conhecido. A função `send_recipes_to_list` manda para o Mercado e marca as refeições de uma vez, para não somar em dobro.
- **Assistente** (`/api/receitas/assistente`): responde dúvidas da receita aberta com o Gemini, usando a mesma `GEMINI_API_KEY`. Limite de 40 perguntas por casa a cada 24 h, separado das leituras. A conversa não fica guardada.
- **Nutrição** (`nutrition.ts` e `foods.ts`): soma a [TACO, 4ª edição (NEPA/UNICAMP)](https://www.nescon.medicina.ufmg.br/biblioteca/imagem/1549.pdf), sem IA. Mostra o que ficou de fora e só estima com 70% ou mais dos ingredientes conhecidos.

Teste no navegador, sem Docker: `tests/e2e/fluxo-semana.mjs`.

### Partes, origem na lista e custo

Precisa da migração `20261229000027_receitas_partes_origem.sql`, aplicada antes de publicar o código.

- **Partes**: cada ingrediente guarda a parte (`section`: massa, recheio) e os passos em que entra (`used_in`, a partir de 1). A leitura só preenche o que a fonte deixa claro; na edição, use "Parte e passos". Mudar a ordem dos passos leva os números junto.
- **Origem na lista**: `send_recipes_to_list` guarda em `recipe_sends` e `recipe_send_items` o que cada receita pôs na lista. O botão "Receitas" da lista mostra isso, e `undo_recipe_send` tira só a parte daquela receita. Item comprado ou posto à mão fica. Quando um item sai da lista, a origem dele é apagada. As funções antigas (`add_recipe_items_to_list` e `send_meal_plan_to_list`) continuam no banco para quem está com o app antigo aberto.
- **Custo**: `cost.ts` converte xícaras e colheres com a mesma tabela de `grams.ts`. Sem peso conhecido, o ingrediente fica fora da conta.

Teste no navegador, sem Docker: `tests/e2e/fluxo-partes.mjs`.

## Preços (Fase 5)

- Adaptadores em `supabase/functions/_shared/prices/` (Tauste: HTML da busca e da página do produto; Confiança: `/ccstore/v1/prices/{id}` com os cabeçalhos da unidade).
- Edge Function `precos`: `search` e `refresh` com o login do usuário; `collect` com o cabeçalho `x-cron-secret`.
- `stores.auto_collect`: o Confiança é coletado às 9h e 17h (pg_cron, migration 0006). O robots.txt do Tauste não permite robôs, então o preço dele só atualiza quando alguém da casa abre o item ou toca em "Atualizar".
- Publicar: aplicar as migrations (a 0006 gera o segredo da coleta no Vault), `supabase functions deploy precos --no-verify-jwt` e criar no Vault `precos_project_url` com a URL do projeto.
- Testes locais: `npx supabase functions serve --env-file` com `TAUSTE_BASE_URL`, `CONFIANCA_BASE_URL` (lojas falsas de `tests/e2e/mock-stores.mjs`, porta 4020, pelo gateway da rede docker) ; o segredo da coleta local é o do Vault (`teste-cron` nos testes).

## Preço automático (migration 0009)

- Todo item vem com `auto_price` ligado: em cada supermercado da casa, a ação `auto` da função `precos` procura o item e fica com o produto equivalente ao das outras lojas (regras em "Comparação justa"), respeitando marca preferida, similares aceitas e o tamanho da lista. A tela mostra marca e tamanho ("Jussara · 1 L").
- A lista do mercado chama a ação ao abrir e quando entram itens novos (lotes de 8, até 6 h entre buscas da casa; 10 min por item). Loja onde a pessoa vinculou o produto à mão (`store_products.auto = false`) fica como está. Item vinculado passa a ser monitorado (coleta e alertas).
- A busca nas lojas só roda por ação de alguém da casa (abrir a lista, abrir o item, "Atualizar"); a coleta agendada só atualiza o preço do produto já escolhido.

## Comparação justa (migration 0024)

- **Idêntico, similar ou fora** (`_shared/prices/match.ts`): mesmo código de barras é idêntico; sem código, precisa bater produto, marca, versão e tamanho. Mudou algo, é similar e guarda o motivo ("marca Batavo em vez de Aviação", "500 g em vez de 480 g", "tem a mais “integral”"). Na dúvida (marca não informada, códigos diferentes, peso estimado), nunca é idêntico. Fica fora outro produto de nome parecido, embalagem com mais do dobro do tamanho ou diferenças demais. Atacadão, lojas VTEX e Confiança informam o código; Pão de Açúcar, Tauste e Tenda não.
- **Outro produto com o mesmo nome** (tabelas em `match.ts`): batata-doce ou yacon não é batata, couve-flor não é couve, legume em cubos não é o inteiro, feijão preto não substitui o carioca. Variedade do mesmo produto (batata asterix ou inglesa, manga tommy ou palmer) continua valendo, com o motivo. O tipo do item libera a palavra dele ("Batata" com tipo "doce").
- **A referência é o que a casa comprou:** ler um cupom grava marca, tipo e tamanho no item (`src/lib/receipt-save.ts`). A busca procura isso primeiro e o produto que combina vira a base; onde não há, entra o mais parecido com o motivo ("marca Visconti em vez de Pullman"). Em hortifrúti a marca do produtor não conta. "Outras marcas aceitas", se preenchido, limita. Nomes do dia a dia ("Calabresa", "Vanish") viram o nome usado nas lojas em `FULL_NAMES` (`pick.ts`).
- **Qual produto em cada loja** (`lineup.ts` e `gather.ts`): as lojas são olhadas juntas e vence o produto que existe igual em mais delas; onde falta, o mais parecido; entre iguais, o mais barato. A escolha feita à mão vira a base. Uma segunda busca, com a marca e o tamanho da base, tenta achar o idêntico nas lojas que faltaram. Loja que não responde é erro, não "sem o produto".
- **Mesma cesta** (`src/lib/market-compare.ts`, tela em `mercado/basket-compare.tsx`): a soma de cada mercado usa só os itens que todos os comparados têm, convertidos para a mesma quantidade. Mercado com menos da metade dos itens do mais completo (`MIN_COVERAGE`) fica fora, com aviso e botão para incluir. Diferença menor que 1% é empate. A tela mostra quantos itens entraram, quantos são similares, quais ficaram fora e por quê; dá para comparar só os idênticos. O comparativo da compra usa a mesma tela.
- Na lista, idêntico ou similar é calculado na hora com os produtos salvos; na compra, os motivos ficam em `purchase_quotes.differences` (nulo nas cotações antigas, que contam como similares).
- Publicar nesta ordem: migration 0024, função `precos`, app.

## Importar lista

No Mercado, menu ⋯ › Importar lista (ou o botão na lista vazia). Aceita texto colado (app Notas, WhatsApp, e-mail) e arquivos .docx, .doc (melhor esforço), .odt, .rtf, .txt, .md, .csv e .html, lidos no próprio aparelho. Títulos como "Limpeza:" definem o setor; itens riscados na nota vêm desmarcados; repetidos somam a quantidade. Código em `src/lib/import-list.ts` e `src/lib/import-files.ts`; e2e em `tests/e2e/fluxo-importar.mjs`.

## Alertas e push (Fase 6)

- Migration `20261212000007_alertas.sql`: `alerts` (central da casa, sem repetir o mesmo aviso), `push_subscriptions`, `alert_prefs`, `households.alert_threshold` (5% por padrão) e a agenda `alertas` (a cada 30 min, 8h–20h30 em São Paulo).
- `public.generate_alerts()`: preço atual de produto monitorado vs. última compra do item, a partir do limite da casa; lembretes do Salem no dia do aviso e quando atrasam.
- Edge Function `alertas` (verify_jwt false): `dispatch` (agenda, mesmo segredo do Vault da coleta de preços), `public_key` e `test`. Web Push próprio em `supabase/functions/_shared/push/webpush.ts` (RFC 8291/8292, só WebCrypto). As chaves VAPID são geradas pela função na primeira vez e ficam no Vault; só envia para serviços de push conhecidos (Apple, Google, Mozilla, Microsoft).
- iPhone: os avisos só funcionam com o app na Tela de Início (iOS 16.4+); a tela Alertas explica o passo a passo.
- Publicar: aplicar a migration 0007 e publicar a função `alertas`. Nada para configurar à mão.
- Testes: `tests/db.fase6.integration.test.ts` e `tests/e2e/fluxo-fase6.mjs` usam um serviço de push falso (`tests/e2e/mock-push.mjs`, porta 4030) que confere a assinatura e decifra como o celular; `functions serve` precisa de `PUSH_TEST_ORIGINS=http://172.18.0.1:4030`.

## Polimento (Fase 7)

- Cupom fiscal: “Ler QR Code do cupom” (câmera, foto ou link) em Mercado → Registrar compra. O navegador lê o QR Code (jsQR); a rota `/api/nfce` busca a página da Sefaz (só `https` em `*.gov.br` de Sefaz/Fazenda, até 4 redirecionamentos, 15 s, 2 MB) e `src/lib/nfce.ts` extrai loja, CNPJ, data, total e itens. A pessoa revisa, liga cada linha a um item da lista e grava `receipts` + `purchases` (chave de acesso única por casa).
- Gastos (`/mercado/gastos`): gasto por mês (12 meses), por loja, itens que mais pesaram e cupons lidos. Histórico de 90 dias com a linha do preço pago no painel de preços do item.
- Alertas: contador de novos na aba (por pessoa, `alert_reads` + `mark_alerts_read`) e alerta da cesta do setor (soma do menor preço atual de 2+ itens monitorados do setor vs. o que foi pago).
- Migration `20261212000008_polimento.sql`. Publicar: aplicar a migration 0008 (a função `alertas` não muda).
- Testes: `tests/db.fase7.integration.test.ts`, `tests/e2e/fluxo-fase7.mjs` (Sefaz falsa na porta 4040: rodar o app com `NFCE_TEST_ORIGIN=http://127.0.0.1:4040 npm start`) e `tests/e2e/acessibilidade.mjs` (axe-core em todas as telas, claro e escuro, e Lighthouse no celular).

## Compras e comparativo (migration 0020)

- **Mercado > Compras**: histórico dos cupons lidos (data, loja, total pago), agrupado por mês. Cada compra abre em `/mercado/compras/[id]` com os itens e o comparativo.
- **Leitura do cupom**: câmera, foto, **PDF ou imagem** (o PDF da NFC-e que chega por e-mail ou a foto do cupom inteiro: `src/lib/receipt-file.ts` procura o QR Code com pdf.js e jsQR) e link.
- **Marca, tipo e tamanho**: `src/lib/nfce-product.ts` separa produto, marca (lista de marcas comuns + as da casa), tipo ("T1" → tipo 1) e tamanho do nome abreviado do cupom. Com código de barras válido, `/api/nfce` consulta o Open Food Facts (só o código do produto, 3 s no máximo; `PRODUCT_LOOKUP=off` desliga). A pessoa confere e edita antes de salvar.
- **Lista geral**: ao salvar, o produto ligado recebe a marca comprada (troca a preferida), o tipo e o tamanho; itens sem produto viram produtos novos no catálogo (fora da lista de compras). O preço automático é refeito com esses dados.
- **Comparativo**: Edge Function `precos`, `action: "compare"`: para cada item, o produto comprado (mesma marca; a granel, o kg) ou o mais parecido dela em cada loja da casa, com o que muda; salva em `purchase_quotes`. Roda em partes de 6 itens; o app chama até terminar. Contas em `src/lib/receipt-compare.ts`.
- Vocabulário do cupom (abreviações, marcas, linhas de produto como Fandangos → Elma Chips, palavras de tipo) num lugar só: `src/lib/receipt-words.ts`. Gravação na compra e na lista geral: `src/lib/receipt-save.ts` (também usada para reler a nota de uma compra já registrada e para corrigir um item).
- Regras do comparativo em `supabase/functions/_shared/prices/compare.ts` (migration 0021 guarda `basis` e `note`): a granel compara o preço do kg (da loja, convertido do pacote ou estimado pelo peso médio da unidade, marcado "estimado"); embalado, mesma marca e tamanho (outro tamanho da marca é convertido); sem marca ou sem tamanho não compara e a tela pede para completar. Taxas (entrega, sacola) ficam fora.
- Publicar: aplicar as migrations 0020 e 0021 e publicar a função `precos`.

## Receitas: sites, repetidas e soma na lista

- Link de site: `src/lib/recipes/read-site.ts` abre a página (só https público, pelo `safeFetch`) e `site.ts` lê os dados `schema.org/Recipe` ou, sem eles, o texto visível. A IA organiza e traduz; se ela estiver fora do ar, a receita é montada só com os dados estruturados.
- Post que aponta para um site: quando a legenda não traz a receita, o app abre até 3 links dela e só aceita a página se o nome da receita bater com o post.
- Post sem a receita e sem link (Instagram e TikTok): `find-original.ts` procura no site de quem postou (endereço escrito na legenda ou com o nome do perfil, pela busca pública do WordPress) e, com `YOUTUBE_API_KEY`, no canal do autor no YouTube. As regras ficam em `original.ts`: mesmo autor, nome compatível, todo ingrediente citado no post presente na receita e um único resultado. Na dúvida, não aceita e pede o vídeo. A tela mostra de onde a receita veio (`foundAt`).
- Legenda do TikTok: vem do JSON da página pública (`parseTikTokPage`), porque em 12/2026 o oEmbed parou de mandar legenda, autor e capa.
- Custo da IA: o cabeçalho `x-leitura` traz modelo, tempo e tokens (entrada+saída) de cada tentativa.
- Receita repetida: `link.ts` compara o link com os já guardados antes de gastar uma leitura.
- Soma na lista: `add_recipe_items_to_list` (migration 22) soma g/kg, ml/L e un/dz; em unidade diferente, mantém a quantidade e avisa. Aplique a migration **antes** de publicar o app.
