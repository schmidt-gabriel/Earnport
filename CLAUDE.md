# CLAUDE.md

Guidance for working in this repository.

## What this is

**Earnport**, a financial app for Brazilian software service exporters.
Single-user financial control app for a Brazilian PJ that exports
software/programming services to US clients, receives in USD, brings the money
into BRL, and pays taxes under **Lucro Presumido**. Used only by the owner.
The UI uses "Earnport · CNPJ" and "Earnport · CPF".

## Stack

- **Backend:** Go + [PocketBase](https://pocketbase.io) used as a framework (embedded
  SQLite, auth, REST/realtime). One binary. Custom business logic lives in Go.
- **Frontend:** React 19 + TypeScript + Vite + Tailwind v4 + TanStack Query +
  react-router. PocketBase JS SDK for data.
- **Deploy:** Docker Compose (backend `:8090`, frontend `:5173`).
  `frontend/Dockerfile` is multi-stage: the default target is the production
  image (nginx serving the built SPA, ~100MB) and `--target dev` is the Vite dev
  server used by docker-compose. Both listen on 5173 and proxy `/api` and `/_`
  to `$EARNPORT_BACKEND_URL`, so the two are interchangeable. CI pushes the default
  (nginx) target; the nginx proxy config lives in `frontend/nginx.conf.template`. It runs as `nginx`, not root,
  and resolves the backend's name while serving, so recreating only the backend needs no restart. The backend
  runs as root: the existing volume belongs to it.

## Monorepo layout

```
backend/
  main.go                       # PocketBase entry; serves the SPA from ./pb_public
  migrations/                   # Go migrations (schema + seed), applied on startup
  internal/
    tax/                        # Lucro Presumido engine (pure) + tests
    fx/                         # USD/BRL rate client (AwesomeAPI) + tests
    bcb/                        # CDI, IPCA and Selic client (Banco Central, SGS) + tests
    pending/                    # counts what Pendências lists, finds the bills due and the titles held: runs the frontend's rules (bundle.js) in goja
    api/                        # custom endpoints + record hooks
      tax.go                    # /api/tax/compute, /api/tax/lock|unlock, /api/fx, Register()
      tax_periods.go            # quarterly assessment + auto-lock state machine
      export.go                 # /api/export/*: `exportable` lists every collection and its name on the screen
      import.go                 # /api/import/backup: preview, overwrite, append
      copies.go                 # automatic copies of the database (daily, before migrations and imports)
      session.go                # the master login of the environment, 401 for a dead session
      autoregister.go           # auto-debited recurring services post their expense
      notify.go                 # webhook: maturity notices and the test
      pending.go                # webhook: weekly count of what is pending
      bills.go                  # webhook: how many company bills are due today and in 3 days
      rates.go                  # reads the reference rates from Banco Central, daily
      card.go                   # /api/card/import (replaces a month's card invoice)
      account.go                # /api/account/import (replaces the period a statement covers)
      rules.go                  # /api/account/rules, /api/card/rules (the category of many names at once)
frontend/
  src/pages/                    # Dashboard, Remittances, Imports, Expenses,
                                # ProfitDistributions, CompanyAccount, Taxes, YearComparison, Pending, Config, Export, Login,
                                # PersonalOverview, InvestmentAccount, BankAccount, Investments, Fiis, CreditCard, Forecast (CPF)
  src/lib/                      # pb (client + formatters), numberFormat (separator
                                # preference), money (MoneyInput helpers), useCollection,
                                # types, theme, useSortPref, mode (CNPJ/CPF/Config), routes (every address and the old ones),
                                # sidebar (collapsed or not),
                                # period (years and months, pure), year (period of the CNPJ side),
                                # invest (renda fixa calculator), useInvestSettings, useCompanyRelations (statement against records), fiis,
                                # card (invoice CSV, category inference),
                                # coverage (months not imported in full), forecast,
                                # yearFigures (CNPJ totals of a year and what Comparativo charts),
                                # taxes (IRRF by month, the next payment, which DARFs were paid and what Impostos asks to check), useTaxYear (the
                                # assessment of a year and the DARFs, the only place that asks for them),
                                # pending (what every page flags, one list), pendingLists (what it reads),
                                # pendingForms (what is loaded again before a form opens there),
                                # pendingBatch (many names given a category at once),
                                # pendingBundle (the same rules for the backend),
                                # bills (what the company has to pay in a month, for Geral and the webhook notice),
                                # labels (the axes of a chart and the names at the end of its lines), tone (what each colour says), limits (a total against a limit), confirm (before deleting),
                                # distributions (IRRF of a month when one of its records changes),
                                # useSubmit (saving and deleting; its rules in submit, pure), errors (what went wrong, in words),
                                # load (loading, failed or ready), useDialog, session, useSession
  src/components/               # ui primitives, loading (LoadCard, LoadNotice), Layout,
                                # OverviewSections (year strip + month cards of
                                # the landing page), CompanyHeader (period of
                                # the CNPJ pages), charts (SVG chart kit),
                                # invest (CPF: reference rates + position card), the forms shared by a page and
                                # Pendências (ExpenseForm, ProfitForm, InvestmentForm, CompanyLink, categories, origin,
                                # FundPrices) and PendingForm, which picks one, selection (rows picked by checkbox), CategoryBatch (the bar of Pendências that uses it), StatementAlerts ("Falta importar")
  tests/                        # of the pure modules in src/lib, one file per module
docker-compose.yml, Makefile      # data backup lives OUTSIDE the repo (see below)
docker-compose.example.yml        # production, with the images CI publishes
```

## Running

```bash
make up          # docker: backend :8090 + frontend :5173
make backend     # local: go run . serve --http=127.0.0.1:8090
make frontend    # local: vite dev :5173
make test        # backend and frontend tests
make bundle      # after changing what Pendências runs: writes backend/internal/pending again
```

### Tests

Without Go or Node on the machine, from the repo root:

```bash
docker run --rm -v "$PWD/backend:/src:ro" -w /src golang:1.26-alpine sh -c "go vet ./... && go test ./..."
docker run --rm -v "$PWD/frontend:/app:ro" -w /app -e TZ=America/Sao_Paulo node:22-alpine npm test
```

The frontend tests use node's own runner and need no `npm install`; `tests/resolve.mjs` finds the
imports without extension. They cover the pure modules only: no React, no browser. **A rule changed in
`src/lib/` comes with a case in `frontend/tests/`**, always with invented data (the repo is public) and
no dependence on today's date or the time zone. `tsc` does not check them, as that would need
`@types/node`. `.github/workflows/test.yml` runs everything, the frontend in UTC and in São Paulo time: by
itself on each PR and, on main, called by `docker-publish.yml`, which publishes the images only if it passes,
as `:latest` and as the commit's full sha.

**The rules of Pendências and of the bills due run in two places**: the browser and, for the webhook notices, the backend. After changing
anything `lib/pending.ts` or `lib/bills.ts` reaches, run `npm run bundle:pending` in `frontend/` and commit what it writes: `bundle.js`
(embedded in the binary, never edited by hand) and `testdata/pending.json`, node's answers to the invented data of
`tests/pendingFixture.ts`, which `go test` compares with goja's. A new kind of line gets a record there. CI fails when either
is out of date. goja is not a browser: `lib/pendingBundle.ts` lists what those modules must not use. Without Node:

```bash
docker run --rm -v "$PWD:/repo" -v /repo/frontend/node_modules -w /repo/frontend node:22-alpine sh -c "npm ci && npm run bundle:pending"
```

Login (single account): on a fresh DB, PocketBase prints a `pbinstall` link on
startup (replace `0.0.0.0` with `localhost`) to create the first **superuser**.
That same email/password logs into both the admin (`:8090/_/`) and the app UI
(`:5173`): the frontend authenticates against `_superusers` directly (see
`Login.tsx`). There is no separate `users` account. CLI alternative:
`docker compose exec backend /app/fin superuser upsert EMAIL PASS`.

To skip that step entirely, set **`EARNPORT_MASTER_EMAIL`** and
**`EARNPORT_MASTER_PASSWORD`**. The old `FABE_MASTER_*` names remain accepted
during migration. The backend creates that superuser on the first start and applies the values **once each**
(`internal/api/session.go`): the hash of the last pair applied stays in PocketBase's own `_params` table, so a
restart with the same values touches nothing. Sessions stay, and an email or password changed in Config > Usuário is
not undone. **Way back in after a lost password:** put a new value in `EARNPORT_MASTER_PASSWORD` and restart; a value
already applied does nothing. With a single superuser the values go to it, email included, whatever it was changed to in
the app; with several, to the one of that email, created if missing. The first start of a version without that mark still
applies the values if they differ from the login. Leave them unset to disable. Importing a JSON backup touches neither the
login nor that mark. Restoring a copy (zip) brings back both as they were: the email and password of that day, or the
environment's when its value is newer.

A login lasts 24 hours from its last renewal. `useSession` (`lib/useSession.ts`) renews it on load, every 10 minutes
in use and on coming back to the app, and goes to Login when the token is dead, in every tab. Only an answer 401 ends a session,
never the lack of one: PocketBase takes a dead token as a visitor and answers lists with an empty 200, so
`RefuseDeadSessions` turns that into 401, for the records and the batch only: login, health, the admin and the page stay public.

### Working with data / resetting

Real data (2023-2026) lives outside the repo in
a `backup.json` that the owner keeps (gitignored patterns cover it).
After tests that mutate data, reload it: Config → Dados → Importar backup →
Sobrescrever tudo (upload `backup.json`), or:

```bash
curl -s -X POST "http://localhost:8090/api/import/backup?mode=overwrite" \
  -H "Authorization: $TOKEN" -H "Content-Type: application/json" \
  --data-binary @/path/to/backup.json
```

Regenerate it from the running DB: `GET /api/export/backup` piped to the file.

**What an import accepts** (`api/import.go`): a file with every collection the first export already wrote (`backupCore`),
each a list, and at least one record, in UTF-8 (`decodeBackup`, no fallback to another encoding). Newer collections may be missing; ones since dropped are ignored and named in the
preview. Anything else is refused before a record is touched. `mode=preview` writes nothing and answers what the file
holds against what is stored and, from an append rolled back (`tryAppend`), how many of each kind it would add or why it would fail. After any import the settings of both sides exist (`EnsureSettings`).

- Both make a copy of the database first (see **Copies**) and do not start without it. The dialog asks to confirm either, and
  warns when an append would nearly double a kind (`backupGain`: 80% or more of five or more records).
- **Append** never changes what is stored: a record is skipped when its id is there, or its unique key (`uniqueKeys`: the
  settings are one record, a quarter's taxes, ticker, invoice month, the name of a rule), and what refers to it hangs from the stored
  one. Statement rows get new ids on every reimport, so they and the typed dividends are compared by content (`rowKeys`), equal
  ones counted. An invoice that has purchases stored takes none from the file. A new unique index needs a line in `uniqueKeys` (a
  test checks), and a new collection one in `exportable`.

A backup from before the company's CNPJ number was dropped still carries `settings.cnpj`, and one from before the
typed account balance was dropped `settings_invest.account_balance` and `account_balance_at`: the import ignores them,
like any field the schema does not have. One from before the automatic rates turns them on, with the typed ones in use until
the next update. One from before the weekly notice of what is pending has none of its fields:
overwriting with it leaves the notice on, for both sides and without a link, even if it was off. The same goes for `bills_notice`.

In a backup from before the CPF category "Reforma" became "Obra/Reforma" the old name is read as the new one
(`useCurrentCategory`), as the migration did to the stored records; the company's `expenses` have categories of their own.

A backup exported **before** platforms became relations stores platform names and is
refused by the import (422). Convert it first; names missing from the platform list
become inactive platforms, listed on stderr:

```bash
cd backend && go run ./cmd/platformids < old.json > new.json
```

### Copies

`api/copies.go` makes PocketBase zips of the whole database in `pb_data/backups`: every day at 05:00 (or in the background at the
next start when 24h have passed, once the server is up; 7 kept), before pending migrations of the app or of PocketBase and before a
backup is imported. Of these two kinds the latest 3 always stay and older ones for 30 days, up to 500 MB per kind; over that the
middle ones go before the oldest, which is the state before a series of imports (`staleCopies`). Each kind is pruned after a copy
of its own succeeds. A copy is known by its exact name, time included (`parseCopyName`), never by the time of the file, so any
other zip is never touched. The name of the one before migrations ends with a hash of the database: when the latest has the same
one none is made, so a migration that fails at every start leaves a single copy. The copy
before migrations runs in `OnBootstrap`, before the database is opened, and is the only one the start waits for. A
copy that fails is logged ("COPY FAILED") and shown in Config → Dados until a copy succeeds, except the one before migrations, told until the app
restarts; it stops an import but not the start. They hold the login and the webhook, so only `/api/backups` hands them out, to a superuser. Restoring and
moving the folder to another disk: README.

**`sample_data.json`** (in the repo root) is a small synthetic dataset in the same
format, for testing without touching real numbers. It covers both sides of the
R$50k thresholds: Feb/2026 invoices R$48.5k (below) and Mar/2026 R$63.5k (above),
Jan+Feb distributions below R$50k and Mar above (IRRF 10%). Import it the same way:

```bash
curl -s -X POST "http://localhost:8090/api/import/backup?mode=overwrite" \
  -H "Authorization: $TOKEN" -H "Content-Type: application/json" \
  --data-binary @sample_data.json
```

## Collections

`clients` (name, default_platform→, monthly_amount, billing_type monthly|hourly,
pay_frequency monthly|weekly, active), `platforms` (name, active),
`remittances` (client→, platform→, amount_usd, pay_day), `imports` (platform→, amount_usd,
convert_day, rate, amount_brl), `expenses` (date, payee, category free text, amount, notes,
scheduled, paid, payment_type auto|manual, currency BRL|USD, paid_elsewhere),
`recurring_services` (name, category, exp_day, default_amount, payment_type auto|manual),
`profit_distributions` (month, amount, irrf, other_account: no longer used),
`tax_periods` (year, quarter, snapshot fields, locked), `account_transactions` (CNPJ bank
statement: date, position, description, amount, link = record chosen by hand | "none" | "personal" | empty),
`account_rules` (party "in:NAME" | "out:NAME", unique, mark none|personal),
`settings` (singleton, tax params).

CPF (suffix `_invest`, see **Modalidades** below):
`investments_invest` (name, broker, kind cdb|lci_lca|tesouro, indexer
cdi|ipca|fixed|selic, rate_pct, amount, current_value, applied_at, liquidity
daily|maturity|market, maturity; `selic` only pairs with `tesouro`, `cdi` never does;
`current_value` is optional and typed by hand, stored as 0 when empty, and 0 means
"not set", added by `migrations/1752030000_invest_current_value.go`; credit_elsewhere = its redemption was credited in another account),
`settings_invest` (singleton: cdi_rate (0 = not informed), optional ipca_rate and selic_rate estimates
each with its `*_set` flag, all as typed, with the day in `cdi_typed_at`... (empty = not known); rates_mode auto|manual (empty = auto);
of each rate `bcb_cdi`, `bcb_cdi_date` (the day it refers to) and `bcb_cdi_at` (last read; empty = never), and bcb_waiting_since, cash_balance (no longer used), card_closing_day and
card_due_day (1 to 31, 0 = not set), notification_webhook_url, pending_notice on|off (empty = on),
pending_notice_side both|pj|pf (empty = both), app_url (origin only, for the link), bills_notice on|off (empty = on)),
`notifications_invest` (key unique, event, sent_at: log of webhook notices
already delivered (titles and bills) and of the last week whose pending count was dealt with; operational, left out of exports),
`fiis_invest` (ticker, quantity, average_price, current_price, quoted_at,
broker), `fii_dividends_invest` (fii relation, payment_date, amount: dividends typed by hand, no longer created; see
**Fundos Imobiliários**),
`card_invoices_invest` (month "YYYY-MM", unique, paid_elsewhere), `card_transactions_invest` (invoice
relation, date, merchant, holder, amount, installment, installments, category),
`card_rules_invest` (merchant normalized and unique, category),
`account_transactions_invest` (date with the bank's wall-clock time, position, description,
amount, balance, category), `account_rules_invest` (party "in:NAME" | "out:NAME", unique,
category), `recurring_rules_invest` (key "category:NAME" | "name:KEY", unique, mark repeat|once),
`broker_transactions_invest` (date = settlement day, position, description,
amount, balance, link = id of the title or fund the line is of, chosen by hand | "none" | empty).
The legacy `cdi_pct` field remains for old backup imports; new positions use
`indexer` and `rate_pct`.
The settings singleton used to carry the simulation's `amount` and `months` as well;
both were dropped with the Simulação page by
`migrations/1751950000_invest_drop_simulation.go`.

Platforms are records of the `platforms` collection (not a fixed enum), so new ones
are added in Config. `remittances.platform`, `imports.platform` and
`clients.default_platform` are **relations** to it, so a rename reaches every record;
the frontend resolves the id with `usePlatforms().name` (`lib/useCollection.ts`), and
the dropdowns list active platforms plus the one already selected. A platform still
used by a remittance or import cannot be deleted (both require it): deactivate it
instead. Deleting one only a client defaults to clears that default. They used to be
free text; `migrations/1752040000_platform_relation.go` converted them in place,
creating an inactive platform for any name missing from the list. CSV exports write
every relation column as the related record's name, never the id.

## Modalidades (CNPJ / CPF) e Config

The app has two sides, swapped by the switch at the top of the sidebar: the CNPJ
one (everything under `/pj`) and **CPF** (everything under `/pf`). They
share the database; the CPF collections carry the **`_invest`** suffix so the two
never mix in exports, backups or the admin UI. Keep that suffix for anything new
on the CPF side.

The names come from `MODULE_NAME` (`lib/mode.ts`). Whenever the menu is closed the side still shows: before the
page's name in the top bar of a phone ("Config" there), on one line, where it gives way if the name needs the room, and in the switch of the collapsed sidebar. Every menu item has an icon of
`components/cardIcons.tsx`. From `lg` up the sidebar collapses to those icons, each with its name for screen readers and as a
tooltip, the counts on the corner of the icon and no "+" or import shortcut; the choice is kept in localStorage (`lib/sidebar.ts`).

The mode is **derived from the route** (`lib/mode.ts`), never held in state, so the
two can never disagree; localStorage only remembers which side to land on after a
reload: `/` leads to the Geral of the side last used.

**Every address is defined once, in `ROUTES` (`lib/routes.ts`)**: links, menu, router and `pending.ts` read it from
there, never as a literal, and its name in the menu from `PAGE_NAME`, beside it. A page lives at `/pj/<name>` or `/pf/<name>`, in Portuguese, lowercase and without accents,
after its name in the menu or the short form of it (`lucros`, `tesouro`, `fiis`). The CNPJ pages used to be at the root
and Renda Fixa at `/pf`: `redirectOf` maps the old addresses, and `Elsewhere` (`App.tsx`) replaces them, keeping query and
hash; an unknown address leads to Geral. A page that moves again gets a line there. The sidebar
of both sides lists **Geral** first and the other pages in titled groups (`NAV` in `Layout.tsx`): on CNPJ **Financeiro**
(Remessas, Notas Fiscais, Despesas, Conta) and **Resultados** (Distribuição de Lucros, Impostos, Comparativo), on CPF
**Conta** (Conta, Cartão, Previsão) and **Investimentos** (Conta investimento, Renda Fixa, Tesouro Direto, Fundos Imobiliários).

The period is picked at the top of each page with `PeriodHeader` (`components/spending.tsx`),
never in the sidebar: two lists, the years and the months of the selected one, on the same line, centred
on the page. Every page heads with `PageHeader` (`components/ui.tsx`), the only place that lays this out:
title on the left, lists in the middle, actions on the right. The header's own width decides, with one
threshold for every page: the lists sit on the title's line or, where that does not fit, on a line right
below it. On a phone they share that line, smaller but 40px tall, and each scrolls sideways by itself, fading where there is
more: the years in the width of two and a half (one year takes its own), the months in the rest. What is selected is brought into
sight, or, with the whole year, the current month or else the latest with data. A period is
one string, "2026" or "2026-03" (`isMonth` in `lib/period.ts`, pure), which the dates in it start with.
No month selected is the whole year, clicking the selected month clears it, and choosing a year shows
all of it. The subtitle starts with what is shown, in words (`periodLabel`): "Dezembro de 2026" or
"Ano de 2026", "Fatura de dezembro de 2026" on Cartão. It is one line that never wraps, whatever the
period: below the title or, when the lists have their own line, at the other end of the title's, where the note after the
period ("· Extrato importado") is left out if it does not fit and "Distribuição de Lucros" on a narrow phone has only the year. The 12 months are always listed, so switching never moves anything; one without data
(on CPF) or still to come (on CNPJ) is disabled.

Each page says what it opens on, as the last argument of `periodOf` (nothing picked is "", never a
year): Geral on the current month, or the latest one with data (`currentOrLatestMonth`); Conta and
"Movimentação" in Conta investimento on the whole latest year (`latestYear`); Cartão on the latest
invoice (`latestMonth`).

The CNPJ pages use it through `components/CompanyHeader.tsx`, over one period they all share;
a load always starts on the current month. The years and months offered also include any a record of the CNPJ side is
dated in (`periodOptions`), so one dated ahead or mistyped can be reached. Remessas, Notas Fiscais, Despesas and Conta
list the whole year or one month; Distribuição de Lucros and Impostos are `annual` and offer only
the years. Comparativo has no picker and ignores the period. The CNPJ Geral (`monthly`) always has a month selected, that of its cards: in a whole year,
the current one (December in a past year), which is only shown and never written into the shared
period, and clicking it does not clear it. With no month selected Despesas offers only the current month's recurring services. While the lists load, or when one fails, Geral and Impostos say so
(`LoadCard`) instead of showing zeros.

**Config** (everything under `/config`) is a third module that belongs to neither side: the
switch shows with nothing selected, and visiting it never changes the remembered side. While in it, the Config item of
the menu is **Voltar**, which leads to the last page outside it, with its query (kept in memory by `Shell`; after a load, the
Geral of the side last used). A period picked on a CPF page survives that visit, and only that one (`usePicked`). It is a link like any other, so the browser's back button returns to Config. A phone has
it in the top bar too, beside the menu button, as the sections are only in the menu. Each
section is its own route, `/config/<key>`; `/config` and unknown keys redirect to the first
one. The sections and their sidebar groups (**CNPJ**, **CPF**, **Geral**) are listed
once, in `configGroups` (`pages/Config.tsx`), which also gives the page its heading, so a
section does not repeat its own name. What serves both sides goes under **Geral**, like
Rotinas (CNPJ expenses and the notices) and Notificações.

### CPF: a carteira

**Geral** (`/pf/geral`, `PersonalOverview.tsx`) is the CPF landing page: what was received and
where it was spent, by year or month, read only. `lib/overview.ts` (pure) replaces a card
payment by the purchases of the invoice it paid, so nothing counts twice and "Gasto" always
equals "Saídas" on Conta. That needs a payment of exactly the invoice's total; any other stays
as one "Cartão" line. The card therefore counts in the month its invoice is paid.
"Cartão por mês" (`cardByMonth`) follows the same rule, so each column is the "Cartão" part of that month in
"Onde foi gasto"; a payment without its invoice is "Só o pagamento", and a month with neither says why
(`cardGap`, shown by `missing` in `ColumnChart`) instead of showing zero.
Where there is room it has two columns: the two monthly charts side by side, and the cards of "O que
recebi" and "Onde foi gasto" (`columns` in `CategoryBreakdown`) read top to bottom like the Top 10, each column a
list of its own so opening a card never moves the other one. A phone keeps one column: in half of its
width the purchases of an open card are cramped. With an odd number of cards the last
three share a row below both columns (`inColumns`), so no place is left empty. "Recebido" and "Gasto" say
their monthly average (`monthlyAverage`): of the latest 12 complete months before the selected one, which
is compared with it, or of the complete months of the year. Where the line is short, its end is left out.

**Conta investimento** (`/pf/conta-investimento`, `InvestmentAccount.tsx`) heads Investimentos:
summary, one card per modality with its value, cost, result and assets, what can be redeemed,
and "Movimentação" from the broker statement. "Fixed income" below means Renda Fixa and Tesouro. The "Valor atual" summary adds each fixed-income
position's typed-in `current_value` (its invested principal when not set, never the
estimate), the FIIs at market value (quantity × quote, quantity × average price
without a quote) and the last balance of the imported broker statement; it never
depends on the IPCA/Selic estimates, so it is never pending. "Valor aplicado" is the
fixed-income principal plus the FII cost. The "Resultado" summary totals, per
fixed-income position, `current_value - amount` when the current value is set and
the estimated net gain otherwise, plus the FII price changes. Cash distributions are
shown separately. The modality cards list each asset's contribution to that total,
in the order the Renda Fixa, Tesouro and FIIs pages were last sorted by. It also lists the
invested principal in active daily-liquidity positions and the maturity dates and
projected net values of active positions redeemable only at maturity. A missing IPCA
or Selic reference leaves that projected value pending. Future applications and
missing application dates are excluded. If a position without `current_value` lacks
its IPCA or Selic estimate, "Resultado" is marked pending instead of showing a
partial total.

**Redemptions come from the broker's statement, nothing is typed** (`lib/titles.ts`, pure; the backend runs it from the same
bundle as the pendências). `titleStates` gives each title of Renda Fixa and Tesouro a state, worked out on read:
- **held**, through its maturity day;
- **waiting**, past the maturity while the statement does not cover it: it stays in the cards and totals, marked "Vencido"
  with "Importe o extrato". Covered is "full" in `statementCover` on the day it is paid (a weekend is the Monday after it) and on
  the next business day, for a holiday or a slow bank;
- **redeemed**, when that is covered or one credit of 70% of what was applied is tied to it, at any date. It leaves the
  carteira, estimates, Pendências and maturity notices for the "Resgatados" table. "Recebido" is every credit tied to it, what it
  paid along the way included, less its taxes. A smaller credit is income of the title: no alarm, and several never add up to a
  redemption. With no redemption credit it shows "—", the total too, and "Crédito não encontrado" is told until one is tied or
  "Caiu em outra conta" is said (`credit_elsewhere` on the title, undone there or in "Resgatados", cleared by a new maturity).

Partial redemptions are not handled: `doubtOf` (`origin.ts`) asks to confirm, before the title leaves the carteira, a credit before
the maturity under 90% of what the title is worth (typed value or estimate), or any one above 150% of it. The answer for a part is "De nenhum".

**Whatever shows the current titles starts from `heldTitles`**; only the comparison with purchases takes them all.

**No line of the broker's statement may vanish** (`lib/origin.ts`, pure). `lineOrigins` gives each one an origin: a transfer, a
dividend of a registered fund (or a payment and its reversal), a purchase paired to a title or fund, one already listed as a difference, no money moved, or
answered. Anything else is asked "De qual ativo?" in "Não bate com o extrato" and Pendências: no redemption, tax or odd dividend was ever
seen in a real statement, so none is recognised by guessed words. The answer (`link`) is a title, a registered fund (the line then
is a dividend of it, negative ones included) or "De nenhum" (it stays only in the totals of the statement). The likeliest come first
(`candidatesFor`), but nothing is ever tied without a tap. It wins over the text, in the sums of "Movimentação" too (`lineKinds`:
"Rendimentos" there is only what the funds paid, the same as "Proventos recebidos"), can be undone there or changed in its lists
and survives reimports. Which answers count is told in one place, `answersOf` (`lib/links.ts`): a link to something deleted does not,
nor one of a purchase or a note of the stock exchange, which is **never money received**, so those only get "De nenhum".
Money out worded as a title ("CDB") is a purchase, unless tied to a title with a credit on that day or in the 7 before it and more than it: then it is its tax.
After a sale of funds no cost explains the purchases before it, so they are asked too. A new reader of the statement gets its
origin there; `tests/origin.test.ts` runs random statements against it.

**Renda Fixa** (`/pf/renda-fixa`) is the real carteira of fixed-income titles actually
bought. Each record carries `amount` (valor aplicado), `applied_at` and
`broker` ("XP"). The card leads with the **invested principal** and shows the
application date, the typed-in "Valor atual" (only when set) and contracted rate below it. The maturity value is labeled as
an estimate, with the applicable IR bracket. The portfolio subtitle shows the total invested principal. Every input field
of a title lives inside its modal; the optional **estimated IPCA** and
**estimated Selic** references are editable there too, each when its indexer is selected, unless they come from Banco Central.
An IPCA or Selic position has no estimated value until there is that rate.

**Config → Taxas** has the three reference rates (CDI, IPCA and Selic, % a year), read from Banco Central
or, with "Atualizar pelo Banco Central" off, typed. **`ratesOf` (`lib/invest.ts`) is the only place that
chooses**: every estimate reads the rates from it, never from the fields. Automatic is the default; each rate
stays the typed one until Banco Central gives it, and the two are stored apart, so neither overwrites the other.
- `api/rates.go` updates them at startup, at 06:00 (a cron of its own, `referenceRates`), on saving Taxas and by
  "Rodar agora" in Rotinas (`POST /api/invest/rates/update`): in the background, one attempt per rate and none for one already read
  that day. Off asks nothing. It writes only the `bcb_*` columns.
- `internal/bcb` holds the series (CDI 4389, Selic target 432, IPCA in 12 months 13522) and what it believes: 10 s, 64 KB, no
  redirect, a value within limits and of the latest days. The Selic target is published up to the next meeting, so it takes the last
  one **not after today**. Anything else keeps the last good value.
- The IPCA is what the last 12 months had, not an estimate: "IPCA 12 meses" once fetched, "IPCA est." when typed.
- `oldSince` says when a rate is old: typed over 90 days ago (no date, no line), or 10 days without Banco Central giving it
  (`bcb_waiting_since` when it never did), whatever day it refers to. "Taxa antiga" in Pendências only for a rate that a title held and not
  matured uses, one line each, which leads to Taxas. `ratesToSave`: only what changed gets the date of the day, and saving with nothing
  changed confirms the three.

Typed, IPCA and
Selic empty means not informed and a typed 0 is a real 0%; CDI empty or 0 means not informed
and the estimates fall back to `DEFAULT_CDI`, only in `ratesOf`. The
`settings_invest` singleton is shared by Taxas, Cartão, Notificações and the investment modal: all save through `useInvestSettings` (`lib/useInvestSettings.ts`), each
only its own fields, and the first save creates the record. The backend writes just the ones that changed (`keepOtherSettings`), as the
rates of Banco Central may come in at the same moment.

**Tesouro Direto** (`/pf/tesouro`) is a page of its own for the third `kind` (`tesouro`), split
from Renda Fixa by `isTesouro`. Same collection, card and form (`Investments.tsx` with the
`tesouro` prop), without the Tipo field. The modal offers each kind only its indexers
(`indexersFor`): Tesouro takes Selic, IPCA or prefixado, with liquidez diária by default;
CDB and LCI/LCA take CDI, IPCA or prefixado.

There used to be a second page, **Simulação** (`/pf`), a hypothetical "CDB ou LCI?"
comparator with its own valor/prazo and the tie-rate (`equivalentTaxFreePct`). It
was removed along with everything that only served it: the page, `RendaFixaCard`,
the `SimConfig`/`horizon` helpers and the two settings fields.

For positions with liquidity only at maturity, the maturity badge also shows
the number of calendar days remaining (or "hoje" on the due date).

The card shows **the taxa as it was typed** in the form ("98% do CDI",
"IPCA + 6% a.a.", "Selic + 0,05% a.a." or "14,00% a.a. prefixado") plus the IR
bracket. A Tesouro card adds one line with the estimated custódia to date. It does not show the
ganho líquido in reais nor the **% líquido do CDI**: both read as `0` on a position
applied today, which is exactly when the card is looked at.

Investimentos **sorts** by application date, oldest first, with positions without
`applied_at` last (ties by name). An "Ordenar" selector in the header switches to
name (A-Z, pt-BR collation); FIIs offers the same selector, sorting by the record's
`created` date ("Data de cadastro", no schema field for a purchase date) or by ticker.
Each page remembers its choice in localStorage (`lib/useSortPref.ts`, keys
`sort:renda-fixa`, `sort:tesouro` and `sort:fiis`). A backup import keeps `created` (and
`updated`); a backup without them gets the import time. The % líquido do CDI is still
computed in `yieldFor` but neither shown nor used for ordering.

The engine is `frontend/src/lib/invest.ts`, pure and free of React/IO. It runs in
the browser rather than in Go because rate changes recompute the whole carteira on every
keystroke. `yieldFor` is the core: an amount, a taxa and a number of calendar days in,
a gross/net/IR breakdown out. Rules:

- **Capitalização em dias úteis (252/ano):** taxa diária = `(1+CDI)^(1/252)-1`, e o
  rendimento de títulos CDI é `(1 + taxa_diária × %CDI)^dias_úteis`.
  Prefixados usam `(1 + taxa anual)^dias_úteis/252`; IPCA + spread usa
  `(1 + IPCA estimado) × (1 + spread) - 1` como taxa anual, e Selic + spread
  (Tesouro Selic) usa `(1 + Selic estimada) × (1 + spread) - 1` do mesmo jeito.
  Esses valores são estimativas, não histórico de índices ou cotação de mercado
  (nem marcação a mercado do Tesouro).
- **Prazo:** os dias corridos vêm do calendário, contados da data da aplicação; os
  **dias úteis** são derivados por `dias_corridos × 252/365`, o que embute os
  feriados sem precisar de uma tabela deles (12 meses = 365 dias = 252 dias úteis,
  exatamente).
- **IR regressivo** por **dias corridos**, sobre o rendimento: 22,5% até 180, 20%
  até 360, 17,5% até 720, 15% acima. Para **CDB** e **Tesouro**; **LCI/LCA são
  isentas** (`isTaxed`).
- **Custódia B3 (só Tesouro):** 0,20% a.a. (`TESOURO_CUSTODY_RATE`), pro rata por
  dias corridos/365, sobre o valor da posição; no **Tesouro Selic** os primeiros
  R$10.000 são isentos (`TESOURO_SELIC_CUSTODY_EXEMPT`). Aproximação: a base é a
  média entre o aplicado e o valor bruto na data, e a isenção vale por posição (a
  B3 cobra sobre o saldo diário e aplica a isenção ao total do investidor). A
  custódia sai do rendimento antes do IR (IR sobre ganho bruto - custódia) e do
  valor líquido; `yieldFor` a expõe em `custody`.
- **% líquido do CDI** = ganho líquido ÷ ganho de um título a 100% do CDI no mesmo
  prazo. Não é exibido nem ordena a carteira (que segue a data da aplicação).
- **Um título vencido para de render:** a contagem de dias trava no vencimento, e o
  card ganha o badge "Vencido" até o extrato da corretora cobrir o dia.
- **Liquidez no vencimento:** o valor de hoje é uma estimativa contábil, não um
  valor resgatável hoje. Sem IPCA estimado, a carteira marca o total como pendente.
- **Avisos** (badges, nunca parágrafos): um título já vencido marca "Vencido" e um
  sem data de aplicação marca "Sem data de aplicação".

**Fundos Imobiliários** (`/pf/fiis`, FIIs below) is the renda variável page. Each holding is a snapshot of
its ticker, number of cotas, average purchase price and manually entered quote.
The FII broker field suggests brokers already used in either CPF portfolio. The page
shows market value, unrealized price change and received dividends without
combining dividends into the price change. "Atualizar cotações" (`components/FundPrices.tsx`) saves the price and its date of the
funds filled in, each on its own: one that fails is named and the others stay saved. `oldPrices` (`lib/fiis.ts`) says which are old: over
30 days, or without a date. In "Editar", a new price takes the date of today (`priceDay`) unless one is picked. Each old one gets "Cotação antiga" on its card, and all of them one line in Pendências. Positions, average price and quote are typed, as the statement's purchase
lines say none of them. **Dividends come from the broker's statement**, read from its lines on display and never stored:
- `receivedDividends` (`lib/fiis.ts`, pure) is the only list of them, for the page and for "Proventos recebidos" on Conta
  investimento. For the days the statements cover the lines are the only source. A record of `fii_dividends_invest`, typed
  before this, counts only outside them, where the row says "Digitado" and can still be edited or deleted; a covered one is
  ignored, never deleted. Nothing creates new ones.
- `statementCover` (`lib/coverage.ts`): not covered are the days before the first line, after the last, inside a jump of the balances
  (`statementGaps`) and in a month with no line at all. The days at the ends may have been cut partway, so there, and outside, a
  typed record gives way only to a line of the same payment: same fund and day, or within 5 days and 10% of the amount.
- `fundIncome` (`lib/account.ts`) tells a line by its text: "Rendimento" and one ticker ending in 11 to 15, or, when it also names
  another paper (a debenture, a CRI), only if the fund is registered. A reversal (negative, same fund and amount) takes out the
  payment it undoes. Any other income is asked on Conta investimento, never dropped. The quantity at the end of the line is not checked: it is of the record date, and only today's is known.
- A fund that pays and is not registered counts in the total and is told, one line per fund, in "Não bate com o extrato", in Pendências and in the list.

**Cartão** (`/pf/cartao`) shows credit card invoices imported from the bank's CSV
(`Data;Estabelecimento;Portador;Valor;Parcela`). `lib/card.ts` (pure) parses it in the
browser; an unreadable line refuses the whole file. The month comes from the file name
and can be changed. `POST /api/card/import` replaces that month's transactions in one
transaction. The previous invoice's payment ("Pagamento...", negative) is skipped; any
other negative is a refund and reduces the totals. "Ainda a vencer" and "Parcelas já
contratadas" project the remaining installments of the selected invoice only; "Parcelas em aberto",
beside the chart, lists the purchases behind it with what is left and the last month.
It opens on the latest invoice. With no month selected it shows the year (by invoice month): totals, one
column per invoice, the categories of the year and "Projeção das próximas faturas" (6
months). The projection always starts from the latest invoice: its installments still to
come plus the average cash purchases of the last 3 invoices, refunds excluded.
Both views (and Geral, which joins account and card) list the "Top 10 gastos" by merchant, net of refunds; a row opens its
purchases of the period in a modal. These lists and the Previsão join the spellings of one company
through `payeeOf()` in `lib/card.ts`: case, accents, punctuation and a trailing legal form (SA, LTDA,
ME...) do not count, and `BRANDS` joins the utilities billed under unrelated names. It never joins
by similarity, and it is display only: the category rules keep `merchantKey()`/`partyKey()`. The icons
(`components/cardIcons.tsx`) are neutral on purpose: blue and orange already mean cash and
installments.
The category is **resolved on display**: the transaction's own `category`, else the
merchant's rule, else `INFERENCE` in `lib/card.ts` (ordered, first match wins), else
"Não identificado" ("Outros" is only ever picked by hand). So a stored `category`
always means a manual "Só esta compra", and
improving the inference reaches old invoices. That correction follows the purchase
(`samePurchase`) to its other installments and survives a reimport.

**Conta** (`/pf/conta`) shows the bank statement (`Data;Hora;Descricao;Valor;Saldo`), with the
same layout as Cartão (shared pieces in `components/spending.tsx`), except that it opens on the
latest year. `lib/account.ts` (pure) parses it and refuses a file whose
balances do not follow from one row to the next. `POST /api/account/import` replaces everything stored between the file's
first and last transactions: the bank exports the last 90 days, so files overlap, and a
transaction that comes back keeps its own category. On the first and last date of the file (for the CNPJ and the
broker a whole day) what is stored and not in it stays, as the file may have been cut partway through that day; on
the dates between, it goes. Equal rows are paired in order, one mark each, and a row of the same date, amount and balance is the
same with its description corrected. The CNPJ's bank gives no balance: there it is a correction only when one row is left on
each side for that date and amount and the descriptions are alike (`sameDescription`: equal but for case, accents and
punctuation, or one with more words at its end); otherwise they are two payments. So an entry the bank took back on that first or last day stays until a file covers the day in
full, with days on both sides. `/api/account/import/preview` tells all this in the dialog before anything is written. A jump in the stored balances shows
"Faltam lançamentos". Categories resolve as on the card, except that rules are per
direction (paying someone and being paid by them are apart); a returned Pix reduces the
side it undoes. Utilities are "Água", "Luz" and "Contas da casa" (gas, condominium), inferred
here only but offered on the card too. "Investimentos" and "Entre contas" only move money, so they stay out of
Entradas and Saídas. The card payment ("PAGAMENTO DE FATURA") is one line, "Cartão", and
"Faturas do cartão" ties it to the imported invoice (same amount first, then nearest
month). An invoice with no payment there can be marked "Paga de outra forma" (`paid_elsewhere`); only
a payment of its exact amount wins over the mark, which changes nothing on Geral. The
broker's statement (XLSX, read by `lib/xlsx.ts` with browser APIs, no library, or a CSV of
the same columns, which `parseBrokerCsv` turns into the cells of a sheet, so both formats give the same rows)
goes through the same endpoint with `account: "broker"` and feeds
**Conta investimento** (`components/BrokerMovements.tsx`): idle balance, what was applied by kind and what
was earned. Its period picker affects only "Movimentação" and opens on the latest year. Each page imports only its own file (shared pieces in `components/statements.tsx`); both show the
transfers paired between the two statements. "Não bate com o extrato" (`lib/assets.ts`, `lib/titles.ts` and `lib/origin.ts`, pure; hidden when all matches)
closes the chain Distribuição de lucros -> Conta -> Conta investimento -> assets: purchases
against Renda Fixa and Tesouro (exact amount, days apart, or one title bought in parts) and FIIs (cost
within 0,1%, since the notes carry fees), and the funds that pay dividends against the registered ones. A redeemed title still explains its purchase, and
the purchase of one that was deleted is told until answered "De nenhum". The page adds the
statement's last balance to "Valor atual". "Distribuição de lucros" pairs `profit_distributions` (net of IRRF) with what
arrived, read only: whoever sent exactly a registered amount on its day is taken as the
company, so any other transfer from them shows as "Sem registro no CNPJ". A registered distribution
that never arrived is taken as paid into another account ("Outra conta"), not as a difference. The balance is always the
statement's, never typed by hand. These checks only speak up when something does not match: no "Confere" labels.

**Previsão** (`/pf/previsao`, `lib/forecast.ts`, pure) projects the next 6 months: the average of
what repeats plus the card installments still to come (from the stored invoice of that month, else
from the latest one before it). The account is averaged by calendar month and the card by invoice
month, each over its latest 12 complete periods (or as many as there are), and the two add up; the
"Cartão" payment, refunds and installments stay out of the averages. What repeats: the rule of the
name, else of the category (`recurring_rules_invest`), else the default: Água, Luz, Contas da casa,
Mercado, Combustível and Assinaturas repeat, Obra/Reforma, Viagem and Compras do not, and in the others a
name does when seen in 3 of the latest 6 periods, the latest among them. A name is `payeeOf()`, all
its spellings together, in the habit and in the key of its rule (`currentKey()` reads the rules saved
under one spelling). Água, Luz and Contas da casa divide by the months with a payment. Switching a
category drops the opposite marks of the names listed in it.

**Falta importar** (`lib/coverage.ts`, pure; `components/StatementAlerts.tsx`) lists the months
missing or imported halfway: the statement on Conta, the invoices on Cartão, both on the CPF Geral, and the company's on the CNPJ
Conta. Each line says what ("Extrato de" or "Fatura de" a month), of which (`alertSource`, "Conta CPF") and leads to the import form of its
page (`?new=1`). In Pendências, and so in the weekly notice, it counts for that page, never for Geral. A past month is complete when something later is stored or when its rows were imported
(`created`: every import recreates them) after it ended. The PF bank only exports 90 days, so the
line says until when it can be downloaded ("Prazo para baixar: 29/03"). An invoice is expected once its closing day has passed
(Config → Cartão, never guessed) and partial when imported up to that day; without both days
only a missing invoice is told. The same periods tell the forecast what is complete: never the
current month, an open invoice or a first month that starts after day 1. `created` is UTC and is
compared as a local day; transaction dates already are the bank's local time.

UI text on the CPF side is deliberately terse: labels of at most 5 words, one badge
per fact. No tooltips, no educational paragraphs. Percentages go through `pct()` in
`lib/pb.ts` so they follow the number format preference ("88,3" by default).

## Domain rules (important)

- **Exported service → PIS/COFINS exempt.** Only IRPJ, CSLL, INSS (pró-labore) and IRRF
  on distributed profits are paid, all via DARF.
- **IRPJ:** tiered presumption. 16% on the first R$120k of yearly revenue, 32% above;
  then IRPJ = base × 15% + 10% surtax on quarterly base over R$60k.
- **CSLL:** always 32% presumption × 9%.
- Revenue base = sum of `imports.amount_brl` per quarter (by `convert_day`).
- Rates live in `settings` (editable). The engine is covered by unit tests in
  `backend/internal/tax`.
- **Quarterly DARF due date:** last business day of the month after the quarter end
  (T1→30/04, T2→31/07, T3→31/10, T4→31/01). Quarters auto-lock on their due date
  (snapshot frozen); "Destravar" reopens for correction and "Travar" closes it again, with the
  revenue of that moment. No manual pre-locking: "Travar" only shows on a reopened one.
  A locked quarter does not follow its invoices: `live_revenue` comes beside `revenue`, and one that
  differs is "Receita mudou" on Impostos and in Pendências, settled by reopening and locking it. One left
  reopened is a line too ("Destravado"). There is one snapshot per quarter (unique index); overwriting with a
  backup that has the same quarter twice keeps the one updated last (`keepOnePeriod`).
  It is `GET /api/tax/compute` that locks, for the year asked and only quarters with revenue and
  no record; `preview=true` returns the same without writing.
- **Which DARFs were paid** (`settleDarfs` in `lib/taxes.ts`, pure): the payments are the tax expenses plus what the
  statement shows as paid to the tax authority without one, never the assessment. What was paid is rarely the
  forecast to the cent: the IRPJ may be paid at the full presumption (the base of the CSLL), with interest or over
  another revenue. So one that names its tax (IRPJ, CSLL, IRRF, "DARF 1841") may be up to 2,5 times more or less
  than the forecast, and one that does not from half to one and a half of it, the closest first. Paid after the next
  DARF it had interest, so it is never less than the forecast. A DARF not due yet is settled only by its
  name or its amount (5%), after the ones past due, or a late payment would pass for an early one.
  - IRPJ and CSLL paid at once count for both; one DARF may be in 2 or 3 parts that add up to it (without a
    name, of R$1.000 or more, the least an instalment may be). Names swapped between the two follow the amounts.
  - A complement ("COMPL" in the name, "IRPJ COMPL" in the notes if they say no more about it, or named along with another tax after the due date) never settles a DARF: it
    adds to what the last one due had paid. INSS, DCTFWEB, TFE and the like never count.
  - Past due without a payment it is "Sem pagamento" on Impostos and in Pendências, once the statement goes past
    the due date (without a statement, the day after). One left behind is waited for 15 days, as "Falta importar"
    tells it too. A quarter reopened is compared with its old figures; one never locked with 1% of its revenue.
  - Silent on purpose: due over a year ago, under R$10, entered as "a pagar" (Despesas tells it), and a payment
    without a name of about its amount, which may be of another tax.
  - "Próximos pagamentos" on Geral shows those due in the month of the cards, with what was paid once it was, if known (`monthBills` in `lib/bills.ts`).
- **IRRF alta renda (Lei 15.270/2025, from 2026 on):** profit distribution above
  R$50k/month to the same PF is taxed 10% on the **full month's amount** (DARF cód.
  1841), recolhido até o dia 20 do mês seguinte, ou o dia útil anterior.
  Refundable in the annual IRPF if total yearly income stays below R$600k. Profits
  accrued through 2025 are exempt. Only applies to years >= 2026.
  `profit_distributions.irrf` is **derived, never typed**: the threshold and the 10%
  apply to the **month as a whole**, so the form computes 10% of the month's total and
  stores each record's share of it (`irrfShares`: to the cent, the last one taking what is left, so they add up to
  the DARF). Because the withholding belongs to the month and
  not to the record, saving or deleting one record **rewrites the share of every other
  record in that month** (`irrfAfter` in `lib/distributions.ts`), and moving a
  record between months rebalances both. All goes in one PocketBase batch, a single transaction (the
  Batch API is turned on by a migration), so a failure changes nothing. It is still the stored value that every
  "IRRF retido" total in the UI reads; where an old stored value diverges from the
  rule, the row shows the expected one beside it instead of silently recomputing.
  Trade-off taken on purpose: a real DARF that differs from the rule (rounding, a
  correction, pre-2026 profits that stay exempt) can no longer be recorded by hand. The old `cota_irrf` field (remaining
  tax-free quota, never read) was dropped by
  `migrations/1751900000_profit_distribution_irrf.go`, which backfills `irrf`; the
  remaining quota is now derived for display only. Reimporting a **pre-migration**
  backup leaves `irrf` at 0 (the old key no longer matches, by design, so a quota is
  never read back as a withholding) - re-enter the values or export a fresh backup.
- **Imports / cotação efetiva:** enter USD sent and BRL received; effective rate =
  BRL ÷ USD (embeds platform fees like Deel's). "Estimar pelo câmbio" pre-fills BRL
  from the market rate (AwesomeAPI).
- **FX quotes are third-party, so `/api/fx/usd-brl` tolerates failure.** AwesomeAPI has
  no quote on weekends/holidays, so a dated lookup asks for a window ending on that date
  and gets the previous business day back (the response `date` is the day the quote
  really belongs to, not the one requested). Transient failures (network, 5xx, 429) are
  retried. The undated "latest" lookup falls back to the last quote the process saw,
  flagged `"stale": true`, so the CNPJ Geral card never blanks out; a **dated** lookup has
  no safe fallback (it feeds a stored `amount_brl`) and still returns 502.
  The CNPJ Geral shows the R$50k mark of the distributions only from 2026 on.
- **Notas fiscais R$50k:** it is the accounting fee tier threshold, not a legal cap.
  Contador's table: ≤R$50k → R$295/mês; R$50k–100k → R$444; R$100k–1M → R$622; >R$1M → R$918.
- **Recurring services** (`recurring_services`) have a due day; on the CNPJ Geral a
  service shows red "atrasado" if past its day with no matching expense that month. A day the month does not
  have is its last one (`dayInMonth`), as in the backend. It is
  only expected from its first expense (or from when it was added) on (`serviceStarted`).
  Matching is by payee: an expense whose `payee` equals the service name marks it paid
  (`expenseMatchesService`); the `category` is still accepted for the same match because
  that is how they matched before expenses had a payee. A service may carry its own
  `category`, which is the one given to the expense it posts; empty falls back to the
  service name. Services carry `payment_type` (auto|manual); a
  **manual** one is registered by clicking "Registrar" (Despesas) or "+ Despesa". An
  **auto** one posts its expense automatically on the due date: `autoRegisterAutoServices`
  in `api/autoregister.go` runs on startup and daily (cron 06:00, local time), creating a paid expense
  (payee = service name, category = service category, amount = default_amount) for the
  current month once `exp_day` is reached, skipping any already recorded. One without `default_amount` is skipped and named in
  `skipped`. Only the current month is handled. The same
  routine also marks any **scheduled expense** with `payment_type=auto` (a "despesa a pagar"
  the user set to automatic) as paid once its date is reached (`autoPayScheduledAutoExpenses`).
  The same pass also sends **maturity notices** for CPF fixed income
  (`notifyUpcomingMaturities` in `api/notify.go`): when `settings_invest.notification_webhook_url`
  is set, every position still held (`pending.Held`, the app's own rule) with `amount > 0` and a `maturity` gets a JSON POST
  (`event: "investment.maturity"`, a ready `text`, `days_until_maturity`, `investment`)
  at 7, 3 and 1 days before and on the day. Each notice is logged in `notifications_invest`
  under `maturity:<id>:<date>:<threshold>`, so it goes out once; a missed day falls into the
  next window, editing the maturity re-arms them, and a failed POST is not logged, so the
  next run retries it. Config → Notificações has a "Testar" button that POSTs
  `{event: "test", text}`, a weekly notice with invented numbers, to the URL as typed (saved or not) via
  `POST /api/invest/notifications/test {url, app_url}`; it is not logged.
  Then the **notice of the company bills about to fall due** (`api/bills.go`, `bills_notice`): from 06:00 on, one
  `{event: "bills.due", text, total, url, moments: [{days, count}]}` for those due today and in 3 days, **only counts**, with a
  link to Geral. `billsToAnnounce` (`lib/bills.ts`, run by `internal/pending`) picks them from `monthBills`, the list of
  "Próximos pagamentos", so both agree, without what is paid automatically; the DARFs get the same preview of the
  assessment as Geral, which locks nothing. Each bill is logged under `bill:<key>:<due date>:<days>` once delivered: another run tells only what is
  new, and a changed due date tells it again. After a failed POST or check a timer tries again
  every hour (`billsRetry`) until it goes out, the notice is turned off or the day ends; without a failure there is no timer. What was delivered but
  could not be recorded is not sent again. Nothing is told about a day that is over. It takes seconds, so it runs in the background as the weekly one.
  Last comes the **weekly notice of what is pending** (`api/pending.go`): on Mondays from 06:00 on, or at the next run of
  that week when the server was off, `{event: "pending.weekly", text, total, url, pages: [{side, page, count}]}`. It is
  **only counts, never a name, date or amount**. Nothing pending sends nothing. `pending:<ISO week>` in
  `notifications_invest` marks the week as dealt with, sent or not, and replaces the one before; a failed POST leaves it
  open. The week of the install, or one that finds the notice off or without a webhook, is let go: it starts on the next
  Monday. The check takes seconds, so it runs in the background, capped at 60s and one at a time; when it fails,
  `{event: "pending.failed", text}` goes out instead, once, and the reason is logged. `internal/pending` has no rule of
  its own: see **Tests**.
  All of it can be triggered manually via `POST /api/maintenance/auto-register` (Config → Rotinas →
  "Rodar agora"), which always runs every step (`runRoutine`) and returns `{created, skipped, paid, notified, checking, bills, failed}`
  (`checking`: the weekly check began; `bills`: the one of the bills did; `failed`: the steps with an error, as `maturity` when the webhook is down).
- **Despesa: recebedor x categoria.** `expenses.payee` ("Recebedor") is who was paid
  ("Unimed"); `category` is what groups it ("Health insurance") and is what the CNPJ Geral
  breakdown and the recurring-service matching aggregate on. Both are free text and the
  form suggests what is already in the data, taxes only as "Imposto" whatever the older records
  say (`expenseCategories`). `payee` is optional: records saved before it
  existed show the category as their label (`expenseLabel` in `lib/types.ts`).
- **Despesa em USD:** `expenses.currency` is `BRL` (empty on old records) or `USD`, and
  `amount` is in that currency. A USD expense is paid straight from USD received and not
  yet converted: it never enters a BRL total (notas, faturamento, the R$50k meter, tax
  base, the Despesas KPI/meter/charts or the Despesas page BRL total), and once paid it
  only reduces the CNPJ Geral "A trazer" (received USD - imported USD - paid USD expenses, of every
  year up to the end of the selected one: `usdToBring`). BRL totals filter with `expenseCountsInBrl` (`lib/types.ts`); the
  Despesas page shows USD rows with `usd()` and totals them on their own footer lines.
  Expenses the backend auto-posts for recurring services (`autoRegisterAutoServices`)
  have an empty currency, i.e. BRL; "Registrar" in Despesas only defaults Moeda to BRL
  and the user can change it. Recurring-service matching (`expenseMatchesService`,
  autoregister) ignores currency, so a USD expense with the service's payee marks it paid.
- **Future expenses:** an expense created as "a pagar" gets `scheduled=true` and its
  `date` is the due date; it shows in the CNPJ Geral "Próximos pagamentos" card and is
  excluded from expense totals until `paid=true`. `scheduled` stays true after payment
  so the card keeps showing it as "pago". Regular expenses (`scheduled=false`) are
  always treated as paid.
- **One-off taxes** (TFE, IPTU, DARF avulso, ...) are plain expenses, not a separate
  collection: create them in Despesas, under "Imposto", as "a pagar" when still due. The old
  `other_taxes` collection was dropped (its records were converted to expenses by
  `migrations/1751890000_drop_other_taxes.go`). Besides the quarterly IRPJ/CSLL
  assessment, the Impostos page carries an **"IRRF sobre lucros"** table, one row per
  month (that is how the withholding is charged and paid). It only **reads** the
  `irrf` stored on the distributions, never recomputes it: one number, one owner.
  Its **vencimento is the last business day up to the 20th of the month after the
  distribution** (`irrfDueDate` in `lib/types.ts`; Lei 11.196/2005, art. 70, I): a 20th
  without banks moves it earlier. It steps over weekends and the holidays it can meet, Nov 20th
  and those that follow Easter, which are computed: there is no table to keep. The quarterly
  DARF has another rule (`dueDate` in `api/tax_periods.go`) and steps over weekends only,
  since no national holiday falls on the last weekday of January, April, July or October.
  The "Próximo pagamento" card weighs both DARFs, so an IRRF falling before the next
  quarter is what it shows. The choice is `nextPayment` in `lib/taxes.ts`. In the current year it
  also weighs what the previous one left to pay in January (December's IRRF and Q4), naming that
  year; the page asks for the previous year only in January, always with `preview=true`.
  What was already paid is left out.
  A past year shows only its own, and with nothing upcoming there is no card. Each payment stays
  through its due date, a quarter included, though it locks that day.

## Conventions

- **Code in English** (identifiers, comments, technical strings). UI text and docs in PT.
- Regime terms stay as-is (Lucro Presumido, IRPJ, CSLL, DARF, pró-labore).
- Tax parameters and limits are configurable/constants, never guessed from memory; the
  real DARFs are the source of truth.
- After changing collections, add a Go migration under `backend/migrations/` (applied on
  startup) and update the diagrams in `docs/database.md`. To change a field type, remove +
  re-add (data in that column is dropped; reimport `backup.json`).
- Dates are stored as PocketBase datetimes; the UI works with calendar dates and uses
  **local** time for "current month" logic (not UTC).
- **Geral of the CNPJ side** (`/pj/geral`, `Dashboard.tsx`) is its single landing page (the old "Visão geral" was merged into
  it): a KPI strip for the year (the only full-width block) and, below it, one cell per subject
  pairing the month's card with the chart that tells the same story (what is due above
  the quarterly DARF, the R$50k invoice meter above monthly revenue, ...), most urgent
  first. Every card shares one height and every chart another, and the chart is pinned
  to the bottom of its cell, so the rows line up and no list has to scroll. No section
  headers or collapse: the subtitle names the year and the cards' month, and every month card
  repeats it.
  The cards live in `components/OverviewSections.tsx`, one component each so the page
  can interleave them. Creating records is not a button row on the page: each sidebar
  entry that owns a collection carries a faint "+" while it is the page on screen, not rendered on the others, which opens
  the page with `?new=1`. With a mouse, beside a count or a long name, it only shows while the pointer is on the row or it has the keyboard focus.
  Where that opens an import (both Conta, Cartão, Conta investimento) it is the `fileUp` icon instead, as in the page's own
  `ImportButton` (`components/importing.tsx`): `imports` instead of `creates` in `NAV`.
  It is kept dense on purpose: a number that needs a paragraph of context (the R$600k
  IRRF quota, the quarterly assessment) is a hint here and gets the full explanation on
  its own page.
- **Comparativo (`/pj/comparativo`)** puts every year side by side, any other with records included (`comparedYears`): the yearly totals, the cumulative
  revenue, where the revenue went, the average rate, what each client paid and the expenses by
  category. All of it comes from `lib/yearFigures.ts`, like the CNPJ Geral's strip, so they always
  agree. "2026*" marks the year in progress, and what is measured against the year before stops at the
  same day in both. Taxes are the expenses paid under `TAX_CATEGORIES` (`lib/types.ts`), not the
  assessment: **never call `/api/tax/compute` there**, since it writes the locked snapshot of a past
  quarter that has none. Expenses above the revenue take the column past 100%, with a negative "Sobra"
  in the tooltip and the table. Distributed profit stays only in the first table, as it may exceed the net.
  It has no period in the header; the year list (`Segmented`) in "Despesas por categoria" filters only that card.
- **Conta (`/pj/conta`)** is the company's bank statement (CSV
  `Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia`), for the selected year or month.
  "Saldo do dia" is really what moved in the day: every day has to add up to it or the file is
  refused, and no account balance is known. "[Não contabilizado]" rows are skipped. It is
  stored through `/api/account/import` with `account: "company"`. `lib/companyAccount.ts`
  (pure) relates each transaction **on display** to imports, expenses or
  distributions: by hand (`link`) first, then the exact amount within 10 days (or in the month,
  for expenses and for records dated on the 1st; a tax may be a cent off), then an expense of the
  same name within 5%, then the exact sum of several payments in the month (a monthly distribution) or
  of two (an expense). An amount that came back within 10 days is "Estornado".
  **For taxes paid the statement is the base**: each needs an expense, the IRRF on distributions
  included. The `tax_periods` snapshot is a forecast and never a match (older links to one count as
  none); it only tells, along with the statement's text, what to fill in the new expense
  (`taxExpense`: "Imposto", "DARF IRPJ" or "DARF CSLL"). Instead of a
  record a payment can be marked "Não relacionar" or "Gasto pessoal", itself or
  everything with that name (`account_rules`, which never overrides a relation found; a
  transaction's own mark is an exception to its name's).
  Personal expenses add to the registered distributions in "Distribuição de lucros em ANO".
  Before 2026 (`IRRF_START_YEAR`: later they would move the IRRF) the same card offers to register
  them, one distribution per month: a `profit_distributions` record dated on the 1st whose notes are
  `PERSONAL_NOTES`. Nothing is written on the transactions: `matchCompany` ties to it, on display,
  the personal expenses of the month that no other record explains, and it is never matched by
  amount. `personalMonths` lists the months whose sum differs from what is registered ("Adicionar",
  or "Atualizar" when marks changed later), and the card's total is the same before and after.
  Deleting the record on Distribuição de Lucros undoes it; that page never shows the note, and
  editing the record there keeps it unless the new date is in 2026 or later. The CPF side ignores these records, as
  that money never arrived there. Several transactions may share a record. "Não bate" and "Fora do extrato" list the year's differences in
  both views. In "Não bate"
  several payments without a record can be selected and marked at once. In "Fora do extrato" so can the
  expenses, as "Paga por outra conta" (`expenses.paid_elsewhere`): a marked one leaves the list and is no
  longer matched on its own, so it never hides a payment without a record, but a link by hand still ties
  it. It counts in every total all the same; Despesas tags its row "Outra conta" and the checkbox in its
  form there undoes it. Overwriting with a backup from before the field clears the marks. "Relacionar"
  asks whether to correct an invoice or expense to what the statement shows
  (`correctionFor`); nothing else there changes a record's figures.
  What has no record can get one (`NewCompanyRecord`), from its row in "Não bate" or from
  "Relacionar", marked or not: an expense, or an invoice for money coming in, with the statement's
  date and amount, and the transaction is linked to it. Any other distribution is only created
  on its own page, since it moves the month's IRRF. What was transferred beyond a distribution
  can be registered as "Pró-labore", an expense that settles exactly that difference.
  "Movimentação" has its own filters (`filterMovements`): side and relation. They change
  nothing else on the page and survive a change of period.
- **`lib/importFile.ts`** is what every import shares: `decodeText` (UTF-8, else Windows-1252, or UTF-16 with a BOM: never
  `file.text()`; `decodeBackup` for the JSON), `readCsv` for quoted cells, the checks of what the database would refuse (`calendarDay`, `checkLength`), told with the line of the file, and
  `failureReason`. The backend answers 400 and 422 in Portuguese (`saveReason`), and only those messages are shown.
- **An import dialog says what file it expects** (`ImportExample`): what to know about it and "Baixar exemplo", a CSV of invented
  rows. It is closed on every opening, and opens by itself when a file is refused. The examples are
  static files (`frontend/public/exemplos`), as a home screen app on iOS may not save a file made in the browser. Their descriptions say "Exemplo",
  a statement has only two dates (so importing it by mistake removes nothing stored) and a test feeds each to its parser.
  A file with only rows of the page's example is refused (`refuseExample`, `lib/examples.ts`), as imported rows cannot be deleted in the app.
- **Config → Dados** holds everything about the data itself: backup JSON, the automatic copies, CSV per
  collection (`GET /api/export/collections`) and the link to the PocketBase Admin (`/_/`).
- **Charts** are hand-rolled SVG in `components/charts.tsx` (columns grouped/stacked,
  horizontal bars, one or more lines), no chart library. Each one ships a hover/focus tooltip and a
  "Tabela" view, so no value is reachable only by hovering. Series colors come from the
  `--viz-*` custom properties in `index.css`; the current USD/BRL quote rides the
  effective-rate line as a reference rule instead of a card of its own. Hues are stepped per theme (not flipped)
  and were validated for colorblind separation and contrast against the card surfaces,
  so add a series by taking the next slot, never by inventing a hue. A chart is drawn in the pixels it has (`useBox`
  measures its box): the text is 11px on the axes and 12px on the marks at any width, and never scales. Values on an
  axis go through `brlTick`/`usdTick` ("R$ 20k", or "R$ 1.450" when the step asks for it: two ticks never read the same) and months through `monthTicks` ("Jan", or "Jan/26" across two
  years), in `lib/labels.ts`. The legend has the order of the stack, from the bottom.
- **Small screens:** below Tailwind's `lg` the sidebar is a drawer (a native `<dialog>` in `Layout`)
  opened from a top bar; from `lg` up nothing of this applies, so write phone styles as `max-lg:` or
  `max-sm:`. The page never scrolls sideways. Tables of records use `TableCard` (`components/ui.tsx`):
  the same markup becomes stacked items, with `data-cell="main|value|actions"` and `data-label` on
  the cells (`.stack` in `index.css`). Controls are 40px tall and inputs 16px (iOS zooms into smaller
  ones); nothing may depend on hover. Truncate with `lg:truncate` when the full text shows nowhere
  else.
- **Number format** is one app-wide preference (Config → Preferências → "Formato
  numérico"): "1.099,55" (default) or "1,099.55". It lives in `lib/numberFormat.ts`
  (localStorage `number_format`) and only changes separators; symbols stay per currency
  (R$, $). Every displayed number goes through `num()`, `brl()`, `usd()`, `pct()` or
  `quote()` (4-decimal FX rates) from `lib/pb.ts`, never `toFixed`/`toLocaleString`
  directly. Changing it remounts the page (`<Outlet key>` in `Layout`). Display and input
  only: what is sent to PocketBase, backups, CSV and webhooks stay plain numbers.
- **Money inputs** use `MoneyInput` (`components/ui.tsx`, helpers in `lib/money.ts`): a
  cents-first mask where typed digits fill from the right ("1099" -> "10,99", or "10.99"
  in the "1,099.55" format), an empty field stays empty, and the form state keeps the
  canonical `String(n)`, never the formatted text. Typing "0" into an empty field is a
  real zero ("0,00"); deleting the last significant digit empties it. Focus selects the
  whole value, so typing replaces it. A paste is read as a decimal number and replaces
  the value (`parsePastedMoney`: "250" -> 250, "1,234.5" -> 1234.5; a lone separator
  followed by exactly 3 digits is a thousands one, "1.099" -> 1099). Backspace/Delete
  next to a separator removes the neighbouring digit. The placeholder defaults to the
  formatted zero. Config → Taxas uses it for its rates too; the other rates, quantities and
  days stay native `type="number"` inputs.
- **What a page flags as needing attention is decided in `src/lib/`**, never in the component, so any
  list of what is pending agrees with the pages: `pendingMatches`/`absentRecords`
  (`companyAccount.ts`), `assetDifferences` (`assets.ts`), `askedLines` (`origin.ts`), `oldPrices` (`fiis.ts`), `missingCredits` (`titles.ts`), `duePayments` and `irrfDivergences`
  (`types.ts`), `billUnpaid` and `accountUnidentified` (`account.ts`), `purchaseUnidentified`
  (`card.ts`). They take the whole data, and `today` when it matters.
- **Pendências** (`/pj/pendencias`, `/pf/pendencias`: the same list, the side of the route first) gathers what
  the pages flag, of both sides and any period. `lib/pending.ts` (pure) turns it into lines, in the words of
  the pages; a new check on a page gets its line there. A count is of lines: entries that one name settles are a
  single line. Left out on purpose: the month or invoice still open, months the bank no longer
  exports, what is not due yet, forecasts and limits. An unpaid recurring service stays, a line per month,
  from the day it was added on (`overduePayments`; Despesas shows the whole month it was added in); any expense
  of its name in the month takes its place, so the list says nothing when Despesas shows both. Its line
  opens the form dated in that month, as "Registrar" does there (`paymentDate`).
  The same list, counted by page, is the weekly notice of the webhook; both read what `LISTS` (`lib/pendingLists.ts`) says.
  `PendingProvider` (`lib/usePending.tsx`), mounted once in `Layout`, feeds the sidebar, the chip in the top bar of a
  phone and the page. Nothing shows at zero or while loading, and a list that fails shows "!" and
  "Não foi possível conferir", never a number; the counts by page stay for the side that did load. A reload that
  fails keeps the list it had. Its
  queries use the sorts of the pages, to share their cache, and never include `/api/tax/compute`. Only the page itself asks
  for its preview, which locks nothing, to show "valor previsto" beside a tax without an amount (`forecastOf`).
  What a form settles (`opens`, set with the line) opens that form over the list, which stays where it was and loses the line once
  it is saved. `components/PendingForm.tsx` maps each to the component its own page uses: `ExpenseForm`, `ProfitForm`,
  `InvestmentForm`, `CompanyLink`, `AccountCategory`/`PurchaseCategory`, `AssetOrigin`, `FundPrices`. `CompanyLink` reads the statement against
  the records through `useCompanyRelations`, as Conta does. A form saves every field it started with, so it only opens on what was asked for after the click,
  however new the lists look: `useFreshItems` (`lib/usePending.tsx`) loads the `FORM_LISTS` of the form (`lib/pendingForms.ts`) and finds the line in them again. One settled
  meanwhile just leaves the list, and a failure is told under the line, with nothing opened. The forms then use `RECENT` (`lib/useCollection.ts`), not to ask twice. Any other line has an arrow and leads to its page.
  "Selecionar", in the groups of Conta and Cartão, gives many names a category at once (`lib/pendingBatch.ts`, `components/CategoryBatch.tsx`): one
  group at a time, only lines with `opens.name`, the key of the rule. It saves what the form of one saves by default, a rule per name, so an entry with a
  category of its own keeps it. Entradas and Saídas have a picker each, with their own categories, and a side left on "Não mudar" stays pending and selected.
  The button says how many and what ("Salvar 105 em Compras"). All or nothing, through `/api/account/rules` or `/api/card/rules`, as `/api/batch` takes at most 50
  records: names settled meanwhile are left out by `useFreshItems` and, at the last moment, by the endpoint, which never changes a rule there is.
  A group left with nothing stays, empty, to tell what was saved, and a save without an answer is told as made once the list shows it was.
  `to` is the address of every line: its page with `?p=` (period) and `?t=` (record or `data-item` of a row), read once by
  `useArrival` (`lib/useArrival.ts`): the page sets the period and opens the record's form, else its row is
  scrolled to and focused; an id that is gone leaves just the period.
- Every delete asks first, naming the item (what it is and its date or amount, never "este registro"): `confirmDelete` in `lib/confirm.ts`.
- **One standard for every page.** A new page takes these pieces; a rule that does not fit changes here first, not on one page.
  - *Header:* `PageHeader` (`PeriodHeader` with a period). What adds is its child, one button: `AddButton` ("+ Adicionar") or
    `ImportButton` for a file. It stands beside the title from `lg` up and, below it, only in the top bar, where `PageHeader` sends it
    (`components/topBar.tsx`): icon and word, or the icon alone on a phone under 384px with something pending. Beside it "Pendências" is its icon and count. What only
    changes the view (`SortSelect`), or changes every record at once ("Atualizar cotações"), is `tools`. The tab says "Conta · CPF · Earnport" (`Shell` in `Layout.tsx`, from `PAGE_NAME`).
  - *Titles by role:* page `text-2xl`, group of cards `text-lg`, card `CardTitle` (`as="h3"` inside a group that has an h2), a record on its own card `text-base`. Figures
    on top of a page are `StatCards`, with an icon each: four in a row, five as two and a last row of three (`inColumns`). Config sections
    have one width (`max-w-xl`), except the lists.
  - *Colour* (`lib/tone.ts`): red is late, an error or a loss; amber is to check, still to pay or over a limit (both R$ 50k
    marks and the R$ 600k); green is paid or a gain. A result is green above zero, red below, neutral at zero (`resultTone`).
    A state is a `Badge` with those tones. `late` on a line of Pendências makes it red.
  - *Limits* are told by `limitNote`: "faltam R$ 8.000,00 para R$ 50k", "R$ 8.000,00 acima de R$ 50k".
  - *Empty:* the message and the button that solves it (`EmptyCard`, `EmptyRow` in a table). Never a card with only a title.
  - *Order:* newest first wherever there are dates (`sort: "-date"`, or `newestFirst` on display; the rules in `lib/` keep
    their own order). Not where the page's logic asks for another: Pendências (oldest first), what is still to pay or to
    redeem (nearest first; in Despesas above the rest), quarters and charts (along the year), candidates to relate (closest
    first), and the carteira, which has its own "Ordenar".
  - *Forms:* `Field optional` adds "(opcional)", and nothing else says so; a placeholder is only an example ("Ex.: ..."). The button says "Salvar" for a
    record, "Registrar" for a payment, "Importar" for a file (a backup has two ways, so two buttons). The required date of a new record starts at today, except a
    maturity, and empty when the period on screen does not hold today (`newDate`), as the record would be saved out of sight; an optional one starts empty, except "Data da cotação" of a new fund, today. Free text of a record is "Observação".
  - *An expense* goes by its payee, else its note, else its category (`expenseLabel`); what compares it with others uses `expenseName`,
    which leaves the note out. A paid service shows what was paid (`settled` in `duePayments`), never its usual amount.
  - *Words:* a Nota Fiscal is "nota", and "importar" is only for files. Money in labels is "(R$)" and "(USD)". "R$ 50k", with a space. Months are
    capitalised alone and lower case inside a sentence (`monthInText`). "..." with three dots, except what is cut short. Plurals through `counted`, never "(s)".
    "Email". Percentages through `pct()`, one decimal.
- **Saving and deleting go through `useSubmit`** (`lib/useSubmit.ts`): one at a time, whatever the clicks, and a failure
  is said in words ("Não foi possível salvar a remessa."), under the form (`FormActions`) or above the list
  (`ErrorText`). A form creates its record with an id picked when it opened (`recordId`, and `reset` on opening), so saving
  again after an answer that was lost updates that record (`createOnce`) instead of adding another. No request waits
  forever (`answerTimeout`, set in `pb.ts` for the SDK, which every call goes through, and for `fetchFile`: 30 s, 5 min for imports, copies, exports and the routine; those
  may still be done on the server, so `unsureReason` says to check before repeating), nor does a form wait for the lists to load again
  beyond 2 s (`reload`). What the backend refuses is limited in the input: length, a required amount above zero, dates 2000-2099.
- **A page says when it has no data yet**: `loadOf(...lists)` (`lib/load.ts`) and, unless `ready`, `LoadCard`
  ("Carregando..." or "Não foi possível carregar ..." with "Tentar de novo") in place of tables and totals. An empty list
  or R$ 0,00 is only for what did load. A reload that fails keeps what was on the screen.
- **`Modal` is a native `<dialog>`** (`lib/useDialog.ts`): the browser keeps the focus inside and gives it back. With
  something typed, Escape, a tap outside, the ✕ and the back button ask before discarding; Cancelar does not. Pass
  `busy` while saving, when nothing closes it.
- No em dashes in written output.
