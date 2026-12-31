// Invented data with every kind of line of Pendências, and what the rules answer to it.
// Run by `npm run bundle:pending`, it writes the answers down for the Go test, which
// asks the same of the bundle in goja.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CompanyData, PersonalData } from "../src/lib/pending";
import { bills, count, items } from "../src/lib/pendingBundle";
import type { TaxYear } from "../src/lib/taxes";
import { TAX_CATEGORY } from "../src/lib/types";

// The names carry what an address has to escape, and each list comes in the order of LISTS.
const noon = (day: string) => `${day} 12:00:00.000Z`;
// As PocketBase wants them: 15 characters.
const id = (name: string) => name.padEnd(15, "0");
const IMPORTED = "2026-10-14 15:00:00.000Z";

const company = (id_: string, day: string, description: string, amount: number, more: object = {}) =>
  ({ id: id(id_), date: noon(day), position: 0, created: IMPORTED, description, amount, ...more });
const expense = (id_: string, day: string, payee: string, amount: number, more: object = {}) =>
  ({ id: id(id_), date: noon(day), payee, category: "Outros", amount, paid: true, scheduled: false, ...more });
const profit = (id_: string, day: string, amount: number, more: object = {}) =>
  ({ id: id(id_), month: noon(day), amount, irrf: 0, notes: "", ...more });

const profits = [
  profit("profitold", "2025-11-01", 30, { notes: "Gastos pessoais" }),
  profit("profitjun", "2026-06-10", 60_000, { irrf: 5000 }),
  profit("profitsep", "2026-09-02", 500),
];

const pj: CompanyData = {
  transactions: [
    company("oldpersonal", "2025-11-05", "Pix enviado - Loja d'Ávila", -40),
    company("newpersonal", "2025-12-05", "Pix enviado - Loja d'Ávila", -50),
    company("unregistered", "2026-08-03", "Pix enviado - Fulano (ME)", -30),
    company("ignored", "2026-08-04", "Pix enviado - Beltrano", -7, { link: "none" }),
    company("away", "2026-08-05", "Pix enviado - Troca", -9),
    company("back", "2026-08-07", "Pix recebido - Troca", 9),
    company("energy", "2026-09-02", "Boleto pago - Energia Lua S/A", -206),
    company("tax", "2026-09-28", "Boleto pago - Ministério da Fazenda", -100.01),
    company("half1", "2026-09-29", "Pix enviado - Sicrano", -60),
    company("half2", "2026-09-30", "Pix enviado - Sicrano", -65),
    company("invoice", "2026-10-02", "Pix recebido - Plataforma", 1000),
  ],
  rules: [{ id: id("rulestore"), party: "out:LOJA DAVILA", mark: "personal" }],
  imports: [
    { id: id("invoiceaug"), platform: id("platform"), amount_usd: 20, convert_day: noon("2026-08-14"), rate: 5, amount_brl: 101 },
    { id: id("invoiceoct"), platform: id("platform"), amount_usd: 200, convert_day: noon("2026-09-28"), rate: 5, amount_brl: 1000 },
  ],
  expenses: [
    expense("overdue", "2026-07-06", "Curso", 90, { paid: false, scheduled: true, currency: "USD" }),
    expense("energy", "2026-09-01", "Energia Lua", 200),
    expense("elsewhere", "2026-09-05", "Passagem", 80, { paid_elsewhere: true }),
    expense("parts", "2026-09-20", "Reforma", 125),
    expense("taxed", "2026-09-30", "DARF IRPJ", 100, { category: TAX_CATEGORY }),
    expense("notthere", "2026-09-30", "Hotel & Cia", 77),
  ],
  profits,
  platforms: [{ id: id("platform"), name: "Exemplo", active: true }],
  // Added on September 30th in São Paulo, when it is already due, and on October 1st in UTC.
  services: [{ id: id("service"), name: "Aluguel", exp_day: 30, default_amount: 150, payment_type: "manual", created: "2026-10-01 01:30:00.000Z" }],
  // The second quarter has no invoice any more; the third is not stored when it falls due.
  taxes: [
    { id: id("quarter1"), year: 2026, quarter: 1, revenue: 500, irpj: 12, irpj_adicional: 0, csll: 14.4, locked: false },
    { id: id("quarter2"), year: 2026, quarter: 2, revenue: 700, irpj: 16.8, irpj_adicional: 0, csll: 20.16, locked: true },
  ],
};

let balance = 1000;
const bank = (id_: string, date: string, description: string, amount: number, jump = 0) =>
  ({ id: id(id_), date: `${date}:00.000Z`, position: 0, created: IMPORTED, description, amount, balance: (balance += amount + jump), category: "" });
const purchase = (id_: string, invoice: string, day: string, merchant: string, amount: number) => ({
  id: id(id_), invoice: id(invoice), date: noon(day), created: IMPORTED, merchant, holder: "Fulano", amount,
  installment: 0, installments: 0, category: "",
});
let idle = 0;
const broker = (id_: string, day: string, description: string, amount: number, jump = 0, link = "") =>
  ({ id: id(id_), date: noon(day), position: 0, description, amount, balance: (idle += amount + jump), link: link && id(link) });
const title = (id_: string, name: string, more: object) => ({
  id: id(id_), name, kind: "cdb" as const, indexer: "cdi" as const, rate_pct: 100, cdi_pct: 100, liquidity: "maturity" as const,
  amount: 100, applied_at: noon("2026-08-20"), maturity: noon("2030-01-02"), ...more,
});

const pf: PersonalData = {
  transactions: [
    bank("first", "2026-07-10 09:00", "Saque", -1),
    bank("paidjul", "2026-07-10 10:00", "Pagamento de fatura", -90),
    bank("cardlost", "2026-08-20 09:00", "Pagamento de fatura", -70),
    bank("company", "2026-09-02 09:00", "Pix recebido de Empresa Exemplo", 500),
    bank("unknown1", "2026-09-03 09:00", "Pix enviado para José d'Ávila (ME)", -10),
    bank("unknown2", "2026-09-04 09:00", "Pix enviado para JOSE  D'AVILA (ME)", -15.1),
    bank("company2", "2026-09-09 09:00", "Pix recebido de Empresa Exemplo", 70),
    bank("sent1", "2026-09-10 09:00", "Transferência para conta investimento", -40),
    bank("sent2", "2026-09-14 09:00", "Transferência para conta investimento", -25),
    bank("jump", "2026-09-20 09:00", "Saque", -1, 50),
    // The night of the 14th at the bank.
    bank("last", "2026-10-14 23:30", "Saque", -1),
  ],
  rules: [{ id: id("rulebank"), party: "out:BELTRANO", category: "Mercado" }],
  profits,
  invoices: [{ id: id("invoiceoct"), month: "2026-10" }, { id: id("invoicejul"), month: "2026-07" }],
  purchases: [
    purchase("bakery", "invoicejul", "2026-06-10", "PADARIA SOL", 100),
    purchase("shop1", "invoiceoct", "2026-08-10", "Qwe*Zxc 1", 300),
    purchase("shop2", "invoiceoct", "2026-08-11", "QWE*ZXC  1", 20),
  ],
  cardRules: [{ id: id("rulecard"), merchant: "ZZZ", category: "Casa" }],
  settings: [{
    card_closing_day: 3, card_due_day: 10,
    cdi_rate: 14.9, bcb_cdi: 13.65, bcb_cdi_date: noon("2026-09-30"), bcb_cdi_at: noon("2026-10-01"),
  }],
  broker: [
    broker("cdbdiff", "2026-08-20", "COMPRA | CDB UM", -90),
    broker("arrived", "2026-09-10", "TED RECEBIDA", 40),
    broker("nobody", "2026-09-17", "TED RECEBIDA", 33),
    broker("cdbnew", "2026-09-18", "COMPRA | CDB NOVO", -55),
    broker("tesouro", "2026-09-19", "COMPRA | TESOURO NOVO", -65),
    broker("fund", "2026-09-20", "RENDIMENTO ABCD11 PAPEL", 3, 5),
    broker("nofund1", "2026-09-21", "RENDIMENTO WXYZ11 10", 2),
    // Redeemed early, with its tax apart, and a credit nobody tied.
    broker("credit", "2026-09-25", "CREDITO UM", 108, 0, "cdbearly"),
    broker("tax", "2026-09-25", "IMPOSTO UM", -2, 0, "cdbearly"),
    broker("asked", "2026-09-28", "CREDITO DOIS", 77),
    broker("nofund2", "2026-10-05", "RENDIMENTO WXYZ11 10", 2.5),
    broker("taxfund", "2026-10-05", "IMPOSTO DOIS", -0.5, 0, "fund"),
    broker("equity", "2026-10-06", "JUROS SOBRE CAPITAL PRÓPRIO EFGH3 10", 1),
    broker("lastbroker", "2026-10-10", "OUTRO", 0),
  ],
  investments: [
    title("cdbum", "CDB UM", {}),
    title("cdbundated", "LCI sem data", { kind: "lci_lca", indexer: "ipca", applied_at: "" }),
    title("cdbpast", "LCI vencida", { kind: "lci_lca", applied_at: noon("2026-07-01"), maturity: noon("2026-10-14") }),
    title("cdbearly", "CDB resgatado", { indexer: "ipca", applied_at: noon("2026-07-01") }),
    title("cdbnocredit", "CDB sem crédito", { indexer: "ipca", applied_at: noon("2026-07-01"), maturity: noon("2026-09-22") }),
    title("cdbabsent", "CDB ausente", { amount: 45, applied_at: noon("2026-09-30") }),
    title("tesundated", "Tesouro IPCA", { kind: "tesouro", indexer: "ipca", amount: 0, applied_at: "" }),
    title("tespast", "Tesouro Selic", { kind: "tesouro", indexer: "selic", applied_at: noon("2026-07-01"), maturity: noon("2026-10-14") }),
  ],
  fiis: [{ id: id("fund"), ticker: "ABCD11", quantity: 1, average_price: 10, current_price: 11, quoted_at: noon("2026-09-14") }],
};

export const DATA = { pj, pf };
export const DAYS = ["2026-10-15", "2026-11-01"];

// Days with a bill due then or in 3 days: the course, the rent and the DARFs of the third
// quarter, which only the assessment has.
export const BILL_DAYS = ["2026-07-03", "2026-09-27", "2026-10-27", "2026-10-30"];
export const ASSESSED: TaxYear = {
  year: 2026,
  year_total: 58.13,
  quarters: [1, 2, 3, 4].map((quarter) => {
    const third = quarter === 3;
    return {
      quarter, revenue: third ? 1101 : 0, live_revenue: third ? 1101 : 0, base_irpj: 0, irpj: third ? 26.42 : 0, irpj_adicional: 0,
      csll: third ? 31.71 : 0, total: third ? 58.13 : 0, status: "forecast", due_date: "", reopened: false,
    };
  }),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cases = ["UTC", "America/Sao_Paulo"].flatMap((zone) => {
    process.env.TZ = zone; // which node follows from here on
    return DAYS.flatMap((today) =>
      (["pj", "pf"] as const).map((side) => {
        const data = JSON.stringify(DATA[side]);
        return { zone, today, side, items: items(side, data, today), count: count(side, data, today) };
      }),
    );
  });
  const due = ["UTC", "America/Sao_Paulo"].flatMap((zone) => {
    process.env.TZ = zone;
    return BILL_DAYS.map((today) => ({ zone, today, due: bills(JSON.stringify(pj), today, JSON.stringify(ASSESSED)) }));
  });
  const file = new URL("../../backend/internal/pending/testdata/pending.json", import.meta.url);
  writeFileSync(file, `${JSON.stringify({ data: DATA, cases, assessed: ASSESSED, bills: due }, null, 1)}\n`);
}
