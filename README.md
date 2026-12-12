# Casa

App doméstico (PWA) para a família: lista de mercado por setores com monitoramento de preços, receitas extraídas de vídeos, compras da casa por cômodo e cuidados com o pet.

Stack: Next.js 16 (App Router) + TypeScript + Tailwind 4, Supabase (Postgres, Auth, Realtime, RLS), hospedagem no Vercel.

## Fases

| Fase | Conteúdo | Situação |
| --- | --- | --- |
| 1 | Login (Google e e-mail/senha com recuperação), casas, convites por link, PWA, navegação | feito |
| 2 | Lista de mercado: setores, itens fixos, tempo real, preço pago, funciona sem internet | feita |
| 3 | Casa por cômodo (prioridade, preço, link, foto, total) e Salem (ficha, saúde com lembretes, peso, compras com aviso de acabando, anexos) | feita |
| 4 | Receitas a partir de vídeos | a fazer |
| 5 | Monitoramento de preços (Tauste e Confiança em Sorocaba) | a fazer |
| 6 | Alertas por item e grupo, push, central de alertas | a fazer |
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
npm run build && npm start & npm run test:e2e                           # fluxo completo + offline no navegador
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
5. **Login com Google**: no Google Cloud Console, crie um "OAuth client ID" do tipo Web com o redirect `https://SEU_PROJECT_REF.supabase.co/auth/v1/callback`. Cole o Client ID e o Secret em Auth > Providers > Google. Depois, no Vercel, crie a variável `NEXT_PUBLIC_GOOGLE_LOGIN=on` e publique de novo para o botão aparecer.
6. **Vercel**: importe o repositório, defina `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` e publique.
7. O servidor de e-mail padrão do Supabase envia poucas mensagens por hora. Para outras famílias usarem, configure um SMTP próprio (Auth > SMTP), por exemplo o e-mail da Hostinger.

## Como o app é organizado

- `supabase/migrations`: tabelas, RLS e funções. Toda tabela da casa tem `household_id`; as políticas usam `is_member()` e `is_owner()`. Casas e membros só são criados pelas funções `create_household` e `accept_invite`.
- `src/proxy.ts`: renova a sessão e manda quem não está logado para `/login`.
- `src/components/household-provider.tsx`: casa atual (dá para pertencer a mais de uma e alternar).
- `src/app/(app)/mercado`: lista por setores na ordem do percurso da loja, com tempo real entre os membros.
- `public/sw.js`: service worker (cache do app e, na Fase 6, push).
