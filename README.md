# KN3 Agropecuária: gestão de pasto e rebanho

Plataforma web para o pecuarista de corte: rebanho + vigor dos piquetes por satélite (Sentinel-2),
traduzido em decisão de pasto.

Stack: React + TypeScript + Tailwind (Vite), MapLibre GL, Supabase (Auth, Postgres com RLS e PostGIS),
hospedagem no Cloudflare Workers.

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
- `..._piquetes.sql`: PostGIS (schema `extensions`), tabela `paddocks` (polígono EPSG 4326, área em ha
  calculada pelo banco, tipo de capim, situação), visão `paddocks_geo` (geometria em GeoJSON) e a função
  `save_paddock`. O banco recusa contorno que se cruza e área menor que 1 ha.
- `20261217200000_gestao_pecuaria.sql`: gestão da pecuária. Parâmetros da fazenda, parceiros,
  lotes, animais, movimentações, pesagens, sanidade, reprodução, estoque, dietas, trato,
  tarefas e lançamentos financeiros. Inclui gatilhos que baixam o estoque no trato e na
  sanidade, funções `move_lot`, `move_animals`, `register_exit`, `adjust_lot_headcount` e as
  visões `stock_balance`, `lot_headcount`, `lot_overview`, `animal_last_weight`. Depende dos piquetes.

- `20261217220000_notas_fiscais.sql`: notas fiscais dos donos. `fiscal_owners` (titulares por CPF e
  estado do certificado) e `fiscal_invoices` (NF-e encontradas). Só dono e gerente leem; quem grava são
  as Edge Functions.
- `20261217230000_emissao_nfe.sql`: emissão de NF-e de venda. `fiscal_emission_settings` (regras fiscais e
  numeração de cada titular, começa em homologação) e `fiscal_emissions` (notas emitidas), mais a função
  `reserve_nfe_number`, que só as Edge Functions chamam.

### Notas fiscais (Nuvem Fiscal)

Edge Functions em `supabase/functions/`:
- `nfe-titular`: cadastra o dono na Nuvem Fiscal, envia o certificado A1 (não fica no nosso banco) e liga a
  busca automática com ciência da operação.
- `nfe-sincronizar`: traz para o banco as NF-e novas de cada titular da fazenda.
- `nfe-emitir`: regras fiscais do titular, emissão da NF-e de venda de gado, consulta, cancelamento,
  DANFE e XML. Testes da montagem da nota: `deno test supabase/functions/_shared/nfepayload.test.ts`.

Segredos das Edge Functions: `NUVEM_FISCAL_CLIENT_ID`, `NUVEM_FISCAL_CLIENT_SECRET` e, opcionais,
`NUVEM_FISCAL_SCOPE` e `NUVEM_FISCAL_API_URL`. O ambiente da emissão (homologação ou produção) é escolhido por
titular na tela, e só passa para produção depois de marcar que o contador conferiu as regras.

Testes de RLS (rodam numa transação e desfazem tudo; o de piquetes precisa do PostGIS):
`psql "$DATABASE_URL" -f supabase/tests/rls_fundacao.sql`, `-f supabase/tests/rls_piquetes.sql` e `-f supabase/tests/rls_pecuaria.sql` `-f supabase/tests/rls_notas_fiscais.sql` e `-f supabase/tests/rls_emissao_nfe.sql`.
Testes das contas (GMD, projeção, lotação): `npm test`.

### Regras de acesso

- O usuário só lê e escreve linhas de fazendas em que é membro.
- Quem cria a fazenda vira dono (`create_farm`).
- Dono e gerente alteram membros; só o dono cria, altera ou remove outro dono.
- A fazenda nunca fica sem dono.
- Só o dono apaga a fazenda; dono e gerente editam os dados dela.
- No rebanho, qualquer membro lança e edita (pesagem, sanidade, trato, tarefas); apagar é só de dono e gerente.
- O financeiro (lançamentos e valores) é só de dono e gerente; o vaqueiro não vê.

## Mapa e piquetes (`/mapa`)

Tela cheia com MapLibre GL: lista de piquetes à esquerda, detalhe à direita, camadas no canto e a linha do
tempo das imagens embaixo. O código fica em `src/mapa/`.

- **Vigor (NDVI):** as telas só conhecem a interface `PaddockVigorSource` (`src/mapa/vigor/`). Hoje a
  implementação é a `MockVigorSource`, com dados simulados e determinísticos (passagem a cada 5 dias,
  nuvens e sazonalidade). A etapa do Sentinel-2 troca a instância em `src/mapa/vigor/index.ts` por uma
  leitura da tabela `paddock_ndvi`, sem mexer nas telas.
- **Lote no piquete:** vem da visão `lot_overview` (parte de rebanho). Sem ela, todos aparecem "em descanso".
- **Fundo do mapa:** configurável por variável de ambiente, sem chave no código (veja `.env.example`):
  `VITE_MAP_STYLE_URL` (padrão: OpenFreeMap Positron), `VITE_SATELLITE_TILES_URL` e
  `VITE_SATELLITE_ATTRIBUTION` (padrão: Sentinel-2 cloudless 2020, da EOX). Se o provedor não responder,
  o mapa segue com fundo liso.
- **Licença dos mapas:** confira os termos de uso de cada provedor antes de produção. O Sentinel-2
  cloudless da EOX tem licença própria por ano de mosaico (alguns anos não permitem uso comercial), e
  serviços gratuitos de tiles costumam limitar volume. Para produção, prefira um provedor contratado
  (com chave em variável de ambiente) ou tiles hospedados por vocês.
- **Importar:** KML (Google Earth) e GeoJSON, até 5 MB. KMZ ainda não.

## Deploy (Cloudflare Workers)

O app é estático (SPA). `wrangler.jsonc` publica a pasta `dist` e manda toda rota
desconhecida para o `index.html`.

- Build: `npm run build` · Deploy: `npx wrangler deploy` (ou `npm run deploy`).
- No painel: Workers & Pages > Create > Import a repository > este repo. O deploy é automático a cada push no `main`.
- As variáveis públicas do Supabase estão em `.env.production` (a chave publicável é pública por natureza).
- No Supabase, em Authentication > URL Configuration, coloque o domínio do app como Site URL
  e adicione `https://SEU-DOMINIO/**` nas Redirect URLs (confirmação de e-mail e troca de senha).
