# Earnport

**Earnport** tracks revenue from exported software services and personal
investments. Built for a Brazilian company under Lucro Presumido, it covers USD
remittances, conversion to BRL, expenses, quarterly IRPJ/CSLL assessment, and
profit distribution.

Single-user app (owner only). The UI uses "Earnport · CNPJ" and "Earnport · CPF".

## Stack

- **Backend:** Go + [PocketBase](https://pocketbase.io) (used as a framework) —
  embedded SQLite, auth, REST/realtime, and business endpoints (tax computation,
  FX rate, data export).
- **Frontend:** React + TypeScript + Vite + Tailwind v4 + TanStack Query.

## Monorepo

```
.
├── backend/         # PocketBase + Go (collections, migrations, tax engine)
│   ├── main.go
│   ├── migrations/  # schema + seed (Go migrations)
│   └── internal/
│       ├── tax/     # Lucro Presumido engine + tests
│       ├── fx/      # USD/BRL exchange rate client (AwesomeAPI)
│       └── api/     # custom endpoints (/api/tax, /api/fx, /api/export)
├── docs/            # database diagrams
├── frontend/        # SPA (Vite)
├── docker-compose.yml
└── Makefile
```

The collections and how they relate are drawn in [docs/database.md](docs/database.md).

## Login (all setups)

Single account: the app authenticates directly against PocketBase's superuser.
There is no separate `users` collection. Create the login in any of these ways:

- **Env vars (recommended for a fresh deploy):** set `EARNPORT_MASTER_EMAIL` and
  `EARNPORT_MASTER_PASSWORD`. The backend creates that login on the first start, so you can
  log in right away. Each value is applied once: restarting keeps the sessions and a password
  changed in the app. **Lost the password?** Set a new `EARNPORT_MASTER_PASSWORD`, different from
  the last one, and restart: it goes to the login there is, which takes the email of the variable too.
- **CLI:** `cd backend && go run . superuser upsert EMAIL PASS` (local), or
  `docker compose exec backend /app/fin superuser upsert EMAIL PASS` (Docker).
- **Install link:** on a fresh DB the backend prints a one-time `pbinstall` link
  on startup; open it (replace `0.0.0.0` with `localhost`) to create the superuser
  at http://localhost:8090/_/.

The same email/password logs into both the PocketBase admin (`:8090/_/`) and the
app UI.

## Deploy

### Docker Compose (local stack)

```bash
# optional: auto-create the login on startup
export EARNPORT_MASTER_EMAIL=you@example.com EARNPORT_MASTER_PASSWORD=change-me

make up           # docker compose up --build -d  (backend :8090, frontend :5173)
make logs         # follow logs
make down         # stop the stack
```

Then open the app at http://localhost:5173 and log in (see **Login** above).

Existing local installs: before starting the renamed Compose project, run
`docker compose -p fabe down` once. The database stays in the existing
`fabe_pb_data` volume, which the new project reuses. Do not use `down -v`.

### Local (without Docker)

```bash
make backend      # :8090  (creates pb_data/ on first run)
make frontend     # :5173  (installs deps, then Vite dev)
make test         # backend and frontend tests
```

Create the login with `make admin EMAIL=.. PASS=..`, or export
`EARNPORT_MASTER_EMAIL`/`EARNPORT_MASTER_PASSWORD` before `make backend`.
The old `FABE_MASTER_*` variables remain accepted during migration.

## CPF

- **Geral** (`/pf/geral`): o que você recebeu e onde foi gasto, por mês ou ano,
  juntando conta e cartão. A fatura paga aparece dividida nas compras dela, sem
  contar duas vezes; sem a fatura importada, fica em uma linha só, "Cartão".
- **Conta** (`/pf/conta`): importe o CSV do extrato
  (`Data;Hora;Descricao;Valor;Saldo`). A tela mostra entradas e saídas por
  categoria, o saldo, o que foi para a conta investimento e se cada fatura do
  cartão bate com o pagamento (ou foi paga de outra forma). Compara também
  o que entrou da empresa com a Distribuição de Lucros do lado CNPJ. Extratos que se sobrepõem não duplicam, e dias
  faltando geram um aviso.
- **Cartão** (`/pf/cartao`): importe o CSV da fatura
  (`Data;Estabelecimento;Portador;Valor;Parcela`). A tela mostra os gastos por
  categoria e as parcelas já contratadas das próximas faturas. A categoria é
  inferida pela loja e pode ser corrigida para a loja toda ou só para uma compra.
  Sem um mês selecionado, soma as faturas do ano e projeta as próximas: parcelas em aberto
  mais a média das compras à vista das últimas 3 faturas.
- **Previsão** (`/pf/previsao`): os próximos 6 meses, somando às parcelas do cartão
  a média do que se repete (água, luz, mercado, combustível, assinaturas) no último
  ano, ou nos meses que houver. Cada categoria ou nome pode ser trocado entre
  "Repete" e "Avulso". Meses sem extrato, ou importados antes do fim, ficam fora da
  média e aparecem em Geral; informe o fechamento e o vencimento da fatura em
  Config → Cartão para valer também para o cartão.
- **Conta investimento** (`/pf/conta-investimento`): valor atual, aplicado e
  resultado da carteira por modalidade e por ativo, o que pode ser resgatado e a
  movimentação da corretora. Importe o XLSX do extrato para ver o saldo parado,
  para onde foi o dinheiro e o que não bate com a conta ou com os ativos
  cadastrados.
- **Renda Fixa** (`/pf/renda-fixa`): CDB e LCI/LCA com taxa CDI, IPCA + taxa ou prefixada.
  O valor aplicado aparece em destaque. CDI,
  IPCA e Selic ficam em Config → Taxas; as estimativas de IPCA e Selic também podem ser
  informadas no modal do investimento.
- **Tesouro Direto** (`/pf/tesouro`): títulos do Tesouro Direto (Selic, IPCA + taxa ou
  prefixado), separados da renda fixa.
- **Fundos Imobiliários** (`/pf/fiis`): informe manualmente ticker, cotas, preço médio,
  cotação e proventos recebidos. A tela mostra o valor atual, a variação de
  preço e o histórico de proventos.

Uma possível evolução futura é atualizar cotações e importar proventos
automaticamente. A versão atual usa somente os valores informados pelo usuário.

## Avisos

Em Config → Notificações, informe a URL de um webhook (Slack, Google Chat, uma automação) para receber:

- **Pendências:** às segundas, às 06:00, quantas há em cada página, sem nomes, datas nem valores. Vem ligado; dá para
  desligar, escolher só CNPJ ou só CPF e informar o endereço do app, que vira o link do aviso. Sem pendências, nada é enviado.
- **Títulos a vencer:** 7, 3 e 1 dia antes e no dia.

"Testar" envia um exemplo com números inventados. Sem URL, nada é enviado.

## Tax parameters

Rates live in the `settings` collection (editable, no code changes):

| Field | Default | Notes |
|---|---|---|
| `irpj_presumption_reduced` | 0.16 | presumption up to the annual revenue limit |
| `irpj_presumption_standard` | 0.32 | presumption above the limit |
| `irpj_reduced_annual_limit` | 120000 | revenue/year under the reduced presumption |
| `irpj_rate` | 0.15 | IRPJ rate |
| `irpj_adicional_rate` | 0.10 | surtax over base > quarterly threshold |
| `irpj_adicional_threshold` | 60000 | quarterly base exempt from the surtax |
| `csll_presumption` | 0.32 | CSLL presumption (always full) |
| `csll_rate` | 0.09 | CSLL rate |

> Validated against the real DARFs (period 31/12/2025: IRPJ R$5,760.66 / CSLL
> R$3,456.39). PIS/COFINS are exempt because this is a service export.

## Data export

Exports are available for backup and for migrating to another database:

- **CSV per collection** — `GET /api/export/{collection}.csv`
- **Full JSON dump** — `GET /api/export/all.json` (all collections, portable)

Both are reachable from the app's **Exportar** page.
