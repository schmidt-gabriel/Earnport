# Database

The schema after every migration in `backend/migrations`: 23 collections of the app, in PocketBase
(SQLite). PocketBase adds its own system collections (`_superusers` for the login, `_mfas`, `_otps`,
`_externalAuths`, `_authOrigins`), which are not drawn here. Its `_params` table also holds the row
`earnport_master`, the hash of the master login last applied from the environment.

The two sides of the app share the database. Collections of the CPF side end in `_invest`.

**How to read the diagrams**

- **Solid line:** a relation field, marked `FK`. PocketBase enforces it on every save and delete; the
  SQLite tables themselves have no `FOREIGN KEY`.
- **Dashed line:** a link only the code makes, by name, value, date or a key kept as text. The database
  knows nothing about it, so nothing is blocked or deleted along with it.
- `PK` is the primary key and `UK` a field with a unique index. A `select` lists its values.

## CNPJ

Two diagrams, joined by the invoices and the taxes. A box without fields is described in the other one.

### Revenue and taxes

```mermaid
erDiagram
    platforms |o--o{ clients : "default_platform"
    clients ||--o{ remittances : "client"
    platforms ||--o{ remittances : "platform"
    platforms ||--o{ imports : "platform"

    imports }o..o| tax_periods : "revenue of the quarter"
    settings ||..o{ tax_periods : "tax rates"

    platforms {
        text id PK
        text name
        bool active
        autodate created
        autodate updated
    }
    clients {
        text id PK
        text name
        number monthly_amount
        select billing_type "monthly, hourly"
        select pay_frequency "monthly, weekly"
        bool active
        autodate created
        autodate updated
        relation default_platform FK
    }
    remittances {
        text id PK
        relation client FK
        number amount_usd
        date pay_day
        text notes
        autodate created
        autodate updated
        relation platform FK
    }
    imports {
        text id PK
        number amount_usd
        date convert_day
        number rate
        number amount_brl
        text notes
        autodate created
        autodate updated
        relation platform FK
    }
    settings {
        text id PK
        text company_name
        number irpj_presumption_reduced
        number irpj_presumption_standard
        number irpj_reduced_annual_limit
        number irpj_rate
        number irpj_adicional_rate
        number irpj_adicional_threshold
        number csll_presumption
        number csll_rate
        number inss_monthly
        number dollar_rate
        date dollar_rate_at
        autodate updated
    }
    tax_periods {
        text id PK
        number year
        number quarter
        number revenue
        number base_irpj
        number irpj
        number irpj_adicional
        number base_csll
        number csll
        number total
        bool locked
        autodate created
        autodate updated
    }
```

| Collection | What it holds | Unique | On delete |
|---|---|---|---|
| `platforms` | Platforms that receive the USD | | Blocked while a remittance or import uses it; clears the `default_platform` of clients |
| `clients` | Clients and what each one pays | | Blocked while a remittance uses it |
| `remittances` | USD received from a client | | |
| `imports` | USD converted to BRL (Notas Fiscais), the revenue the taxes are computed on | | |
| `tax_periods` | Snapshot of a quarter's IRPJ and CSLL, frozen while `locked` | `year` + `quarter` | |
| `settings` | Tax rates and company data, in a single record | None: the code reads the first record | |

Links made only in code:

- **Imports to taxes:** `revenueByQuarter` (`backend/internal/api/tax.go`) sums `imports.amount_brl` by
  the quarter of `convert_day`. With the rates in `settings` it gives the taxes, which `enrichYear`
  (`tax_periods.go`) saves once the quarter is due. A locked quarter no longer follows its
  imports: Impostos and Pendências tell when they add up to something else, or when it was left reopened.

### Expenses, profits and bank statement

```mermaid
erDiagram
    recurring_services |o..o{ expenses : "same name"
    imports |o..o{ account_transactions : "link or amount"
    expenses |o..o{ account_transactions : "link or amount"
    profit_distributions |o..o{ account_transactions : "link or amount"
    account_rules |o..o{ account_transactions : "same name"

    recurring_services {
        text id PK
        text name
        number exp_day
        number default_amount
        autodate created
        autodate updated
        select payment_type "auto, manual"
        text category
    }
    expenses {
        text id PK
        date date
        number amount
        text notes
        autodate created
        autodate updated
        bool scheduled
        bool paid
        select payment_type "auto, manual"
        text category
        text payee
        select currency "BRL, USD"
        bool paid_elsewhere
    }
    profit_distributions {
        text id PK
        date month
        number amount
        text notes
        autodate created
        autodate updated
        number irrf
        bool other_account
    }
    account_rules {
        text id PK
        text party UK
        select mark "none, personal"
        autodate created
        autodate updated
    }
    account_transactions {
        text id PK
        date date
        number position
        text description
        number amount
        text link
        autodate created
        autodate updated
    }
```

| Collection | What it holds | Unique | On delete |
|---|---|---|---|
| `expenses` | Expenses, paid or still to pay. `paid_elsewhere` is set by hand when the money did not leave the company's account | | |
| `recurring_services` | Services expected every month | | |
| `profit_distributions` | Profit distributed. `irrf` is the record's share of the tax on its whole month. `other_account` is no longer used | | |
| `account_transactions` | The company's bank statement. `position` is the order in the imported file | | |
| `account_rules` | Mark given to everything with a name | `party` | |

Links made only in code:

- **Statement to records:** `account_transactions.link` is empty, `none`, `personal` or a key such as
  `expenses:<id>`. It is text, not a relation: once the record is deleted the key finds nothing and the
  transaction is matched automatically again. So are the older keys to a tax assessment
  (`tax_periods:<id>:irpj` or `:csll`): a paid tax needs an expense. With no
  `link`, `matchCompany` (`frontend/src/lib/companyAccount.ts`) looks for the exact amount within 10 days
  (in the same month for an expense or a record dated on the 1st; a cent off for a tax), then an expense
  with a similar name within 5%, then several payments of the month that add up to a distribution dated on the 1st, or two to
  an expense. This is worked out on display and never stored. USD expenses are left out, and one with
  `paid_elsewhere` is only tied by a `link` and never listed as missing from the statement.
- **Personal expenses to their distribution:** a `profit_distributions` record dated before 2026 whose
  `notes` is "Gastos pessoais" (`isPersonalDistribution` in `frontend/src/lib/types.ts`) stands for the
  personal expenses the company paid in that month. It is never matched by amount: `matchCompany` gives it
  the payments of its month marked `personal`, by hand or by name, that no other record or refund explains.
  Clearing or changing the note breaks the link.
- **Name to mark:** `account_rules.party` is `in:NAME` or `out:NAME`, compared with the statement by
  `companyKey` in the same file. It only applies to what no record explains.
- **Service to expense:** an expense whose `payee` or `category` is the service's `name` pays it
  (`expenseMatchesService` in `frontend/src/lib/types.ts`). `autoRegisterAutoServices`
  (`backend/internal/api/autoregister.go`) creates that expense for the automatic ones.

## CPF

Two diagrams, joined by the statements. A box without fields is described in the other one.

### Account and card

```mermaid
erDiagram
    card_invoices_invest ||--o{ card_transactions_invest : "invoice"

    card_rules_invest |o..o{ card_transactions_invest : "same merchant"
    recurring_rules_invest |o..o{ card_transactions_invest : "same name or category"
    recurring_rules_invest |o..o{ account_transactions_invest : "same name or category"
    account_transactions_invest }o..o| card_invoices_invest : "bill payment"
    account_rules_invest |o..o{ account_transactions_invest : "same name"
    profit_distributions |o..o| account_transactions_invest : "amount and date"

    card_rules_invest {
        text id PK
        text merchant UK
        text category
        autodate created
        autodate updated
    }
    card_invoices_invest {
        text id PK
        text month UK
        autodate created
        autodate updated
        bool paid_elsewhere
    }
    card_transactions_invest {
        text id PK
        relation invoice FK
        date date
        text merchant
        text holder
        number amount
        number installment
        number installments
        text category
        autodate created
        autodate updated
    }
    recurring_rules_invest {
        text id PK
        text key UK
        select mark "repeat, once"
        autodate created
        autodate updated
    }
    account_rules_invest {
        text id PK
        text party UK
        text category
        autodate created
        autodate updated
    }
    account_transactions_invest {
        text id PK
        date date
        number position
        text description
        number amount
        number balance
        text category
        autodate created
        autodate updated
    }
```

`profit_distributions` is on the CNPJ side.

| Collection | What it holds | Unique | On delete |
|---|---|---|---|
| `card_invoices_invest` | One card invoice per month (`YYYY-MM`) | `month` | Deletes its transactions (cascade) |
| `card_transactions_invest` | The purchases and refunds of an invoice. `category` is only filled when chosen by hand | | |
| `card_rules_invest` | Category of a merchant | `merchant` | |
| `account_transactions_invest` | The bank statement. `category` is only filled when chosen by hand | | |
| `account_rules_invest` | Category of a name | `party` | |
| `recurring_rules_invest` | Whether a name or category repeats in the forecast | `key` | |

Links made only in code, all worked out on display and never stored:

- **Invoice to its payment:** `matchCardBills` (`frontend/src/lib/account.ts`) ties each "PAGAMENTO DE
  FATURA" to the invoice with the same total, else to the one of the next month or of the same month. An
  invoice with `paid_elsewhere` only takes a payment of its exact total.
- **Rules to transactions:** `card_rules_invest.merchant` is compared by `merchantKey` (`card.ts`) and
  `account_rules_invest.party`, `in:NAME` or `out:NAME`, by `partyKey` (`account.ts`). The transaction's
  own `category` comes first. `recurring_rules_invest.key` is `name:KEY` or `category:NAME`, compared in
  `forecast.ts`; the name comes first.
- **Profit distributions to the account:** `matchProfits` (`account.ts`) looks for a transfer of the same
  amount, net of `irrf`, within 5 days. The distributions of personal expenses are left out, since the
  company paid someone else. It is the only link between the two sides of the app.

### Investments

```mermaid
erDiagram
    fiis_invest ||--o{ fii_dividends_invest : "fii"

    fii_dividends_invest }o..o| broker_transactions_invest : "gives way to"
    fiis_invest |o..o{ broker_transactions_invest : "purchase, dividends by ticker, or link"
    account_transactions_invest |o..o| broker_transactions_invest : "transfer"
    investments_invest |o..o{ broker_transactions_invest : "purchase, or link"
    investments_invest ||..o{ notifications_invest : "id inside key"
    settings_invest ||..o{ investments_invest : "reference rates"

    fiis_invest {
        text id PK
        text ticker UK
        text name
        text broker
        number quantity
        number average_price
        number current_price
        date quoted_at
        text notes
        autodate created
        autodate updated
    }
    fii_dividends_invest {
        text id PK
        relation fii FK
        date payment_date
        number amount
        text notes
        autodate created
        autodate updated
    }
    broker_transactions_invest {
        text id PK
        date date
        number position
        text description
        number amount
        number balance
        text link
        autodate created
        autodate updated
    }
    settings_invest {
        text id PK
        number cdi_rate
        autodate updated
        number ipca_rate
        bool ipca_rate_set
        number cash_balance
        url notification_webhook_url
        number selic_rate
        bool selic_rate_set
        number card_closing_day
        number card_due_day
        select pending_notice "on, off"
        select pending_notice_side "both, pj, pf"
        text app_url
        select rates_mode "auto, manual"
        date bcb_waiting_since
        date cdi_typed_at
        number bcb_cdi
        date bcb_cdi_date
        date bcb_cdi_at
        date ipca_typed_at
        number bcb_ipca
        date bcb_ipca_date
        date bcb_ipca_at
        date selic_typed_at
        number bcb_selic
        date bcb_selic_date
        date bcb_selic_at
        select bills_notice "on, off"
    }
    investments_invest {
        text id PK
        text name
        select kind "cdb, lci_lca, tesouro"
        number cdi_pct
        select liquidity "daily, maturity, market"
        date maturity
        text notes
        autodate created
        autodate updated
        number amount
        date applied_at
        text broker
        select indexer "cdi, ipca, fixed, selic"
        number rate_pct
        number current_value
        bool credit_elsewhere
    }
    notifications_invest {
        text id PK
        text key UK
        text event
        autodate sent_at
    }
```

| Collection | What it holds | Unique | On delete |
|---|---|---|---|
| `investments_invest` | Fixed income and Tesouro Direto positions. `cdi_pct` is only kept for old backups | | |
| `fiis_invest` | Real estate funds (FIIs) held | `ticker` | Deletes its dividends (cascade) |
| `fii_dividends_invest` | Dividends typed by hand. No longer created: they count only for days without a statement | | |
| `broker_transactions_invest` | The broker's statement | | |
| `notifications_invest` | Maturity and bill notices already sent and the last week whose pending count was dealt with. Left out of exports and backups | `key` | |
| `settings_invest` | Reference rates, card days, webhook address and what the weekly notice of pending items covers (`pending_notice` empty is on, `pending_notice_side` empty is both), whether the bills about to fall due are announced (`bills_notice` empty is on), in a single record. `cash_balance` is no longer used | None: the code reads one record | |

Links made only in code:

- **Account to broker:** `matchTransfers` (`frontend/src/lib/account.ts`) pairs what left one statement
  with the same amount in the other, within 3 days. Worked out on display, never stored.
- **Broker to assets:** `matchAssets` (`assets.ts`) pairs purchases with `investments_invest.amount`
  (`applied_at` within 5 days) and with the cost of each fund (within 0.1%), one to one or one asset
  bought in parts. Worked out on display, never
  stored.
- **Broker line to its asset:** `broker_transactions_invest.link` is empty, `none` or the id of the
  `investments_invest` or `fiis_invest` the line is of, picked by hand for what nothing else explains
  (`frontend/src/lib/origin.ts`) and carried over a reimport. Tied to a fund it is a dividend; tied to a title,
  `titleStates` (`titles.ts`) works out from it and from the maturity which were
  redeemed, when and for how much: none of that is stored. Deleting the asset leaves its id in the line,
  which is then asked again, as is one that bought or sold something: it is never money received (`answersOf` in `links.ts`).
  `investments_invest.credit_elsewhere` says the redemption was credited in another account, so its credit is not looked for.
- **Broker to funds:** the dividends are the lines of `broker_transactions_invest` whose text carries the ticker of a fund
  (`fundIncome` in `account.ts`), read by `receivedDividends` (`fiis.ts`) and never stored. A record of `fii_dividends_invest` counts
  only on days no statement covers.
- **Position to notice:** `notifyUpcomingMaturities` (`backend/internal/api/notify.go`) stores the key
  `maturity:<investment id>:<maturity>:<days>`, so each notice goes out once, and only while the title is held. Deleting the position leaves
  its notices behind.
- **Bill to notice:** `billsNotifier` (`backend/internal/api/bills.go`) stores the key `bill:<bill>:<due date>:<days>`,
  where the bill is `service:<id>`, `expense:<id>` or a DARF, as in `bill:darf:2026-3:IRPJ:2026-10-30:3`. A bill that
  is deleted leaves its notices behind.
- **Weekly notice of pending items:** `pendingNotifier` (`backend/internal/api/pending.go`) stores the key
  `pending:<ISO week>`, as in `pending:2026-W45`, and drops the one before. It ties to no record.
- **Rates to positions:** the estimates use the CDI, IPCA and Selic of `settings_invest`, read by
  `ratesOf` (`frontend/src/lib/invest.ts`), which chooses between the typed ones (`cdi_rate`...) and those of Banco
  Central (`bcb_cdi`..., written only by `backend/internal/api/rates.go`). The estimates are never stored.

## Reading a backup into it

`backend/internal/api/import.go` keeps the ids of the file. Appending also takes as the same record what has the same unique
field (`UK` above), the same `year` and `quarter` in `tax_periods`, or is a settings record, and points what refers to it
to the stored one. Statement rows (`account_transactions`, `account_transactions_invest`, `broker_transactions_invest`)
and `fii_dividends_invest` are compared by content, since their ids change on a reimport.

## Keeping it up to date

A migration that adds, changes or drops a collection, field, relation or index updates this file in the
same pull request: the entity in the diagram, its line in the table and, if the code ties it to
something, the dashed line and its sentence. A new collection goes in `exportable` (`export.go`), and a new unique index in
`uniqueKeys` (`import.go`).
