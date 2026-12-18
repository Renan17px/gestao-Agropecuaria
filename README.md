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

- `20261217220000_notas_fiscais.sql`: notas fiscais dos donos. `fiscal_owners` (titulares por CPF) e
  `fiscal_invoices` (NF-e encontradas). Só dono e gerente leem; quem grava são as Edge Functions.
- `20261217230000_emissao_nfe.sql`: emissão de NF-e de venda. `fiscal_emission_settings` (regras fiscais de
  cada titular, começa em homologação) e `fiscal_emissions` (notas emitidas).
- `20261218000000_notaas.sql`: troca de provedor para a Notaas. `fiscal_owner_keys` guarda, no Supabase Vault,
  a chave de API do projeto de cada titular na Notaas (só `service_role` lê, por `get_fiscal_owner_key`;
  o app vê só os 4 últimos caracteres por `fiscal_owner_key_info`). Série de produtor rural 920 a 969;
  a numeração passa a ser da Notaas.
- `20261218210000_frete.sql`: módulo de frete (área de permissão `frete`, fechada para vaqueiro por padrão).
  `frete_caminhoes`, `frete_motoristas`, `fretes` (origem e destino com código IBGE, distância em km),
  `frete_abastecimentos` e `frete_gastos`. Comissão do motorista = % sobre adiantamento + % sobre saldo;
  frete líquido = adiantamento + saldo − seguro. Cidades vêm do IBGE e a distância do OSRM, com reserva em
  linha reta ×1,3 usando `public/data/municipios.json`.
  As telas ficam no site de **Transportes** (`/transportes`), com menu e visual próprios; a marca no topo
  do menu alterna entre Agropecuária e Transportes.
- `20261218220000_frete_produto.sql`: coluna `produto` (texto livre) em `fretes`.
- `20261218230000_frete_financeiro.sql`: `frete_lancamentos`, entradas e saídas manuais do transporte, pagas ou
  futuras (sem `pago_em` = conta a pagar/receber), com parcelas (`grupo`, `parcela`, `parcelas`).

### Notas fiscais (Notaas)

Cada dono (titular) é um **projeto** na [Notaas](https://docs.notaas.com.br), com o CPF dele, o certificado
A1 (e-CPF, enviado no painel da Notaas) e uma chave de API (`ntaas_...`). O ambiente (homologação ou
produção) é escolhido no projeto, no painel da Notaas, e precisa bater com o da tela "Configurar emissão".
Plano grátis da Notaas: 1 CPF em produção, 5 em homologação, 20 notas por mês. "Notas Recebidas" está em
beta e precisa ser pedida no painel.

Edge Functions em `supabase/functions/`:
- `nfe-titular`: cadastra o titular e guarda a chave de API do projeto dele (cifrada no Vault).
- `nfe-sincronizar`: traz para o banco as NF-e recebidas de cada titular (`GET /recebidas` da Notaas).
- `nfe-emitir`: regras fiscais do titular, emissão da NF-e de venda de gado, consulta, cancelamento,
  DANFE e XML. Endereço do comprador por CNPJ (BrasilAPI) e por CEP (ViaCEP).
  Testes da montagem da nota: `deno test --allow-env supabase/functions/_shared/nfepayload.test.ts`.

Nenhum segredo global é preciso: as chaves ficam por titular, no Vault. Opcional: `NOTAAS_API_URL`.
A emissão só passa para produção depois de marcar que o contador conferiu as regras.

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

## Pastos (`/mapa`)

Tela cheia com MapLibre GL: lista de piquetes à esquerda, detalhe à direita, camadas no canto e a linha do
tempo das imagens embaixo. O código fica em `src/mapa/`.

- **Vigor (NDVI) real, ponto a ponto:** as telas só conhecem a interface `PaddockVigorSource`
  (`src/mapa/vigor/`). A implementação padrão, `SentinelVigorSource`, usa as passagens reais do
  Sentinel-2 L2A (10 m, a cada ~5 dias) do acervo aberto na AWS, sem conta nem chave:
  1. o catálogo STAC Earth Search (`VITE_STAC_URL`, padrão `https://earth-search.aws.element84.com/v1`,
     coleção `sentinel-2-c1-l2a`) lista as passagens dos últimos 12 meses sobre a fazenda;
  2. o navegador baixa só a janela da fazenda das bandas B04, B08 e da classificação SCL (nuvem e sombra),
     por requisições de intervalo nos arquivos COG (`src/mapa/satelite/`);
  3. NDVI por pixel, média por piquete só com pixels sem nuvem, e % limpa medida dentro dos piquetes.
  Os cálculos ficam no IndexedDB do navegador (passagem antiga não muda): a segunda visita não baixa nada.
  Primeira visita de uma fazenda de ~1 500 ha: ~4 s até a primeira imagem e ~15 MB com o histórico.
  `VITE_VIGOR_FONTE=simulado` volta para a `MockVigorSource` (dados simulados, para testes).
  Próximo passo natural: uma Edge Function fazendo a mesma conta no servidor e gravando em `paddock_ndvi`
  (histórico longo e alertas sem depender do navegador).
- **Camadas:** Cor natural (foto da passagem, banda TCI); índices NDVI, NDRE, MSAVI, RECI e NDMI
  (fórmulas em `src/mapa/indices.ts`; as bandas extras B05, B8A e B11 só são baixadas quando o índice é
  escolhido), cada um ponto a ponto ou pela média do Pasto, com o valor do ponto ao passar o mouse ou
  tocar; e Massa estimada (conta genérica a partir do NDVI, não calibrada).
- **Nome na tela:** a interface chama os piquetes de "Pastos" (sempre com P maiúsculo) e a tela de "Pastos" (pedido do renan, 17/12/2026). No código e
  no banco continuam `paddocks`/piquete.
- **Crédito:** os dados do Sentinel-2 são do programa Copernicus, de uso livre (inclusive comercial) com o
  crédito "contém dados Copernicus Sentinel modificados", que o mapa mostra.
- **Lote no piquete:** vem da visão `lot_overview` (parte de rebanho). Sem ela, todos aparecem "em descanso".
- **Fundo do mapa:** configurável por variável de ambiente, sem chave no código (veja `.env.example`):
  `VITE_MAP_STYLE_URL` (padrão: OpenFreeMap Positron), `VITE_SATELLITE_TILES_URL` e
  `VITE_SATELLITE_ATTRIBUTION` (padrão: Sentinel-2 cloudless 2025, da EOX: mosaico anual sem nuvem, não é a imagem do dia). Se o provedor não responder,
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
