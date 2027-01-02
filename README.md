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
│       ├── bcb/     # reference rates client (Banco Central)
│       └── api/     # custom endpoints (/api/tax, /api/fx, /api/export)
├── docs/            # database diagrams
├── frontend/        # SPA (Vite)
├── docker-compose.yml          # development
├── docker-compose.example.yml  # production, with the published images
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

### Production

Every push to main that passes the tests publishes two images,
`ghcr.io/schmidt-gabriel/earnport-backend` and `-frontend`.
[docker-compose.example.yml](docker-compose.example.yml) runs them, with health checks and
the database in a volume. Copy it, change the login and start it:

```bash
docker compose pull && docker compose up -d    # the same to update
```

- **Time zone:** `TZ` on the backend decides what "today" is: the routine that runs at 06:00
  (recurring expenses and notices) and the day a quarter locks follow it. The image
  defaults to `America/Sao_Paulo`; without Docker it is the machine's.
- **Going back a version:** each image is also tagged with the full sha of its commit. Use the
  same one on both instead of `latest`. The database is not taken back with it: restore the copy made before the
  update (see **Restoring a copy**).
- **Backend address:** the frontend looks `EARNPORT_BACKEND_URL` up in DNS while running, so the
  backend can be recreated alone. It has to be a name the container's DNS knows (a Compose service,
  a full name on Kubernetes) or an IP, with no path or trailing slash; `/etc/hosts` and `extra_hosts` are not read.
- **Outgoing requests:** the backend asks `economia.awesomeapi.com.br` for the USD/BRL rate and, once a day,
  `api.bcb.gov.br` for the CDI, IPCA and Selic (see **Taxas de referência**), and calls the webhook, if set. Nothing of
  yours goes to the first two. Without access to them the app works all the same, with the values typed or last read.
- **HTTPS:** not included. Put a reverse proxy in front before opening it beyond your network.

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
  Em Pendências, "Selecionar" dá a mesma categoria a vários nomes de uma vez, aqui e na Conta.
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
  movimentação da corretora. Importe o extrato, em XLSX ou em CSV com as mesmas colunas, para ver o saldo parado,
  para onde foi o dinheiro e o que não bate com a conta ou com os ativos
  cadastrados. O que o app não reconhece, como um resgate ou um imposto, vira a
  pergunta "De qual ativo?": basta um toque no título, no FII ou em "De nenhum", e dá para mudar depois.
- **Renda Fixa** (`/pf/renda-fixa`): CDB e LCI/LCA com taxa CDI, IPCA + taxa ou prefixada.
  O valor aplicado aparece em destaque. CDI,
  IPCA e Selic ficam em Config → Taxas; informados à mão, IPCA e Selic também podem ser
  editados no modal do investimento. Os resgates vêm do extrato da corretora, sem digitar
  nada: depois do vencimento o título fica como "Vencido" até o extrato chegar naquele dia, e
  então passa para "Resgatados", com o valor recebido e o resultado. Se o crédito caiu
  em outra conta, um toque dispensa a pergunta.
- **Tesouro Direto** (`/pf/tesouro`): títulos do Tesouro Direto (Selic, IPCA + taxa ou
  prefixado), separados da renda fixa.
- **Fundos Imobiliários** (`/pf/fiis`): informe manualmente ticker, cotas, preço médio
  e cotação. Os proventos vêm do extrato da corretora, importado em Conta
  investimento. A tela mostra o valor atual, a variação de preço e o histórico de
  proventos. "Atualizar cotações" muda todas de uma vez, com uma data só; cotação sem data
  ou de mais de 30 dias aparece como "Cotação antiga", na tela e em Pendências. Os proventos digitados em versões anteriores só valem nos dias sem extrato.

Uma possível evolução futura é atualizar as cotações automaticamente.

## Taxas de referência

Em Config → Taxas, "Atualizar pelo Banco Central" vem ligado: o servidor busca as taxas uma vez por dia, às 06:00 e ao
iniciar, nas séries públicas do Banco Central (SGS). O pedido leva só o número da série e as datas.

| Taxa | Série | Nome no SGS |
|---|---|---|
| CDI | 4389 | Taxa de juros - CDI anualizada base 252 (% a.a.) |
| Selic | 432 | Taxa de juros - Meta Selic definida pelo Copom (% a.a.) |
| IPCA | 13522 | IPCA - em 12 meses (%), o acumulado até o último mês divulgado, não uma projeção |

- As taxas digitadas ficam guardadas: valem até a primeira busca dar certo e voltam ao desligar.
- Se o Banco Central não responde, ou responde algo sem sentido, fica o último valor bom.
- Pendências mostra "Taxa antiga" quando um título em carteira usa uma taxa digitada há mais de 90 dias ou, no automático,
  sem resposta do Banco Central há mais de 10. Taxa digitada antes desta versão só conta a partir do próximo "Salvar";
  salvar sem mudar nada confirma as três.

## Avisos

Em Config → Notificações, informe a URL de um webhook (Slack, Google Chat, uma automação) para receber:

- **Pendências:** às segundas, às 06:00, quantas há em cada página, sem nomes, datas nem valores. Vem ligado; dá para
  desligar, escolher só CNPJ ou só CPF e informar o endereço do app, que vira o link do aviso. Sem pendências, nada é enviado.
- **Contas a vencer:** às 06:00, quantas contas da empresa vencem hoje e em 3 dias, sem nomes nem valores: as despesas a
  pagar, os serviços recorrentes e os DARFs de "Próximos pagamentos", menos o que é automático. Se o webhook não responder, tenta de novo a cada hora até o fim do dia.
  Vem ligado e dá para desligar.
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

Example with the defaults, for a first quarter of R$300,000.00:

- **IRPJ base:** 120,000 × 16% + 180,000 × 32% = R$76,800.00
- **IRPJ:** 76,800 × 15% = R$11,520.00, plus the surtax of (76,800 − 60,000) × 10% = R$1,680.00
- **CSLL:** 300,000 × 32% × 9% = R$8,640.00
- **Total:** R$21,840.00

PIS/COFINS are exempt because this is a service export.

## Data export

Exports are available for backup and for migrating to another database:

- **CSV per collection:** `GET /api/export/csv/{name}`
- **Full JSON dump:** `GET /api/export/backup` (all collections, portable)

Both need a login and are in **Config → Dados**, which also imports the JSON. It first shows what the file holds beside what is stored
and how much adding it would include, and makes a copy of the database before either:

- **Adicionar** adds what is missing and never changes what is stored, the settings included.
- **Sobrescrever tudo** leaves only what is in the file.

## Automatic copies

The backend zips the whole database into `pb_data/backups` every day at 05:00 (7 kept), before an update changes the
database and before a backup is imported. Of these last two, the latest 3 of each always stay and older ones for 30 days, up to
500 MB each. Any other file in the folder is left alone, and so is a copy that was renamed. Config → Dados shows the last one and why one failed, and makes one on
demand. Writing waits while a copy is made, and it needs free space for two more copies of the data.

> **The copies are in the same volume as the database.** They undo a mistake or a bad update, but losing the volume or
> the disk loses them too. Point the folder to another disk, or download the JSON now and then.

To keep them on another disk, mount a folder of it over `backups` in the Compose file:

```yaml
    volumes:
      - pb_data:/app/pb_data
      - /mnt/other-disk/earnport:/app/pb_data/backups
```

Copies already in the volume are hidden, not moved. Each zip holds everything, the login's password hash and the
webhook address included, so keep that folder private.

### Restoring a copy

A restore replaces the whole database, **the login included: the email and password are again those of the day of the copy**, and
open sessions end if they were changed since. If `EARNPORT_MASTER_PASSWORD` has a value newer than the copy, that one is
applied instead. Do not remember it? Set a new value there and restart. (Importing the JSON, even with Sobrescrever, does
not touch the login.)

With the app running, open the PocketBase Admin (`/_/`),
**Settings → Backups**, and restore the copy: the backend restarts by itself. When the app does not start:

```bash
docker compose stop backend
docker run --rm -v fabe_pb_data:/pb_data alpine sh -c \
  "cd /pb_data && rm -f *.db *.db-* && unzip -o backups/NAME.zip"
docker compose start backend
```

`fabe_pb_data` is the volume of this repository's Compose file, `earnport_pb_data` that of the production example; with the folder on another disk, mount it there too
(`-v /mnt/other-disk/earnport:/pb_data/backups`). A copy made before an update has the older schema: starting the new
version applies the update again, so go back to the older image to stay on it.
