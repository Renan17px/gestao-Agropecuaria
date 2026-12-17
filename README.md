# Gestão de pasto e rebanho (nome provisório: Pastagem)

Plataforma web para o pecuarista de corte: rebanho + vigor dos piquetes por satélite (Sentinel-2),
traduzido em decisão de pasto.

Stack: React + TypeScript + Tailwind (Vite), Supabase (Auth, Postgres com RLS), hospedagem na Vercel.

## Rodar local

```bash
npm install
cp .env.example .env.local   # preencha URL e chave publicável do Supabase
npm run dev                   # http://localhost:8080
```

## Banco de dados

As migrações ficam em `supabase/migrations/` e são aplicadas em ordem.

- `..._fundacao_fazendas_membros.sql`: perfis, fazendas, membros (dono, gerente, vaqueiro),
  funções `is_farm_member` / `has_farm_role`, `create_farm`, `add_farm_member_by_email` e o RLS.
- `..._modelo_tabela_por_fazenda.sql`: modelo comentado para toda tabela nova (coluna `farm_id`
  + as quatro políticas). Copie ao criar piquetes, lotes, animais etc.

Testes de RLS: `psql "$DATABASE_URL" -f supabase/tests/rls_fundacao.sql` (roda numa transação e desfaz tudo).

### Regras de acesso

- O usuário só lê e escreve linhas de fazendas em que é membro.
- Quem cria a fazenda vira dono (`create_farm`).
- Dono e gerente alteram membros; só o dono cria, altera ou remove outro dono.
- A fazenda nunca fica sem dono.
- Só o dono apaga a fazenda; dono e gerente editam os dados dela.

## Deploy (Cloudflare Workers)

O app é estático (SPA). `wrangler.jsonc` publica a pasta `dist` e manda toda rota
desconhecida para o `index.html`.

- Build: `npm run build` · Deploy: `npx wrangler deploy` (ou `npm run deploy`).
- No painel: Workers & Pages > Create > Import a repository > este repo. O deploy é automático a cada push no `main`.
- As variáveis públicas do Supabase estão em `.env.production` (a chave publicável é pública por natureza).
- No Supabase, em Authentication > URL Configuration, coloque o domínio do app como Site URL
  e adicione `https://SEU-DOMINIO/**` nas Redirect URLs (confirmação de e-mail e troca de senha).
