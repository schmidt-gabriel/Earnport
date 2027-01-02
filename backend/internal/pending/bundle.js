"use strict";
var pending = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/lib/pendingBundle.ts
  var pendingBundle_exports = {};
  __export(pendingBundle_exports, {
    bills: () => bills,
    count: () => count,
    forecastYear: () => forecastYear,
    held: () => held,
    items: () => items,
    lists: () => lists
  });

  // src/lib/card.ts
  var UNKNOWN = "Não identificado";
  var OTHER = "Outros";
  var plainNames = /* @__PURE__ */ new Map();
  function plain(s) {
    let name = plainNames.get(s);
    if (name === void 0) {
      name = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
      plainNames.set(s, name);
    }
    return name;
  }
  var merchantKey = (merchant) => plain(merchant);
  var INFERENCE = [
    [
      "Assinaturas",
      /APPLE\.COM|MELIMAIS|\bVIVO\b|\bCLARO\b|\bTIM\b|NETFLIX|SPOTIFY|YOUTUBE|GOOGLE ONE|DISNEY|\bHBO|GLOBOPLAY|PRIME VIDEO|AMAZON ?PRIME|ICLOUD|OPENAI|CLAUDE|ANTHROPIC/
    ],
    ["Compras", /SHOPEE|AMAZON|MERCADO ?LIVRE|MAGALU|MAGAZINE LUIZA|ALIEXPRESS|SHEIN|TEMU/],
    [
      "Viagem",
      /DECOLAR|\bLATAM|\bGOL LINHAS|AZUL LINHAS|AIRBNB|BOOKING|HOTEL|POUSADA|\bCVC\b|123MILHAS|BUSER|LOCALIZA/
    ],
    ["Seguro", /YELUM|SEGURO|SEGURADORA|PORTO SEG|TOKIO MARINE/],
    [
      "Farmácia e beleza",
      /DROGA|FARMA|RD SAUDE|BOTICARIO|NATURA\b|SEPHORA|PERFUMARIA|BARBEARIA|SALAO/
    ],
    ["Combustível", /COMBUST|\bPOSTOS?\b|\bSHELL|IPIRANGA|PETROBRAS/],
    [
      "Carro",
      /PNEU|CENTRO AUTO|AUTO ?CENTER|AUTO PECAS|PEDAGIO|SEM PARAR|CONECTCAR|VELOE|ESTACIONAMENTO|ESTAPAR|OFICINA|\bBR ?\d{3}\b/
    ],
    [
      "Obra/Reforma",
      /VIDRAC|PEDRAS|MARMOR|GRANITO|LEROY|TELHANORTE|CONSTRU|\bTINTAS|FERRAGE|MADEIREIRA/
    ],
    ["Cinema", /CINEMA|CINEPOLIS|KINOPLEX|\bCINE\b|INGRESSO\.COM/],
    [
      "Mercado",
      /SUPERMERCADO|\bMERCADO\b|MERCEARIA|ARMAZEM|SAM ?'?S CLUB|CASA DE CARNE|ACOUGUE|HORTIFRUTI|SACOLAO|PADARIA|ATACAD|ASSAI|CARREFOUR/
    ],
    [
      "Restaurantes",
      /RESTAURA|BURG(UE)?R|KALZONE|OUTBACK|PIZZ|LANCH|\bBAR\b|\bCAFE\b|CAFETERIA|CHURRASC|SUSHI|SORVET|IFOOD|MCDONALD|SUBWAY/
    ],
    [
      "Compras",
      /AMERICANAS|RIACHUELO|RENNER|\bC&A\b|\bZARA\b|OUTLET|STANLEY|\bSTORE\b|DECATHLON|CENTAURO|KALUNGA|FLOR\b|FLORES\b|FLORICULTURA/
    ]
  ];
  function inferCategory(merchant) {
    const name = plain(merchant);
    return INFERENCE.find(([, pattern]) => pattern.test(name))?.[0] ?? UNKNOWN;
  }
  var purchaseUnidentified = (t, rules) => !t.category && !rules.get(merchantKey(t.merchant)) && inferCategory(t.merchant) === UNKNOWN;
  function addMonths(month, count2) {
    const at = Number(month.slice(5, 7)) - 1 + count2;
    const years = Math.floor(at / 12);
    return `${Number(month.slice(0, 4)) + years}-${String(at - years * 12 + 1).padStart(2, "0")}`;
  }

  // src/lib/period.ts
  var MONTHS = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro"
  ];
  var MONTH_SHORT = MONTHS.map((m) => m.slice(0, 3));
  var monthLabel = (month) => `${MONTH_SHORT[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`;
  var monthYear = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]}/${date.slice(0, 4)}`;
  var fmtDate = (pbDate) => {
    if (!pbDate) return "";
    const [y, m, d] = pbDate.slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  };
  var isMonth = (period) => period.length > 4;

  // src/lib/types.ts
  var expensePaid = (e) => !e.scheduled || !!e.paid;
  var expenseIsUsd = (e) => e.currency === "USD";
  var expenseName = (e) => e.payee?.trim() || e.category;
  var expenseLabel = (e) => e.payee?.trim() || e.notes?.trim() || e.category;
  var expenseMatchesService = (e, service) => {
    const s = service.trim().toUpperCase();
    return (e.payee ?? "").trim().toUpperCase() === s || e.category.trim().toUpperCase() === s;
  };
  var serviceStarted = (service, expenses, ym) => !service.created || createdDay(service.created).slice(0, 7) <= ym || expenses.some((e) => e.date.slice(0, 7) <= ym && expenseMatchesService(e, service.name));
  var isOverdue = (due, today) => due.slice(0, 10) < today;
  function dayInMonth(month, day) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const last = addDays(`${addMonths(month, 1)}-01`, -1);
    return date < last ? date : last;
  }
  function settledBy(own, service) {
    const named = own.filter((e) => expenseMatchesService({ ...e, category: "" }, service));
    const paid = named.length ? named : own;
    const inBrl = paid.filter((e) => !expenseIsUsd(e));
    const counted = inBrl.length ? inBrl : paid;
    return { amount: Math.round(counted.reduce((sum2, e) => sum2 + e.amount, 0) * 100) / 100, usd: !inBrl.length };
  }
  function duePayments(services, expenses, period, today) {
    const ym = isMonth(period) ? period : today.slice(0, 7);
    const entry = (date, paid) => ({ date, paid, overdue: !paid && isOverdue(date, today) });
    return [
      ...(ym.startsWith(period) ? services : []).filter((s) => serviceStarted(s, expenses, ym)).map((service) => {
        const own = expenses.filter(
          (e) => expensePaid(e) && expenseMatchesService(e, service.name) && e.date.startsWith(ym)
        );
        return {
          ...entry(dayInMonth(ym, service.exp_day), own.length > 0),
          service,
          ...own.length && { settled: settledBy(own, service.name) }
        };
      }),
      ...expenses.filter((e) => e.scheduled && e.date.startsWith(period)).map((expense) => ({ ...entry(expense.date.slice(0, 10), expensePaid(expense)), expense }))
    ];
  }
  function overduePayments(services, expenses, today) {
    const current2 = today.slice(0, 7);
    const late = services.flatMap((service) => {
      const own = expenses.filter((e) => expenseMatchesService(e, service.name));
      const added = service.created ? createdDay(service.created) : current2;
      return monthsBetween(added.slice(0, 7), current2).filter((month) => !own.some((e) => e.date.startsWith(month))).flatMap((month) => duePayments([service], [], month, today)).filter((d) => d.date >= added);
    });
    return [...late, ...duePayments([], expenses, "", today)].filter((d) => d.overdue).sort((a, b) => a.date.localeCompare(b.date));
  }
  var IRRF_MONTHLY_LIMIT = 5e4;
  var IRRF_RATE = 0.1;
  var IRRF_START_YEAR = 2026;
  var PERSONAL_NOTES = "Gastos pessoais";
  var isPersonalDistribution = (d) => d.notes?.trim() === PERSONAL_NOTES && Number(d.month.slice(0, 4)) < IRRF_START_YEAR;
  var round2 = (v) => Math.round(v * 100) / 100;
  var suggestedIrrf = (monthTotal, year) => year >= IRRF_START_YEAR && monthTotal > IRRF_MONTHLY_LIMIT ? round2(monthTotal * IRRF_RATE) : 0;
  function irrfShares(records) {
    const total = records.reduce((s, d) => s + d.amount, 0);
    const monthIrrf = records.length ? suggestedIrrf(total, Number(records[0].month.slice(0, 4))) : 0;
    const ordered = [...records].sort((a, b) => a.month.slice(0, 10).localeCompare(b.month.slice(0, 10)) || (a.id < b.id ? -1 : 1));
    let left = monthIrrf;
    return new Map(
      ordered.map((d, i) => {
        const share = !monthIrrf ? 0 : i === ordered.length - 1 ? round2(left) : round2(monthIrrf * d.amount / total);
        left -= share;
        return [d.id, share];
      })
    );
  }
  var irrfDivergences = (distributions) => [...groupBy(distributions, (d) => d.month.slice(0, 7))].flatMap(([month, records]) => {
    if (Number(month.slice(0, 4)) < IRRF_START_YEAR) return [];
    const shares = irrfShares(records);
    return records.map((distribution) => ({ distribution, expected: shares.get(distribution.id) })).filter(({ distribution: d, expected }) => Math.round(Math.abs((d.irrf ?? 0) - expected) * 100) > Math.floor(records.length / 2));
  });
  function easterInMarch(year) {
    let moon = (204 - 11 * (year % 19)) % 30 + 21;
    if (moon > 48) moon -= 1;
    return moon + 7 - (year + Math.floor(year / 4) + moon + 1) % 7;
  }
  var EASTER_HOLIDAYS = [-48, -47, -2, 60];
  function irrfDueDate(ym) {
    const due = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 20));
    const year = due.getUTCFullYear();
    const holidays = [
      Date.UTC(year, 10, 20),
      ...EASTER_HOLIDAYS.map((days) => Date.UTC(year, 2, easterInMarch(year) + days))
    ];
    while (due.getUTCDay() % 6 === 0 || holidays.includes(due.getTime())) due.setUTCDate(due.getUTCDate() - 1);
    return due.toISOString().slice(0, 10);
  }
  var TAX_CATEGORIES = ["DARF INSS", "DARF CSLL", "DARF IRPJ", "IMPOSTOS", "IMPOSTO"];
  var isTaxCategory = (category) => TAX_CATEGORIES.includes(category.trim().toUpperCase());
  var isTaxExpense = (e) => isTaxCategory(e.category);

  // src/lib/account.ts
  var INVESTMENTS = "Investimentos";
  var CARD_BILL = "Cartão";
  var PROFITS = "Distribuição de lucros";
  var WATER = "Água";
  var POWER = "Luz";
  var BILLS = "Contas da casa";
  var CASH = "Saque";
  var YIELD = "Rendimento";
  var cents = (v) => Math.round(v * 100);
  var follows = (previous, next) => cents(previous.balance) + cents(next.amount) === cents(next.balance);
  var BROKER_COLUMNS = ["Liquidação", "Lançamento", "Valor (R$)", "Saldo (R$)"];
  var BROKER_HEADERS = BROKER_COLUMNS.map(merchantKey);
  var isReturned = (description) => /DEVOLVID|ESTORN/.test(merchantKey(description));
  var directionOf = (t) => t.amount > 0 !== isReturned(t.description) ? "in" : "out";
  var partyOf = (description) => description.replace(/^(pix|pagamento|transfer[eê]ncia|ted|doc)\s+(enviad|recebid|devolvid)[oa]\s+(para|de|da|do)\s+(a\s+)?/i, "").replace(/^(rendimento autom[aá]tico) do dia .*$/i, "$1").trim() || description;
  var partyKey = (t) => `${directionOf(t)}:${merchantKey(partyOf(t.description))}`;
  var isCardBill = (t) => t.amount < 0 && /^PAGAMENTO D[EA] FATURA/.test(merchantKey(t.description));
  function inferAccountCategory(t) {
    const description = merchantKey(t.description);
    if (/^(TRANSFERENCIA|APLICACAO|RESGATE)\b.*INVESTIMENTO/.test(description)) return INVESTMENTS;
    if (directionOf(t) === "in") return /^RENDIMENTO/.test(description) ? YIELD : UNKNOWN;
    if (isCardBill(t)) return CARD_BILL;
    if (/^SAQUE\b/.test(description)) return CASH;
    if (/COPASA|SANEAMENTO|SABESP/.test(description)) return WATER;
    if (/CEMIG|ENERGIA|\bENEL\b|LIGHT S|\bCPFL\b/.test(description)) return POWER;
    if (/COMGAS|GASMIG|CONDOMINIO/.test(description)) return BILLS;
    return inferCategory(partyOf(t.description));
  }
  var accountCategoryOf = (t, rules) => t.category || rules.get(partyKey(t)) || inferAccountCategory(t);
  var accountUnidentified = (t, rules) => !t.category && !rules.get(partyKey(t)) && inferAccountCategory(t) === UNKNOWN;
  function statementGaps(transactions) {
    return transactions.flatMap((t, i) => {
      const previous = transactions[i - 1];
      if (!previous || follows(previous, t)) return [];
      return [{ from: previous.date, to: t.date, amount: (cents(t.balance) - cents(t.amount) - cents(previous.balance)) / 100 }];
    });
  }
  function matchCardBills(transactions, invoices) {
    const first = transactions[0]?.date.slice(0, 7) ?? "";
    const bills2 = invoices.filter((i) => first && i.month >= first).sort((a, b) => a.month.localeCompare(b.month)).map((i) => ({ ...i, paid: 0, paidAt: "", elsewhere: !!i.elsewhere }));
    const pay = (bill, t) => {
      bill.paid -= t.amount;
      bill.paidAt = t.date;
    };
    const rest = transactions.filter(isCardBill).filter((t) => {
      const exact = bills2.find((b) => !b.paidAt && cents(b.total) === -cents(t.amount));
      if (exact) pay(exact, t);
      return !exact;
    });
    const unmatched = rest.filter((t) => {
      const [year, month] = t.date.split("-").map(Number);
      const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
      const near2 = [next, t.date.slice(0, 7)].map((m) => bills2.find((b) => b.month === m && !b.elsewhere && cents(b.paid) < cents(b.total))).find(Boolean);
      if (near2) pay(near2, t);
      return !near2;
    });
    return { bills: bills2, unmatched };
  }
  var cardBills = (transactions, invoices, purchases) => matchCardBills(
    transactions,
    invoices.map((i) => ({
      month: i.month,
      elsewhere: i.paid_elsewhere,
      total: purchases.filter((p) => p.invoice === i.id).reduce((s, p) => s + p.amount, 0)
    }))
  );
  var billDate = (b, latest) => b.paidAt || (b.elsewhere && b.month < latest ? b.month : latest);
  function billDueDate(billMonth, dueDay = 0) {
    const [year, month] = billMonth.split("-").map(Number);
    const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const due = new Date(Date.UTC(year, month - 1, Math.min(dueDay || length, length)));
    while (due.getUTCDay() % 6 === 0) due.setUTCDate(due.getUTCDate() + 1);
    return due.toISOString().slice(0, 10);
  }
  function billUnpaid(b, statement, dueDay = 0) {
    if (b.paidAt || b.elsewhere || cents(b.total) <= 0) return false;
    const day = billDueDate(b.month, dueDay);
    return statement.from.slice(0, 10) <= day && statement.to.slice(0, 10) > day;
  }
  var netOf = (p) => p.amount - (p.irrf ?? 0);
  var dayOf = (date) => Date.parse(date.slice(0, 10)) / 864e5;
  var profitPayers = (transactions, profits) => new Set(
    transactions.filter(
      (t) => directionOf(t) === "in" && profits.some((p) => !isPersonalDistribution(p) && p.month.slice(0, 10) === t.date.slice(0, 10) && cents(netOf(p)) === cents(t.amount))
    ).map(partyKey)
  );
  var accountRuleMap = (transactions, rules, profits) => new Map([
    ...[...profitPayers(transactions, profits)].map((party) => [party, PROFITS]),
    ...rules.map((r) => [r.party, r.category])
  ]);
  var PROFIT_DAYS = 5;
  function matchProfits(statement, received, profits) {
    const first = statement[0]?.date.slice(0, 10) ?? "";
    const last = statement.at(-1)?.date.slice(0, 10) ?? "";
    const left = [...received];
    const matches = profits.flatMap((p) => {
      if (isPersonalDistribution(p)) return [];
      const distance2 = (t) => Math.abs(dayOf(t.date) - dayOf(p.month));
      const [pair2] = left.filter((t) => cents(t.amount) === cents(netOf(p)) && distance2(t) <= PROFIT_DAYS).sort((a, b) => distance2(a) - distance2(b));
      if (pair2) {
        left.splice(left.indexOf(pair2), 1);
        return [{ date: pair2.date, registered: netOf(p), received: pair2.amount }];
      }
      const day = p.month.slice(0, 10);
      return first && day >= first && day <= last ? [{ date: p.month, registered: netOf(p), received: 0 }] : [];
    });
    return [...matches, ...left.map((t) => ({ date: t.date, registered: 0, received: t.amount }))].sort(
      (a, b) => a.date.localeCompare(b.date)
    );
  }
  var TRANSFER = "Transferências";
  var EARNINGS = "Rendimentos";
  var TESOURO = "Tesouro Direto";
  var FIXED_INCOME = "Renda Fixa";
  var FUND_NOTES = "Bolsa";
  var BROKER_KINDS = [
    [TRANSFER, /^TRANSFERENCIA|\bTED\b|\bPIX\b/],
    [TESOURO, /TESOURO/],
    [FUND_NOTES, /BOLSA/],
    [FIXED_INCOME, /\b(CDB|LCI|LCA|CRI|CRA|LF|DEBENTURE)/],
    [EARNINGS, /RENDIMENTO|DIVIDENDO|JUROS|PROVENTO/]
  ];
  function fundIncome(description) {
    const text = merchantKey(description);
    const tickers = [...new Set(text.match(/\b[A-Z][A-Z0-9]{3}1[1-5]\b/g))];
    if (tickers.length !== 1 || !/\bRENDIMENTOS?\b/.test(text)) return null;
    const rest = text.replaceAll(tickers[0], "");
    const other = BROKER_KINDS.some(([kind, pattern]) => kind !== EARNINGS && pattern.test(rest));
    return { ticker: tickers[0], sure: /\bFII\b/.test(text) || !other };
  }
  var brokerKind = (t) => fundIncome(t.description)?.sure ? EARNINGS : BROKER_KINDS.find(([, pattern]) => pattern.test(merchantKey(t.description)))?.[0] ?? OTHER;
  var TRANSFER_STATUS = {
    ok: "",
    // only what does not match is worth a word
    "not-in-broker": "Não chegou na corretora",
    "not-in-bank": "Não está na conta",
    unknown: "Sem extrato da corretora"
  };
  var TRANSFER_DAYS = 3;
  function matchTransfers(sent, bank, broker) {
    const covers = (statement, date) => statement.length > 0 && date.slice(0, 10) >= statement[0].date.slice(0, 10) && date.slice(0, 10) <= statement[statement.length - 1].date.slice(0, 10);
    const left = broker.filter((t) => brokerKind(t) === TRANSFER);
    const matches = sent.map((t) => {
      const distance2 = (b) => Math.abs(dayOf(b.date) - dayOf(t.date));
      const [pair2] = left.filter((b) => cents(b.amount) === -cents(t.amount) && distance2(b) <= TRANSFER_DAYS).sort((a, b) => distance2(a) - distance2(b));
      if (pair2) left.splice(left.indexOf(pair2), 1);
      return { date: t.date, amount: t.amount, status: pair2 ? "ok" : covers(broker, t.date) ? "not-in-broker" : "unknown" };
    });
    const orphans = left.filter((b) => covers(bank, b.date)).map((b) => ({ date: b.date, amount: -b.amount, status: "not-in-bank" }));
    return [...matches, ...orphans].sort((a, b) => a.date.localeCompare(b.date));
  }

  // src/lib/mode.ts
  var MODULE_NAME = { pj: "CNPJ", pf: "CPF", config: "Config" };

  // src/lib/routes.ts
  var ROUTES = {
    pj: {
      overview: "/pj/geral",
      remittances: "/pj/remessas",
      imports: "/pj/notas-fiscais",
      expenses: "/pj/despesas",
      account: "/pj/conta",
      profits: "/pj/lucros",
      taxes: "/pj/impostos",
      comparison: "/pj/comparativo",
      pending: "/pj/pendencias"
    },
    pf: {
      overview: "/pf/geral",
      investmentAccount: "/pf/conta-investimento",
      fixedIncome: "/pf/renda-fixa",
      tesouro: "/pf/tesouro",
      fiis: "/pf/fiis",
      account: "/pf/conta",
      card: "/pf/cartao",
      forecast: "/pf/previsao",
      pending: "/pf/pendencias"
    }
  };
  var RATES_PAGE = "/config/taxas";
  var { pj, pf } = ROUTES;
  var PAGE_NAME = {
    [pj.overview]: "Geral",
    [pj.remittances]: "Remessas",
    [pj.imports]: "Notas Fiscais",
    [pj.expenses]: "Despesas",
    [pj.account]: "Conta",
    [pj.profits]: "Distribuição de Lucros",
    [pj.taxes]: "Impostos",
    [pj.comparison]: "Comparativo",
    [pj.pending]: "Pendências",
    [pf.overview]: "Geral",
    [pf.investmentAccount]: "Conta investimento",
    [pf.fixedIncome]: "Renda Fixa",
    [pf.tesouro]: "Tesouro Direto",
    [pf.fiis]: "Fundos Imobiliários",
    [pf.account]: "Conta",
    [pf.card]: "Cartão",
    [pf.forecast]: "Previsão",
    [pf.pending]: "Pendências"
  };
  var MOVED = {
    "/pj": pj.overview,
    "/pf": pf.overview,
    "/remessas": pj.remittances,
    "/importacoes": pj.imports,
    "/despesas": pj.expenses,
    "/conta": pj.account,
    "/lucros": pj.profits,
    "/impostos": pj.taxes,
    "/comparativo": pj.comparison,
    "/pendencias": pj.pending
  };

  // src/lib/coverage.ts
  var pad = (n) => String(n).padStart(2, "0");
  var localDay = (moment) => `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
  var createdDay = (created) => localDay(new Date(created.replace(" ", "T")));
  var importedOn = (rows) => createdDay(rows.reduce((last, r) => r.created > last ? r.created : last, ""));
  var monthsBetween = (first, last) => {
    const months = [];
    for (let m = first; m <= last; m = addMonths(m, 1)) months.push(m);
    return months;
  };
  function groupBy(rows, keyOf) {
    const groups = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const group = groups.get(keyOf(row));
      if (group) group.push(row);
      else groups.set(keyOf(row), [row]);
    }
    return groups;
  }
  function statementPeriods(rows, today) {
    if (!rows.length) return [];
    const byMonth = groupBy(rows, (r) => r.date.slice(0, 7));
    const first = rows[0].date;
    const latest = rows[rows.length - 1].date.slice(0, 7);
    const current2 = today.slice(0, 7);
    return monthsBetween(first.slice(0, 7), current2).map((month) => {
      const stored = byMonth.get(month) ?? [];
      const ended = () => latest > month || importedOn(stored) >= `${addMonths(month, 1)}-01`;
      const state = month === current2 ? "open" : !stored.length ? "missing" : ended() ? "complete" : "partial";
      return {
        month,
        state,
        whole: state === "complete" && (month > first.slice(0, 7) || first.slice(8, 10) === "01"),
        lastDay: stored.at(-1)?.date.slice(0, 10) ?? ""
      };
    });
  }
  function statementCover(rows) {
    const day = (date) => date.slice(0, 10);
    const first = day(rows[0]?.date ?? "");
    const last = day(rows.at(-1)?.date ?? "");
    const gaps = statementGaps(rows).map((g) => ({ from: day(g.from), to: day(g.to) }));
    const edges = /* @__PURE__ */ new Set([first, last, ...gaps.flatMap((g) => [g.from, g.to])]);
    const months = new Set(rows.map((r) => r.date.slice(0, 7)));
    return (date) => {
      const d = day(date);
      if (edges.has(d)) return "part";
      const stored = d > first && d < last && months.has(d.slice(0, 7));
      return stored && !gaps.some((g) => d > g.from && d < g.to) ? "full" : "none";
    };
  }
  function closingDate(month, { card_closing_day: closing, card_due_day: due }) {
    if (!closing || !due) return "";
    const at = closing >= due ? addMonths(month, -1) : month;
    const length = new Date(Number(at.slice(0, 4)), Number(at.slice(5, 7)), 0).getDate();
    return `${at}-${pad(Math.min(closing, length))}`;
  }
  function invoicePeriods(invoices, purchases, days, today) {
    if (!invoices.length) return [];
    const byInvoice = groupBy(purchases, (p) => p.invoice);
    const stored = new Map(invoices.map((i) => [i.month, byInvoice.get(i.id) ?? []]));
    const months = [...stored.keys()].sort();
    const latest = months[months.length - 1];
    const current2 = today.slice(0, 7);
    const next = addMonths(current2, 1);
    return monthsBetween(months[0], latest > next ? latest : next).flatMap((month) => {
      const rows = stored.get(month) ?? [];
      const closing = closingDate(month, days);
      const closed = closing ? closing < today : month < current2 || month === current2 && latest > month;
      let state;
      if (rows.length) state = !closed ? "open" : closing && importedOn(rows) <= closing ? "partial" : "complete";
      else if (closing ? closed : month <= current2) state = "missing";
      else return [];
      return [{ month, state, whole: state === "complete", lastDay: rows.reduce((d, r) => r.date > d ? r.date : d, "").slice(0, 10) }];
    });
  }
  var EXPORT_DAYS = 90;
  var dayMonth = (day) => fmtDate(day).slice(0, 5);
  var addDays = (day, count2) => new Date(Date.parse(day) + count2 * 864e5).toISOString().slice(0, 10);
  function statementAlerts(periods, today, side) {
    return periods.flatMap((p) => {
      if (p.state === "complete" || p.state === "open" && p.lastDay) return [];
      const alert = { key: `statement:${p.month}`, source: "statement", page: ROUTES[side].account, month: p.month, state: p.state, lastDay: p.lastDay };
      if (side === "pj" || p.state === "open") return [alert];
      const until = addDays(p.lastDay || `${p.month}-01`, EXPORT_DAYS);
      const lastUntil = addDays(`${addMonths(p.month, 1)}-01`, EXPORT_DAYS - 1);
      return [{ ...alert, download: until >= today ? until : lastUntil >= today ? "part" : "gone" }];
    });
  }
  function alertText({ source, month, state, lastDay }, today) {
    const name = (month.slice(0, 4) === today.slice(0, 4) ? MONTHS[Number(month.slice(5, 7)) - 1] : monthYear(month)).toLowerCase();
    if (source === "invoice") return `Fatura de ${name} ${state === "missing" ? "não importada" : "importada antes de fechar"}`;
    if (state === "partial") return `Extrato de ${name} só até ${dayMonth(lastDay)}`;
    return `Extrato de ${name} ${state === "open" ? "ainda " : ""}não importado`;
  }
  function alertDeadline({ download }) {
    if (!download) return "";
    if (download === "part") return "O banco só tem uma parte";
    if (download === "gone") return "O banco não exporta mais";
    return `Prazo para baixar: ${dayMonth(download)}`;
  }
  var alertImport = ({ page }) => `${page}?new=1`;
  var invoiceAlerts = (periods) => periods.flatMap(
    (p) => p.state === "missing" || p.state === "partial" ? [{ key: `invoice:${p.month}`, source: "invoice", page: ROUTES.pf.card, month: p.month, state: p.state, lastDay: p.lastDay }] : []
  );

  // src/lib/companyAccount.ts
  var MARK_LABEL = { none: "Não relacionar", personal: "Gasto pessoal" };
  var isMark = (link) => link === "none" || link === "personal";
  var companyParty = (description) => description.replace(/^(pix (enviado|recebido)|boleto pago|compra pre-pago visa)\s*-?\s*/i, "") || description;
  var companyKey = (t) => `${t.amount > 0 ? "in" : "out"}:${merchantKey(companyParty(t.description)).replace(/[^A-Z0-9 ]/g, "")}`;
  var KIND_LABEL = {
    imports: "Notas Fiscais",
    expenses: "Despesas",
    profit_distributions: "Distribuição de Lucros"
  };
  function companyRecords(imports, expenses, profits, platformName) {
    const make = (kind, id, day, label, ...amounts) => {
      const date = day.slice(0, 10);
      return { key: `${kind}:${id}`, kind, date, wholeMonth: date.endsWith("-01"), label, amounts };
    };
    return [
      ...imports.map((i) => make("imports", i.id, i.convert_day, `Nota ${platformName(i.platform)}`.trim(), i.amount_brl)),
      ...expenses.filter((e) => !expenseIsUsd(e)).map((e) => ({
        ...make("expenses", e.id, e.date, expenseLabel(e), -e.amount),
        name: expenseName(e),
        tax: isTaxExpense(e),
        elsewhere: !!e.paid_elsewhere
      })),
      ...profits.map(
        (p) => isPersonalDistribution(p) ? { ...make("profit_distributions", p.id, p.month, "Distribuição · gastos pessoais", -p.amount), personal: true } : make("profit_distributions", p.id, p.month, "Distribuição de lucros", -p.amount, -(p.amount - (p.irrf ?? 0)))
      )
    ];
  }
  var monthOf = (r) => r.date.slice(0, 7);
  var DAY = 864e5;
  var MAX_DAYS = 10;
  var NEAR = 0.05;
  var MAX_PARTS = 12;
  var parsedDays = /* @__PURE__ */ new Map();
  function timeOf(date) {
    const day = date.slice(0, 10);
    let time = parsedDays.get(day);
    if (time === void 0) parsedDays.set(day, time = Date.parse(day));
    return time;
  }
  var daysApart = (a, b) => Math.abs(timeOf(a) - timeOf(b)) / DAY;
  function distance(t, r) {
    if (r.wholeMonth) return r.date.slice(0, 7) === t.date.slice(0, 7) ? MAX_DAYS : null;
    const days = daysApart(t.date, r.date);
    return days <= MAX_DAYS ? days : null;
  }
  var words = (text) => new Set(
    merchantKey(text.replace(/minist[eé]rio da fazenda/i, "DARF")).split(/[^A-Z0-9]+/).filter((w) => w.length >= 4)
  );
  var sameName = (t, r) => {
    const name = words(r.name ?? r.label);
    return [...words(t.description)].some((w) => name.has(w));
  };
  var isTaxPayment = (t) => t.amount < 0 && /MINISTERIO DA FAZENDA|RECEITA FEDERAL|\b(DARF|IRPJ|CSLL)\b/.test(merchantKey(t.description));
  function partsOf(target, items2, limit, from = 0) {
    if (target === 0) return [];
    if (limit === 0) return null;
    for (let i = from; i < items2.length; i++) {
      const rest = target - cents(items2[i].amount);
      if (rest > 0) continue;
      const found = partsOf(rest, items2, limit - 1, i + 1);
      if (found) return [items2[i], ...found];
    }
    return null;
  }
  var PRO_LABORE = "Pró-labore";
  function matchCompany(transactions, records, marks = /* @__PURE__ */ new Map()) {
    const byKey = new Map(records.map((r) => [r.key, r]));
    const tied = /* @__PURE__ */ new Map();
    const used = /* @__PURE__ */ new Set();
    const tie = (t, r) => {
      tied.set(t.id, r);
      used.add(r.key);
    };
    for (const t of transactions) {
      const chosen = t.link ? byKey.get(t.link) : void 0;
      if (chosen) tie(t, chosen);
    }
    const open = () => transactions.filter((t) => !tied.has(t.id) && !isMark(t.link));
    const pair2 = (score) => {
      const free = /* @__PURE__ */ new Map();
      records.forEach((r, nth) => {
        if (used.has(r.key) || r.personal || r.elsewhere) return;
        const month = free.get(monthOf(r)) ?? [];
        free.set(monthOf(r), month);
        month.push({ r, nth });
      });
      open().flatMap((t) => {
        const month = t.date.slice(0, 7);
        return [addMonths(month, -1), month, addMonths(month, 1)].flatMap((m) => free.get(m) ?? []).flatMap(({ r, nth }) => {
          const s = score(t, r);
          return s === null ? [] : [{ t, r, nth, s }];
        }).sort((a, b) => a.nth - b.nth);
      }).sort((a, b) => a.s - b.s).forEach(({ t, r }) => {
        if (!tied.has(t.id) && !used.has(r.key)) tie(t, r);
      });
    };
    pair2((t, r) => {
      const off = Math.min(...r.amounts.map((a) => Math.abs(cents(a) - cents(t.amount))));
      if (off > 1 || off > 0 && !(r.tax && isTaxPayment(t))) return null;
      const sameMonth = r.kind === "expenses" && r.date.slice(0, 7) === t.date.slice(0, 7);
      const days = distance(t, r) ?? (sameMonth ? daysApart(t.date, r.date) : null);
      if (days === null) return null;
      return days + (sameName(t, r) ? 0 : 100) + off * 1e3;
    });
    pair2((t, r) => {
      const [amount] = r.amounts;
      if (r.kind !== "expenses" || !(Math.abs(t.amount - amount) <= Math.abs(amount) * NEAR)) return null;
      const days = distance(t, r);
      return days !== null && sameName(t, r) ? days : null;
    });
    for (const r of records) {
      const distribution = r.kind === "profit_distributions" && r.wholeMonth;
      if (used.has(r.key) || r.personal || r.elsewhere || !(distribution || r.kind === "expenses")) continue;
      const month = open().filter(
        (t) => t.amount < 0 && t.date.startsWith(r.date.slice(0, 7)) && !(distribution && isTaxPayment(t))
      );
      if (distribution && month.length > MAX_PARTS) continue;
      const parts = r.amounts.map((a) => partsOf(cents(a), month, distribution ? MAX_PARTS : 2)).find((p) => p?.length);
      parts?.forEach((t) => tie(t, r));
    }
    const refunded = /* @__PURE__ */ new Set();
    for (const back of open().filter((t) => t.amount > 0)) {
      const out = open().filter((t) => !refunded.has(t.id) && cents(t.amount) === -cents(back.amount) && daysApart(t.date, back.date) <= MAX_DAYS).sort((a, b) => daysApart(a.date, back.date) - daysApart(b.date, back.date))[0];
      if (out) refunded.add(out.id).add(back.id);
    }
    const markOf = (t) => {
      if (tied.has(t.id) || refunded.has(t.id)) return void 0;
      return isMark(t.link) ? t.link : marks.get(companyKey(t));
    };
    for (const t of transactions) {
      if (t.amount >= 0 || markOf(t) !== "personal") continue;
      const [own, ...rest] = records.filter((r) => r.personal && monthOf(r) === t.date.slice(0, 7));
      if (!own) continue;
      tie(t, own);
      rest.forEach((r) => used.add(r.key));
    }
    const paid = /* @__PURE__ */ new Map();
    for (const t of transactions) {
      const r = tied.get(t.id);
      if (r) paid.set(r.key, (paid.get(r.key) ?? 0) + cents(t.amount));
    }
    const differenceOf = (r) => {
      if (r.personal) return 0;
      const all = r.amounts.map((a) => paid.get(r.key) - cents(a)).sort((a, b) => Math.abs(a) - Math.abs(b));
      return all[0] / 100;
    };
    const withProLabore = /* @__PURE__ */ new Set();
    for (const r of records) {
      if (r.kind !== "profit_distributions" || r.personal || !paid.has(r.key)) continue;
      const extra = cents(differenceOf(r));
      const salary = records.find(
        (e) => e.kind === "expenses" && !used.has(e.key) && !e.elsewhere && (e.name ?? e.label) === PRO_LABORE && e.date.slice(0, 7) === r.date.slice(0, 7) && cents(e.amounts[0]) === extra
      );
      if (!salary) continue;
      used.add(salary.key);
      withProLabore.add(r.key);
    }
    const matches = transactions.map((transaction) => {
      const found = tied.get(transaction.id);
      const settled = !!found && withProLabore.has(found.key);
      const record = settled ? { ...found, label: `${found.label} + pró-labore` } : found;
      return {
        transaction,
        record,
        mark: markOf(transaction),
        refunded: refunded.has(transaction.id),
        difference: record && !settled ? differenceOf(record) : 0
      };
    });
    const first = transactions[0]?.date.slice(0, 10) ?? "";
    const last = transactions.at(-1)?.date.slice(0, 10) ?? "";
    const covered = (r) => r.wholeMonth ? r.date.slice(0, 7) >= first.slice(0, 7) && r.date <= last : r.date >= first && r.date <= last;
    const missing = records.filter((r) => !used.has(r.key) && !r.elsewhere && !!first && covered(r));
    return { matches, missing };
  }
  function relateCompany(stored) {
    const records = companyRecords(stored.imports, paidExpenses(stored.expenses), stored.profits, stored.platformName);
    const marks = new Map(stored.rules.map((r) => [r.party, r.mark]));
    return { records, ...matchCompany(stored.transactions, records, marks) };
  }
  var recordDate = (r) => r.wholeMonth ? monthYear(r.date) : fmtDate(r.date);
  function personalMonths({ matches, missing }, records) {
    const months = /* @__PURE__ */ new Map();
    const entry = (month) => {
      const found = months.get(month) ?? { count: 0, amount: 0, registered: 0 };
      months.set(month, found);
      return found;
    };
    for (const { transaction: t, record, mark } of matches) {
      if (!record?.personal && !(mark === "personal" && t.amount < 0)) continue;
      const month = entry(record ? monthOf(record) : t.date.slice(0, 7));
      month.count += 1;
      month.amount -= cents(t.amount);
    }
    for (const r of records) {
      if (r.personal && (months.has(monthOf(r)) || missing.includes(r))) entry(monthOf(r)).registered -= cents(r.amounts[0]);
    }
    return [...months].filter(([month, m]) => Number(month.slice(0, 4)) < IRRF_START_YEAR && m.amount !== m.registered).sort(([a], [b]) => a.localeCompare(b)).map(([month, m]) => ({ month, count: m.count, amount: m.amount / 100, registered: m.registered / 100 }));
  }
  var RELATION_LABEL = {
    ...KIND_LABEL,
    personal: MARK_LABEL.personal,
    none: MARK_LABEL.none,
    refunded: "Estornado",
    unregistered: "Sem registro",
    difference: "Com diferença"
  };
  function problemOf(m) {
    if (m.mark || m.refunded) return "";
    if (!m.record) return "unregistered";
    return m.difference ? "difference" : "";
  }
  var pendingMatches = (matches, period = "") => matches.filter((m) => m.transaction.date.startsWith(period) && problemOf(m));
  var absentRecords = (missing, period = "") => missing.filter((r) => r.date.startsWith(period));
  var paidExpenses = (expenses) => expenses.filter(expensePaid);

  // src/lib/taxes.ts
  function irrfByMonth(year, distributions = []) {
    if (year < IRRF_START_YEAR) return [];
    const byMonth = /* @__PURE__ */ new Map();
    for (const d of distributions) {
      if (d.month.slice(0, 4) !== String(year)) continue;
      const ym = d.month.slice(0, 7);
      const acc = byMonth.get(ym) ?? { amount: 0, irrf: 0 };
      byMonth.set(ym, { amount: acc.amount + d.amount, irrf: acc.irrf + (d.irrf ?? 0) });
    }
    return [...byMonth.entries()].map(([ym, v]) => ({ ym, ...v, due: irrfDueDate(ym) })).sort((a, b) => b.ym.localeCompare(a.ym));
  }
  function quarterDueDate(year, quarter) {
    const due = new Date(Date.UTC(year, quarter * 3 + 1, 0));
    while (due.getUTCDay() % 6 === 0) due.setUTCDate(due.getUTCDate() - 1);
    return due.toISOString().slice(0, 10);
  }
  var quarterKey = (year, quarter) => `${year}-${quarter}`;
  var quarterOf = (day) => quarterKey(Number(day.slice(0, 4)), Math.ceil(Number(day.slice(5, 7)) / 3));
  function liveRevenue(imports) {
    const revenue = /* @__PURE__ */ new Map();
    for (const i of imports) {
      const key = quarterOf(i.convert_day);
      revenue.set(key, (revenue.get(key) ?? 0) + i.amount_brl);
    }
    return new Map([...revenue].map(([key, amount]) => [key, cents(amount)]));
  }
  var MIN_DARF = 10;
  var MAX_EARLY = 10;
  function expectedOf(tax, f) {
    const amounts = [tax === "IRPJ" ? f.irpj + f.irpj_adicional : f.csll];
    if (tax === "IRPJ" && f.base_irpj && f.base_csll && f.base_csll > f.base_irpj) {
      amounts.push(f.irpj * f.base_csll / f.base_irpj + f.irpj_adicional);
    }
    return amounts.map((a) => cents(a) / 100).filter((a) => a > 0);
  }
  var LEAST_SHARE = 0.01;
  function assessedDarfs({ taxes, imports, profits }, today, forecast) {
    const stored = new Map(taxes.map((t) => [quarterKey(t.year, t.quarter), t]));
    const live = liveRevenue(imports);
    const quarters = [.../* @__PURE__ */ new Set([...stored.keys(), ...live.keys()])].flatMap((key) => {
      const [year, quarter] = key.split("-").map(Number);
      const snapshot = stored.get(key);
      const due = quarterDueDate(year, quarter);
      const first = `${due.slice(0, 7)}-01`;
      if (first > today || !(snapshot || live.get(key) > 0)) return [];
      const open = due >= today && forecast?.year === year ? forecast.quarters.find((q) => q.quarter === quarter) : void 0;
      const figures = snapshot?.locked ? snapshot : open ?? snapshot;
      const isKnown = !!snapshot?.locked || !!open;
      const expected = { IRPJ: figures ? expectedOf("IRPJ", figures) : [], CSLL: figures ? expectedOf("CSLL", figures) : [] };
      return ["IRPJ", "CSLL"].filter((tax) => !isKnown || (expected[tax][0] ?? 0) >= MIN_DARF).map((tax) => ({
        key: `${key}:${tax}`,
        tax,
        year,
        quarter,
        label: `${tax} T${quarter} de ${year}`,
        due,
        amount: isKnown ? expected[tax][0] : void 0,
        expected: expected[tax],
        least: (live.get(key) ?? 0) / 100 * LEAST_SHARE,
        from: addDays(first, -MAX_EARLY),
        next: addDays(`${addMonths(due.slice(0, 7), 3)}-01`, -MAX_EARLY),
        state: "open"
      }));
    });
    const years = [...new Set(profits.map((p) => Number(p.month.slice(0, 4))))];
    const months = years.flatMap((year) => irrfByMonth(year, profits)).filter((m) => m.irrf >= MIN_DARF);
    return [
      ...quarters,
      ...months.map((m) => ({
        key: `${m.ym}:IRRF`,
        tax: "IRRF",
        year: Number(m.ym.slice(0, 4)),
        label: `IRRF ${monthYear(m.ym)}`,
        due: m.due,
        amount: cents(m.irrf) / 100,
        expected: [cents(m.irrf) / 100],
        least: 0,
        from: `${m.ym}-01`,
        next: `${addMonths(m.ym, 2)}-01`,
        state: "open"
      }))
    ].sort((a, b) => a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
  }
  var OTHER_TAX = /\b(INSS|GPS|FGTS|IRPF|ISS|IPTU|IPVA|TFE|DCTFWEB|PIS|COFINS|PREVIDENCIA|PREVIDENCIARI[OA]S?)\b/;
  var IRRF_NAME = /\bIRRF\b|\b(DARF|COD|CODIGO|RECEITA)\W{0,3}1841\b(?![.,]?\d)/;
  function taxNamed(text) {
    const named = ["IRPJ", "CSLL"].filter((tax) => new RegExp(`\\b${tax}\\b`).test(text));
    if (IRRF_NAME.test(text)) return named.length ? "" : "IRRF";
    if (named.length) return named.length === 1 ? named[0] : "";
    return OTHER_TAX.test(text) ? "other" : "";
  }
  var COMPLEMENT = /\bCOMPL(EM\w*)?\b/;
  var NOTED_COMPLEMENT = /\b(IRPJ|CSLL|IRRF)\W{1,3}COMPL(EM\w*)?\b|\bCOMPL(EM\w*)?\W{1,3}((DO|DA|DE|DARF)\W+)*(IRPJ|CSLL|IRRF)\b/;
  var OF_ANOTHER = /\b(FALT\w*|SEM|COM|MAIS|MENOS|INCLU\w*|JUNTO|DEPOIS|ANTES|SEPARAD\w*|FICA\w*|VEM|VAI|SAI|SERA|VENCE\w*|PENDENTE|PAGAR|NAO|JA|OUTR\w*|AGUARD\w*)\b|\b(IRPJ|CSLL|IRRF)\W+(E\W+)?(IRPJ|CSLL|IRRF)\b/;
  var isNotedComplement = (notes) => NOTED_COMPLEMENT.test(notes) && !OF_ANOTHER.test(notes);
  var describe = (name, notes = "") => ({
    tax: taxNamed(merchantKey(`${name} ${notes}`)),
    complement: COMPLEMENT.test(merchantKey(name)) || isNotedComplement(merchantKey(notes)),
    mixed: OTHER_TAX.test(merchantKey(name))
  });
  function taxPayments(expenses, matches) {
    const taxes = expenses.filter((e) => !expenseIsUsd(e)).map((e) => ({ e, named: describe([e.payee, e.category].filter(Boolean).join(" "), e.notes) })).filter(({ e, named: { tax } }) => isTaxExpense(e) || tax && tax !== "other");
    const registered = new Set(taxes.map(({ e }) => `expenses:${e.id}`));
    return [
      ...taxes.map(({ e, named }) => ({ ...named, date: e.date.slice(0, 10), amount: e.amount, scheduled: !expensePaid(e), listed: !!e.scheduled })),
      ...matches.filter((m) => isTaxPayment(m.transaction) && !m.refunded && !registered.has(m.record?.key ?? "")).map(({ transaction: t }) => ({
        ...describe(t.description),
        date: t.date.slice(0, 10),
        amount: -t.amount,
        scheduled: false,
        listed: false
      }))
    ];
  }
  var MAX_LATE = 365;
  var NAMED = 2.5;
  var LEAST = 0.5;
  var MOST = 1.5;
  var NEAR2 = 0.05;
  var PUNCTUAL = 5;
  var MAX_PARTS2 = 3;
  var MIN_PART = 1e3;
  function settleDarfs(darfs, payments, today) {
    const result = new Map(darfs.map((d) => [d.key, d]));
    const isOpen = (d) => result.get(d.key).state === "open";
    const inTime = (d, p, late = false) => late ? p.date >= d.next && p.date <= addDays(d.due, MAX_LATE) : p.date >= d.from && p.date < d.next;
    const offBy = (amount, expected) => Math.min(...expected.map((e) => Math.abs(amount / e - 1)));
    const isNear = (p, d) => offBy(p.amount, d.expected) <= NEAR2;
    const pastDue = darfs.filter((d) => isOverdue(d.due, today));
    const notDue = darfs.filter((d) => !isOverdue(d.due, today) && d.expected.length);
    const ofQuarter = darfs.filter((d) => d.quarter);
    const ownOf = (p) => ofQuarter.find((d) => d.tax === p.tax && inTime(d, p) && p.date <= d.due && !p.complement);
    const twinOf = (d) => ofQuarter.find((o) => o.due === d.due && o.tax !== d.tax);
    const isSwapped = (p) => {
      const own = ownOf(p);
      const twin = own && twinOf(own);
      return !!twin && !isNear(p, own) && isNear(p, twin) && !payments.some((q) => ownOf(q) === twin && isNear(q, twin));
    };
    const taxOf = (p) => {
      const own = ownOf(p);
      const twin = own && twinOf(own);
      if (!twin || isNear(p, own)) return p.tax;
      return isSwapped(p) || payments.some((q) => q.date === p.date && ownOf(q) === twin && isSwapped(q)) ? twin.tax : p.tax;
    };
    const isLate = (p) => darfs.some((d) => d.tax === p.tax && inTime(d, p) && p.date > d.due);
    const free = new Set(
      payments.filter((p) => p.tax !== "other").map((p) => ({ ...p, tax: taxOf(p), complement: p.complement || p.mixed && isLate(p) }))
    );
    const whole = () => [...free].filter((p) => !p.complement);
    const takenBy = /* @__PURE__ */ new Map();
    const settle2 = (d, by, paid) => {
      by.forEach((p) => free.delete(p));
      takenBy.set(d.key, by.length === 1 && paid !== void 0 ? by[0] : void 0);
      result.set(d.key, { ...d, state: "settled", paid, scheduled: by.some((p) => p.scheduled), listed: by.some((p) => p.listed) });
    };
    const isExactly = (p, amount) => Math.abs(cents(p.amount) - cents(amount)) <= 1;
    const isOfNext = (p, amount) => !isExactly(p, amount) && notDue.some((d) => inTime(d, p) && (!p.tax || p.tax === d.tax) && isExactly(p, d.expected[0]));
    const closest = (group, late = () => false) => {
      const early = group === notDue;
      const pairs = [...groupBy(group.filter((d) => d.quarter), (d) => d.due).values()].filter((of) => of.length === 2);
      const candidates = [...group.map((d) => [d]), ...pairs].flatMap((of) => {
        if (of.some((d) => !d.expected.length)) return [];
        const forecast = of.reduce((sum2, d) => sum2 + d.expected[0], 0);
        const full = of.reduce((sum2, d) => sum2 + d.expected.at(-1), 0);
        const [{ tax, due }] = of;
        return whole().flatMap((p) => {
          const isLater = late(of[0], p) && inTime(of[0], p, true);
          if (!(isLater || inTime(of[0], p)) || !early && isOfNext(p, forecast)) return [];
          const off = offBy(p.amount, [forecast, full]);
          const isNamed = of.length === 1 && p.tax === tax;
          if (of.length === 1 ? p.tax && !isNamed : p.tax === "IRRF") return [];
          if (early && !isNamed && off > NEAR2) return [];
          const least = isLater || of.length === 2 ? 1 - NEAR2 : isNamed ? 1 / NAMED : LEAST;
          const most = isNamed ? NAMED * forecast : Math.min(MOST * full, NAMED * forecast);
          if (p.amount < least * forecast || p.amount > most) return [];
          return [{ of, p, off: off + (isLater ? NEAR2 : 0) + (of.length === 1 ? 0 : NEAR2), days: daysApart(p.date, due) }];
        });
      });
      for (const { of, p } of candidates.sort((a, b) => a.off - b.off || a.days - b.days)) {
        if (free.has(p) && of.every(isOpen)) of.forEach((d) => settle2(d, [p], of.length === 1 ? p.amount : void 0));
      }
      const single = candidates.filter((c) => c.of.length === 1).map(({ of: [d], p }) => ({ d, p }));
      for (const { d, p } of single) {
        if (!isOpen(d)) continue;
        const holder = single.find((c) => c.p === p && c.d !== d && takenBy.get(c.d.key) === p);
        const instead = holder && single.find((c) => c.d === holder.d && free.has(c.p));
        if (!holder || !instead) continue;
        settle2(holder.d, [instead.p], instead.p.amount);
        settle2(d, [p], p.amount);
      }
    };
    const inParts = (group) => {
      for (const d of group.filter((d2) => isOpen(d2) && d2.expected.length)) {
        const items2 = whole().filter((p) => inTime(d, p) && (p.tax === d.tax || !p.tax && p.amount >= MIN_PART));
        let best;
        const add = (parts, from) => {
          const sum2 = parts.reduce((s, p) => s + cents(p.amount), 0) / 100;
          const off = offBy(sum2, d.expected);
          if (parts.length > 1 && off <= NEAR2 && off < (best?.off ?? Infinity)) best = { parts, sum: sum2, off };
          if (parts.length < MAX_PARTS2) for (let i = from; i < items2.length; i++) add([...parts, items2[i]], i + 1);
        };
        add([], 0);
        if (best) settle2(d, best.parts, best.sum);
      }
    };
    const isPunctual = (p) => darfs.some((d) => (!p.tax || p.tax === d.tax) && p.date <= d.due && p.date >= addDays(d.due, -PUNCTUAL));
    closest(pastDue, (d, p) => d.due >= addDays(today, -CHECKED_DAYS) && !isPunctual(p));
    inParts(pastDue);
    closest(pastDue, () => true);
    for (const pair2 of groupBy(pastDue.filter((d) => !d.expected.length), (d) => d.due).values()) {
      const left = whole().filter((p) => inTime(pair2[0], p) && p.amount >= pair2[0].least);
      for (const d of pair2) {
        const by = left.filter((p) => !p.tax || p.tax === d.tax);
        if (by.length) settle2(d, by, by.length === 1 && by[0].tax ? by[0].amount : void 0);
      }
    }
    closest(notDue);
    inParts(notDue);
    for (const p of [...free].filter((p2) => p2.tax && !p2.scheduled)) {
      const of = darfs.filter((d2) => d2.tax === p.tax && (p.complement ? d2.due <= p.date : inTime(d2, p))).at(-1);
      const d = of && result.get(of.key);
      if (d?.paid !== void 0) result.set(d.key, { ...d, paid: (cents(d.paid) + cents(p.amount)) / 100 });
    }
    return darfs.map((d) => result.get(d.key));
  }
  var companyDarfs = (data, matches, today, forecast) => settleDarfs(assessedDarfs(data, today, forecast), taxPayments(data.expenses, matches), today);
  var CHECKED_DAYS = 365;
  var darfOverdue = (d, today) => d.state === "open" && isOverdue(d.due, today) && d.due >= addDays(today, -CHECKED_DAYS);
  var BANK_DELAY = 1;
  var MAX_WAIT = 15;
  function awaitsStatement(d, transactions, today) {
    const last = transactions.at(-1);
    if (!last || today > addDays(d.due, MAX_WAIT)) return false;
    const nextMonth = `${addMonths(last.date.slice(0, 7), 1)}-01`;
    const until = createdDay(last.created) >= nextMonth ? addDays(nextMonth, -1) : last.date.slice(0, 10);
    return until < addDays(d.due, BANK_DELAY);
  }
  function taxProblems({ taxes, imports, transactions }, darfs, today) {
    const live = liveRevenue(imports);
    const quarters = taxes.flatMap((t) => {
      const item = `quarter:${quarterKey(t.year, t.quarter)}`;
      const line = { item, year: t.year, label: `T${t.quarter} de ${t.year}` };
      if (!t.locked) return [{ ...line, kind: "Destravado" }];
      const now = live.get(quarterKey(t.year, t.quarter)) ?? 0;
      const change = now - cents(t.revenue);
      if (!change) return [];
      return [{ ...line, kind: "Receita mudou", amount: change / 100, revenue: { locked: t.revenue, live: now / 100 } }];
    });
    return [
      ...darfs.filter((d) => darfOverdue(d, today) && !awaitsStatement(d, transactions, today)).map((d) => ({ item: `darf:${d.key}`, kind: "Sem pagamento", year: d.year, label: d.label, due: d.due, amount: d.amount })),
      ...quarters
    ];
  }
  var forecastYear = (today) => Number(today.slice(0, 4)) - (today.slice(5, 7) === "01" ? 1 : 0);
  function checkDarfs(data, today, forecast) {
    const { matches } = relateCompany({ ...data, platformName: () => "" });
    const darfs = companyDarfs(data, matches, today, forecast);
    return { darfs, problems: taxProblems(data, darfs, today) };
  }

  // src/lib/bills.ts
  function monthBills({ services, expenses }, { darfs, problems }, month, today) {
    return [
      ...duePayments(services, expenses, month, today).map((d) => ({
        ...d,
        key: d.service ? `service:${d.service.id}` : `expense:${d.expense.id}`
      })),
      ...darfs.filter((d) => d.due.startsWith(month) && !d.listed).map((darf) => {
        const key = `darf:${darf.key}`;
        return { key, date: darf.due, paid: darf.state === "settled", overdue: problems.some((p) => p.item === key), darf };
      })
    ];
  }
  var BILL_NOTICE_DAYS = [0, 3];
  function billsToAnnounce(data, today, forecast) {
    const checked = checkDarfs(data, today, forecast);
    return BILL_NOTICE_DAYS.flatMap((days) => {
      const date = addDays(today, days);
      return monthBills(data, checked, date.slice(0, 7), today).filter((b) => b.date === date && !b.paid && (b.service ?? b.expense)?.payment_type !== "auto").map(({ key }) => ({ key, date, days }));
    });
  }

  // src/lib/links.ts
  var NO_ASSET = "none";
  var TAX_DAYS = 7;
  var isTrade = (t) => brokerKind(t) === FUND_NOTES || /\bCOMPRA/i.test(t.description);
  var looksBought = (t) => isTrade(t) || t.amount < 0 && [TESOURO, FIXED_INCOME].includes(brokerKind(t));
  var creditsOf = (id, broker) => broker.filter((t) => t.link === id && t.amount > 0 && !isTrade(t));
  var isTaxOf = (t, credits) => t.amount < 0 && !isTrade(t) && credits.some((c) => {
    const days = dayOf(t.date) - dayOf(c.date);
    return days >= 0 && days <= TAX_DAYS && cents(-t.amount) < cents(c.amount);
  });
  function answersOf(broker, { titles, fiis }) {
    const credits = new Map(titles.map((i) => [i.id, creditsOf(i.id, broker)]));
    const funds = new Set(fiis.map((f) => f.id));
    const counts = (t, link) => {
      if (link === NO_ASSET) return true;
      if (funds.has(link)) return !looksBought(t);
      const paid = credits.get(link);
      return !!paid && (!looksBought(t) || isTaxOf(t, paid));
    };
    return new Map(broker.flatMap((t) => t.link && counts(t, t.link) ? [[t.id, t.link]] : []));
  }

  // src/lib/fiis.ts
  var tickerKey = (ticker) => ticker.trim().toUpperCase();
  function readDividends(broker, fiis) {
    const registered = new Set(fiis.map((f) => tickerKey(f.ticker)));
    const tickers = new Map(fiis.map((f) => [f.id, tickerKey(f.ticker)]));
    let paid = [];
    const reversed = [];
    const undone = [];
    for (const t of broker) {
      const { id, date, amount, description, link } = t;
      if (link) {
        const ticker = tickers.get(link);
        if (ticker !== void 0 && cents(amount) && !looksBought(t)) paid.push({ id, ticker, date, amount });
        continue;
      }
      const income = fundIncome(description);
      if (!income || !(income.sure || registered.has(income.ticker))) continue;
      const line = { id, ticker: income.ticker, date, amount };
      if (amount < 0) reversed.push(line);
      else if (amount > 0) paid.push(line);
    }
    for (const r of reversed) {
      const payment = paid.filter((d) => d.ticker === r.ticker && cents(d.amount) === -cents(r.amount) && dayOf(d.date) <= dayOf(r.date)).at(-1);
      if (!payment) continue;
      paid = paid.filter((d) => d !== payment);
      undone.push(payment.id, r.id);
    }
    return { paid, undone };
  }
  var holdingCost = (fii) => fii.quantity * fii.average_price;
  var PRICE_DAYS = 30;
  var oldPrices = (fiis, today) => fiis.filter(
    ({ quantity, current_price, quoted_at }) => quantity > 0 && (!(current_price > 0) || !quoted_at || dayOf(today) - dayOf(quoted_at) > PRICE_DAYS)
  );

  // src/lib/numberFormat.ts
  var KEY = "number_format";
  function load() {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === "comma" || saved === "dot") return saved;
    } catch {
    }
    return "comma";
  }
  var current = load();
  var getNumberFormat = () => current;

  // src/lib/invest.ts
  var DEFAULT_CDI = 13.9;
  var isTesouro = (inv) => inv.kind === "tesouro";
  var isTaxed = (k) => k !== "lci_lca";
  var indexerOf = (inv) => inv.indexer || "cdi";
  var contractedRateOf = (inv) => inv.indexer ? inv.rate_pct ?? 0 : inv.cdi_pct ?? inv.rate_pct ?? 0;
  var fromPct = (v) => v / 100;
  var BUSINESS_DAYS_PER_YEAR = 252;
  var CALENDAR_DAYS_PER_YEAR = 365;
  var IR_BRACKETS = [
    { upTo: 180, rate: 0.225 },
    { upTo: 360, rate: 0.2 },
    { upTo: 720, rate: 0.175 },
    { upTo: Infinity, rate: 0.15 }
  ];
  var irRate = (calendarDays) => IR_BRACKETS.find((b) => calendarDays <= b.upTo).rate;
  var TESOURO_CUSTODY_RATE = 2e-3;
  var TESOURO_SELIC_CUSTODY_EXEMPT = 1e4;
  function tesouroCustody(amount, grossGain, indexer, calendarDays) {
    const average = amount + grossGain / 2;
    const base = indexer === "selic" ? Math.max(0, average - TESOURO_SELIC_CUSTODY_EXEMPT) : average;
    return base * TESOURO_CUSTODY_RATE * (calendarDays / CALENDAR_DAYS_PER_YEAR);
  }
  var dailyCdi = (cdiAnnualPct) => Math.pow(1 + fromPct(cdiAnnualPct), 1 / BUSINESS_DAYS_PER_YEAR) - 1;
  var growthFactor = (cdiAnnualPct, cdiPct, businessDays) => Math.pow(1 + dailyCdi(cdiAnnualPct) * fromPct(cdiPct), businessDays);
  var annualGrowthFactor = (annualPct, businessDays) => Math.pow(1 + fromPct(annualPct), businessDays / BUSINESS_DAYS_PER_YEAR);
  var businessDaysIn = (calendarDays) => Math.max(
    0,
    Math.round(calendarDays * BUSINESS_DAYS_PER_YEAR / CALENDAR_DAYS_PER_YEAR)
  );
  function yieldOf(amount, cdiAnnualPct, cdiPct, kind, calendarDays) {
    const businessDays = businessDaysIn(calendarDays);
    const grossGain = amount * (growthFactor(cdiAnnualPct, cdiPct, businessDays) - 1);
    return settle(amount, grossGain, kind, "cdi", cdiAnnualPct, calendarDays);
  }
  function settle(amount, grossGain, kind, indexer, cdiAnnualPct, calendarDays) {
    const businessDays = businessDaysIn(calendarDays);
    const custody = kind === "tesouro" ? tesouroCustody(amount, grossGain, indexer, calendarDays) : 0;
    const taxRate = isTaxed(kind) ? irRate(calendarDays) : 0;
    const tax = Math.max(0, grossGain - custody) * taxRate;
    const netGain = grossGain - custody - tax;
    const cdi100Gain = amount * (growthFactor(cdiAnnualPct, 100, businessDays) - 1);
    return {
      businessDays,
      grossGain,
      custody,
      taxRate,
      tax,
      net: amount + netGain,
      netGain,
      netCdiPct: cdi100Gain > 0 ? netGain / cdi100Gain * 100 : 0
    };
  }
  var RATE_KEYS = ["cdi", "ipca", "selic"];
  var storedRates = (s) => ({
    cdi: s?.cdi_rate || null,
    ipca: s?.ipca_rate_set ? s.ipca_rate ?? 0 : null,
    selic: s?.selic_rate_set ? s.selic_rate ?? 0 : null
  });
  var automaticRates = (s) => s?.rates_mode !== "manual";
  var isFetched = (key, s) => automaticRates(s) && !!s?.[`bcb_${key}_at`];
  var ratesOf = (s) => {
    const typed = storedRates(s);
    const inUse = (key) => isFetched(key, s) ? s[`bcb_${key}`] ?? 0 : typed[key];
    return { cdi: inUse("cdi") ?? DEFAULT_CDI, ipca: inUse("ipca"), selic: inUse("selic") };
  };
  var TYPED_DAYS = 90;
  var FETCHED_DAYS = 10;
  function oldSince(key, s, today) {
    const [since, limit] = automaticRates(s) ? [s?.[`bcb_${key}_at`] || s?.bcb_waiting_since, FETCHED_DAYS] : [s?.[`${key}_typed_at`], TYPED_DAYS];
    return since && daysBetween(parseDate(since), parseDate(today)) > limit ? since.slice(0, 10) : "";
  }
  function yieldFor(amount, inv, rates, calendarDays) {
    const indexer = indexerOf(inv);
    const rate = contractedRateOf(inv);
    if (indexer === "cdi") return yieldOf(amount, rates.cdi, rate, inv.kind, calendarDays);
    const reference = indexer === "ipca" ? rates.ipca : indexer === "selic" ? rates.selic : 0;
    if (reference === null) return null;
    const businessDays = businessDaysIn(calendarDays);
    const annualPct = indexer === "fixed" ? rate : ((1 + fromPct(reference)) * (1 + fromPct(rate)) - 1) * 100;
    const grossGain = amount * (annualGrowthFactor(annualPct, businessDays) - 1);
    return settle(amount, grossGain, inv.kind, indexer, rates.cdi, calendarDays);
  }
  var parseDate = (pb) => pb ? /* @__PURE__ */ new Date(`${pb.slice(0, 10)}T12:00:00`) : null;
  var maturityOf = (inv) => parseDate(inv.maturity);
  var daysBetween = (from, to) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 864e5));
  function positionOf(inv, rates, now = /* @__PURE__ */ new Date()) {
    const amount = inv.amount ?? 0;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    const applied = parseDate(inv.applied_at);
    const maturity = maturityOf(inv);
    const until = maturity && maturity < today ? maturity : today;
    const days = applied ? daysBetween(applied, until) : 0;
    const maturityDays = applied && maturity ? daysBetween(applied, maturity) : 0;
    const maturityYield = applied && maturity ? yieldFor(amount, inv, rates, maturityDays) : null;
    return {
      investment: inv,
      amount,
      days,
      today: yieldFor(amount, inv, rates, days),
      atMaturity: maturityYield ? { days: maturityDays, ...maturityYield } : null,
      daysUntilMaturity: maturity ? daysBetween(today, maturity) : null,
      matured: !!maturity && maturity < today,
      pending: !applied || applied > today
    };
  }

  // src/lib/assets.ts
  var assetDifferences = (matches) => matches.filter((m) => m.status !== "ok" && m.status !== "unknown");
  var assetNote = (m) => {
    if (m.status === "not-in-statement") return "Não está no extrato";
    if (m.status === "different") return "Diferença";
    if (m.group === "Tesouro Direto" || m.group === "Renda Fixa") return `Não está em ${m.group}`;
    return "Não está em Fundos Imobiliários";
  };
  var MATCH_DAYS = 5;
  var FEES = 1e-3;
  var sum = (list2) => list2.reduce((total, s) => total + s.amount, 0);
  var ids = (list2) => list2.flatMap((s) => s.id ?? []);
  var near = (a, b) => !a || !b || Math.abs(dayOf(a) - dayOf(b)) <= MATCH_DAYS;
  function pair(group, bought, records, options) {
    const same = (a, b) => Math.abs(cents(a) - cents(b)) <= Math.round(cents(b) * options.tolerance);
    const matches = [];
    let purchases = [...bought];
    let left = [];
    for (const r of records) {
      const p = purchases.find((x) => same(x.amount, r.amount) && near(x.date, r.date));
      if (!p) {
        left.push(r);
        continue;
      }
      purchases = purchases.filter((x) => x !== p);
      matches.push({ group, name: r.name, date: p.date, statement: p.amount, registered: r.amount, status: "ok", lines: ids([p]) });
    }
    left = left.filter((r) => {
      const parts = [];
      for (const p of purchases) {
        if (r.date && dayOf(p.date) < dayOf(r.date) - MATCH_DAYS) continue;
        parts.push(p);
        if (same(sum(parts), r.amount)) break;
      }
      if (parts.length < 2 || !same(sum(parts), r.amount)) return true;
      purchases = purchases.filter((p) => !parts.includes(p));
      matches.push({
        group,
        name: r.name,
        date: parts[parts.length - 1].date,
        statement: sum(parts),
        registered: r.amount,
        status: "ok",
        lines: ids(parts)
      });
      return false;
    });
    const older = left.filter((r) => r.date && dayOf(r.date) < dayOf(options.from));
    left = left.filter((r) => !older.includes(r));
    if (group === "Renda Fixa") {
      left = left.filter((r) => {
        const p = purchases.find((x) => r.date && near(x.date, r.date));
        if (!p) return true;
        purchases = purchases.filter((x) => x !== p);
        matches.push({ group, name: r.name, date: p.date, statement: p.amount, registered: r.amount, status: "different", lines: ids([p]) });
        return false;
      });
    } else if (purchases.length && left.length) {
      const statement = sum(purchases);
      const registered = sum(left);
      matches.push({
        group,
        name: left.map((r) => r.name).join(", "),
        date: purchases[purchases.length - 1].date,
        statement,
        registered,
        status: same(statement, registered) ? "ok" : options.sold ? "unknown" : "different",
        lines: ids(purchases)
      });
      return matches;
    }
    for (const p of purchases) {
      matches.push({
        group,
        name: p.name,
        date: p.date,
        statement: p.amount,
        registered: 0,
        status: options.sold ? "unknown" : "not-registered",
        lines: ids([p])
      });
    }
    for (const r of left) {
      const status = r.date ? "not-in-statement" : "unknown";
      matches.push({ group, name: r.name, date: r.date, statement: 0, registered: r.amount, status, lines: [] });
    }
    return matches;
  }
  var titleOf = (t) => t.description.split("|").pop().trim();
  function matchAssets(broker, assets) {
    const last = broker[broker.length - 1];
    if (!last) return [];
    const from = broker[0].date;
    const income = readDividends(broker, assets.fiis);
    const dividends = /* @__PURE__ */ new Set([...income.paid.map((d) => d.id), ...income.undone]);
    const answers = answersOf(broker, assets);
    const rows = (kind) => broker.filter((t) => brokerKind(t) === kind && !dividends.has(t.id) && !answers.has(t.id));
    const compare = (group, records, tolerance = 0) => {
      const all = rows(group);
      return pair(
        group,
        all.filter((t) => t.amount < 0).map((t) => ({ id: t.id, name: titleOf(t), date: t.date, amount: -t.amount })),
        [...records].sort((a, b) => a.date.localeCompare(b.date)),
        { tolerance, from, sold: group === "Bolsa" && broker.some((t) => brokerKind(t) === group && t.amount > 0) }
      );
    };
    const covered = (s) => !s.date || dayOf(s.date) <= dayOf(last.date);
    const titles = (tesouro) => assets.titles.filter((i) => isTesouro(i) === tesouro && (i.amount ?? 0) > 0).map((i) => ({ name: i.name, date: i.applied_at ?? "", amount: i.amount ?? 0 })).filter(covered);
    const registered = new Set(assets.fiis.map((f) => tickerKey(f.ticker)));
    const unknown = /* @__PURE__ */ new Map();
    for (const { id, ticker, date, amount } of income.paid) {
      if (registered.has(ticker)) continue;
      const known = unknown.get(ticker);
      const statement = (cents(known?.statement ?? 0) + cents(amount)) / 100;
      const lines = [...known?.lines ?? [], id];
      unknown.set(ticker, { group: "Rendimentos", name: ticker, date, statement, registered: 0, status: "not-registered", lines });
    }
    return [
      ...compare("Tesouro Direto", titles(true)),
      ...compare("Renda Fixa", titles(false)),
      ...compare(
        "Bolsa",
        assets.fiis.filter((f) => holdingCost(f) > 0).map((f) => ({ name: f.ticker, date: "", amount: holdingCost(f) })),
        FEES
      ),
      ...unknown.values()
    ];
  }

  // src/lib/origin.ts
  var QUESTION = "De qual ativo?";
  function lineOrigins(broker, { titles, fiis }, matches = matchAssets(broker, { titles, fiis })) {
    const answers = answersOf(broker, { titles, fiis });
    const { paid, undone } = readDividends(broker, fiis);
    const dividends = /* @__PURE__ */ new Set([...paid.map((d) => d.id), ...undone]);
    const inMatch = new Map(matches.flatMap((m) => m.lines.map((id) => [id, m.status])));
    const originOf = (t) => {
      const match = inMatch.get(t.id);
      if (answers.has(t.id)) return "answered";
      if (!cents(t.amount)) return "empty";
      if (match === "ok") return "purchase";
      if (match) return match === "unknown" ? "asked" : "listed";
      if (dividends.has(t.id)) return "dividend";
      return brokerKind(t) === TRANSFER ? "transfer" : "asked";
    };
    return new Map(broker.map((t) => [t.id, originOf(t)]));
  }
  function askedLines(broker, assets, matches) {
    const origins = lineOrigins(broker, assets, matches);
    return broker.filter((t) => origins.get(t.id) === "asked");
  }

  // src/lib/titles.ts
  var FULL = 7;
  var isoDay = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
  function businessDay(day) {
    const weekday = ((day + 4) % 7 + 7) % 7;
    return day + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
  }
  function titleStates(titles, broker, today) {
    const cover = statementCover(broker);
    const paid = (maturity) => {
      const due = businessDay(dayOf(maturity));
      return [due, businessDay(due + 1)].every((day) => cover(isoDay(day)) === "full");
    };
    return titles.map((investment) => {
      const credits = creditsOf(investment.id, broker);
      const taxes = broker.filter((t) => t.link === investment.id && isTaxOf(t, credits));
      const maturity = investment.maturity?.slice(0, 10) ?? "";
      const matured = !!maturity && maturity < today;
      const over = matured && paid(maturity);
      const full = credits.filter((t) => cents(t.amount) * 10 >= cents(investment.amount ?? 0) * FULL);
      const redemption = full.length || !over ? full : credits.filter((t) => t.date.slice(0, 10) >= maturity);
      const [largest] = [...redemption].sort((a, b) => b.amount - a.amount);
      const total = [...credits, ...taxes].reduce((sum2, t) => sum2 + cents(t.amount), 0);
      return {
        investment,
        state: largest || over ? "redeemed" : matured ? "waiting" : "held",
        credits,
        received: largest ? total / 100 : null,
        date: largest ? largest.date.slice(0, 10) : over ? maturity : ""
      };
    });
  }
  var heldTitles = (states) => states.filter((s) => s.state !== "redeemed").map((s) => s.investment);
  var NO_CREDIT = "Crédito não encontrado";
  var missingCredits = (states) => states.filter((s) => s.state === "redeemed" && s.received === null && !s.investment.credit_elsewhere);

  // src/lib/pending.ts
  var anchor = {
    personal: (m) => `personal:${m.month}`,
    gap: (g) => `gap:${g.to}`,
    bill: (b) => `bill:${b.month}`,
    profit: (p) => `profit:${p.date}:${cents(p.received)}`,
    transfer: (t) => `transfer:${t.date}:${cents(t.amount)}`,
    title: (inv) => `title:${inv.id}`,
    prices: () => "prices",
    asset: (m) => `asset:${m.group}:${m.name}:${m.date}:${cents(m.statement || m.registered)}`
  };
  var formEncode = (text) => encodeURIComponent(text.replace(/[\ud800-\udfff]/gu, "�")).replace(/[!'()~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%20/g, "+");
  function finish(side, lines) {
    const seen = /* @__PURE__ */ new Map();
    return lines.map(({ period, item, to, form, name, ...line }) => {
      const base = `${line.page}:${line.kind}:${period ?? ""}:${item}`;
      const nth = (seen.get(base) ?? 0) + 1;
      seen.set(base, nth);
      const query = `${period ? `p=${formEncode(period)}&` : ""}t=${formEncode(item)}`;
      return {
        ...line,
        key: nth > 1 ? `${base}#${nth}` : base,
        side,
        to: to ?? `${line.page}?${query}`,
        ...form && { opens: { form, item, ...period && { period }, ...name && { name } } }
      };
    });
  }
  var entries = (count2) => `${count2} ${count2 === 1 ? "lançamento" : "lançamentos"}`;
  var toImport = (alerts, today) => alerts.filter((a) => a.state !== "open" && a.download !== "gone").map((a) => ({
    page: a.page,
    kind: "Falta importar",
    label: alertText(a, today),
    detail: alertDeadline(a),
    period: a.month,
    item: a.key,
    to: alertImport(a)
  }));
  var gapLines = (rows, page) => statementGaps(rows).map((g) => ({
    page,
    kind: "Faltam lançamentos",
    label: `Entre ${fmtDate(g.from)} e ${fmtDate(g.to)}`,
    detail: "",
    amount: g.amount,
    item: anchor.gap(g)
  }));
  function unidentified(page, form, rows, keyOf, nameOf, dateOf, monthOf2) {
    const ordered = [...rows].sort((a, b) => monthOf2(a).localeCompare(monthOf2(b)) || dateOf(a).localeCompare(dateOf(b)));
    return [...groupBy(ordered, keyOf)].map(([name, group]) => {
      const last = group[group.length - 1];
      return {
        page,
        kind: "Não identificado",
        label: nameOf(last),
        detail: group.length > 1 ? entries(group.length) : fmtDate(dateOf(last)),
        amount: group.reduce((sum2, row) => sum2 + cents(row.amount), 0) / 100,
        period: monthOf2(last),
        item: last.id,
        form,
        name
      };
    });
  }
  function companyPending(data, today) {
    const overdue = overduePayments(data.services, data.expenses, today).map(({ date, service, expense }) => ({
      page: ROUTES.pj.expenses,
      kind: "Atrasada",
      label: expense ? expenseLabel(expense) : service.name,
      detail: fmtDate(date),
      amount: (expense ? expense.amount : service.default_amount) || void 0,
      usd: !!expense && expenseIsUsd(expense),
      late: true,
      period: date.slice(0, 7),
      item: (expense ?? service).id,
      form: "expense"
    }));
    const names = new Map(data.platforms.map((p) => [p.id, p.name]));
    const related = relateCompany({ ...data, platformName: (id) => names.get(id ?? "") ?? "" });
    const unmatched = pendingMatches(related.matches).map((m) => {
      const { id, date, description, amount } = m.transaction;
      const different = problemOf(m) === "difference";
      return {
        page: ROUTES.pj.account,
        kind: different ? "Diferença" : RELATION_LABEL.unregistered,
        label: companyParty(description),
        detail: fmtDate(date),
        amount: different ? m.difference : amount,
        period: date.slice(0, 7),
        item: id,
        form: "link"
      };
    });
    const absent = absentRecords(related.missing).map((r) => ({
      page: ROUTES.pj.account,
      kind: "Fora do extrato",
      label: r.label,
      detail: `${KIND_LABEL[r.kind]} · ${recordDate(r)}`,
      amount: r.amounts[0],
      period: r.date.slice(0, 7),
      item: r.key
    }));
    const personal = personalMonths(related, related.records).map((m) => ({
      page: ROUTES.pj.account,
      kind: m.registered ? "Atualizar distribuição" : "Adicionar distribuição",
      label: monthYear(m.month),
      detail: entries(m.count),
      amount: m.amount,
      period: m.month,
      item: anchor.personal(m)
    }));
    const irrf = irrfDivergences(data.profits).map(({ distribution: d, expected }) => ({
      page: ROUTES.pj.profits,
      kind: "IRRF fora da regra",
      label: "Distribuição de lucros",
      detail: fmtDate(d.month),
      amount: (cents(d.irrf ?? 0) - cents(expected)) / 100,
      period: d.month.slice(0, 7),
      item: d.id,
      form: "profit"
    }));
    const taxes = taxProblems(data, companyDarfs(data, related.matches, today), today).map((p) => ({
      page: ROUTES.pj.taxes,
      kind: p.kind,
      label: p.label,
      detail: p.due ? `Venceu em ${fmtDate(p.due)}` : p.kind === "Destravado" ? "Trave de novo" : "Confira a nota ou destrave e trave de novo",
      amount: p.amount,
      ...p.due && { late: true },
      period: String(p.year),
      item: p.item
    }));
    return finish("pj", [
      ...overdue,
      ...toImport(statementAlerts(statementPeriods(data.transactions, today), today, "pj"), today),
      ...personal,
      ...unmatched,
      ...absent,
      ...irrf,
      ...taxes
    ]);
  }
  function personalPending(data, today) {
    const settings = data.settings[0] ?? {};
    const statements = statementAlerts(statementPeriods(data.transactions, today), today, "pf");
    const invoices = invoiceAlerts(invoicePeriods(data.invoices, data.purchases, settings, today));
    const states = titleStates(data.investments, data.broker, today);
    return finish("pf", [
      ...toImport(statements, today),
      ...accountLines(data, settings),
      ...toImport(invoices, today),
      ...cardLines(data),
      ...brokerLines(data, states),
      ...titleLines(heldTitles(states), settings, today),
      ...priceLines(data.fiis, today)
    ]);
  }
  function brokerLines({ broker, investments: titles, fiis }, states) {
    const page = ROUTES.pf.investmentAccount;
    const matches = matchAssets(broker, { titles, fiis });
    return [
      ...gapLines(broker, page),
      ...assetDifferences(matches).map((m) => ({
        page,
        kind: assetNote(m),
        label: m.name,
        detail: [m.group, fmtDate(m.date)].filter(Boolean).join(" · "),
        amount: m.status === "different" ? (cents(m.statement) - cents(m.registered)) / 100 : m.statement || m.registered,
        item: anchor.asset(m)
      })),
      ...askedLines(broker, { titles, fiis }, matches).map((t) => ({
        page,
        kind: QUESTION,
        label: t.description,
        detail: fmtDate(t.date),
        amount: t.amount,
        item: t.id,
        form: "origin"
      })),
      ...missingCredits(states).map(({ investment, date }) => ({
        page,
        kind: NO_CREDIT,
        label: investment.name,
        detail: fmtDate(date),
        amount: investment.amount || void 0,
        item: anchor.title(investment)
      }))
    ];
  }
  function accountLines(data, settings) {
    const { transactions, profits, broker } = data;
    const page = ROUTES.pf.account;
    const rules = accountRuleMap(transactions, data.rules, profits);
    const of = (category) => transactions.filter((t) => accountCategoryOf(t, rules) === category);
    const covered = { from: transactions[0]?.date ?? "", to: transactions.at(-1)?.date ?? "" };
    const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
    const periodOf = (date) => months.has(date.slice(0, 7)) ? date.slice(0, 7) : date.slice(0, 4);
    const { bills: bills2, unmatched } = cardBills(transactions, data.invoices, data.purchases);
    const invoice = (b, kind, amount) => ({
      page,
      kind,
      label: `Fatura ${monthLabel(b.month)}`,
      detail: b.paidAt && `Paga em ${fmtDate(b.paidAt)}`,
      amount,
      period: periodOf(billDate(b, covered.to.slice(0, 7))),
      item: anchor.bill(b)
    });
    return [
      ...gapLines(transactions, page),
      ...unidentified(
        page,
        "category",
        transactions.filter((t) => accountUnidentified(t, rules)),
        partyKey,
        (t) => partyOf(t.description),
        (t) => t.date,
        (t) => t.date.slice(0, 7)
      ),
      ...matchProfits(transactions, of(PROFITS), profits).filter((p) => !p.registered).map((p) => ({
        page,
        kind: "Sem registro no CNPJ",
        label: "Distribuição de lucros",
        detail: fmtDate(p.date),
        amount: p.received,
        period: periodOf(p.date),
        item: anchor.profit(p)
      })),
      ...bills2.filter((b) => b.paidAt && cents(b.paid) !== cents(b.total)).map((b) => invoice(b, "Diferença", (cents(b.paid) - cents(b.total)) / 100)),
      ...bills2.filter((b) => billUnpaid(b, covered, settings.card_due_day)).map((b) => invoice(b, "Sem pagamento no extrato", b.total)),
      ...unmatched.map((t) => ({
        page,
        kind: "Fatura não importada",
        label: "Cartão",
        detail: `Paga em ${fmtDate(t.date)}`,
        amount: -t.amount,
        period: t.date.slice(0, 7),
        item: t.id
      })),
      ...matchTransfers(of(INVESTMENTS), transactions, broker).filter((t) => t.status === "not-in-broker" || t.status === "not-in-bank").map((t) => ({
        page,
        kind: TRANSFER_STATUS[t.status],
        label: t.amount < 0 ? "Enviado" : "Resgatado",
        detail: fmtDate(t.date),
        amount: Math.abs(t.amount),
        period: periodOf(t.date),
        item: anchor.transfer(t)
      }))
    ];
  }
  function cardLines({ invoices, purchases, cardRules }) {
    const rules = new Map(cardRules.map((r) => [r.merchant, r.category]));
    const months = new Map(invoices.map((i) => [i.id, i.month]));
    return unidentified(
      ROUTES.pf.card,
      "purchase",
      purchases.filter((p) => months.has(p.invoice) && purchaseUnidentified(p, rules)),
      (p) => merchantKey(p.merchant),
      (p) => p.merchant,
      (p) => p.date,
      (p) => months.get(p.invoice)
    );
  }
  var titlePage = (inv) => isTesouro(inv) ? ROUTES.pf.tesouro : ROUTES.pf.fixedIncome;
  var RATE_NAME = { cdi: "CDI", ipca: "IPCA", selic: "Selic" };
  var rateText = (value) => value.toFixed(2).replace(".", getNumberFormat() === "comma" ? "," : ".");
  function rateLines(positions, settings, today) {
    return RATE_KEYS.flatMap((key) => {
      const used = positions.filter((p) => !p.matured && indexerOf(p.investment) === key);
      const value = ratesOf(settings)[key];
      const since = oldSince(key, settings, today);
      if (!used.length || value === null || !since) return [];
      const last = !automaticRates(settings) ? "Informada em" : isFetched(key, settings) ? "Atualizada em" : "Banco Central sem resposta desde";
      return [{
        page: used.some((p) => !isTesouro(p.investment)) ? ROUTES.pf.fixedIncome : ROUTES.pf.tesouro,
        kind: "Taxa antiga",
        label: `${RATE_NAME[key]} de ${rateText(value)}%`,
        detail: `${last} ${fmtDate(since)}`,
        item: key,
        to: RATES_PAGE
      }];
    });
  }
  function priceLines(fiis, today) {
    const old = oldPrices(fiis, today);
    if (!old.length) return [];
    const [oldest] = old.flatMap((f) => f.quoted_at || []).sort();
    const one = old.length === 1;
    return [{
      page: ROUTES.pf.fiis,
      kind: "Cotação antiga",
      label: one ? old[0].ticker : `${old.length} FIIs`,
      detail: !oldest ? "Sem data" : `${one ? "De" : "A mais antiga de"} ${fmtDate(oldest)}`,
      item: anchor.prices(),
      form: "prices"
    }];
  }
  function titleLines(investments, settings, today) {
    const rates = ratesOf(settings);
    const all = investments.map((inv) => positionOf(inv, rates, /* @__PURE__ */ new Date(`${today}T12:00:00`)));
    const lines = all.flatMap(({ investment: inv, amount, matured }) => {
      const line = { page: titlePage(inv), label: inv.name, amount: amount || void 0, item: inv.id };
      return [
        // Nothing in the form settles this one: the statement does.
        ...matured ? [{ ...line, kind: "Vencido", detail: `${fmtDate(inv.maturity)} · Importe o extrato` }] : [],
        ...inv.applied_at ? [] : [{ ...line, kind: "Sem data de aplicação", detail: "", form: "title" }]
      ];
    });
    for (const [page, pending] of groupBy(all.filter((p) => !p.today).map((p) => p.investment), titlePage)) {
      const missing = (indexer) => pending.some((inv) => indexerOf(inv) === indexer);
      lines.push({
        page,
        kind: "Estimativa pendente",
        label: !missing("selic") ? "Informe IPCA estimado" : missing("ipca") ? "Informe IPCA e Selic estimados" : "Informe Selic estimada",
        detail: `${pending.length} ${pending.length === 1 ? "título" : "títulos"}`,
        item: pending[0].id,
        form: "title"
      });
    }
    lines.push(...rateLines(all, settings, today));
    return lines.sort((a, b) => a.page.localeCompare(b.page));
  }

  // src/lib/pendingLists.ts
  var list = (collection, sort) => ({ collection, sort });
  var PROFITS2 = list("profit_distributions", "month");
  var LISTS = {
    pj: {
      transactions: list("account_transactions", "date,position"),
      rules: list("account_rules", "party"),
      imports: list("imports", "convert_day"),
      expenses: list("expenses", "date"),
      profits: PROFITS2,
      platforms: list("platforms", "name"),
      services: list("recurring_services", "exp_day"),
      taxes: list("tax_periods", "year,quarter")
    },
    pf: {
      transactions: list("account_transactions_invest", "date,position"),
      rules: list("account_rules_invest", "party"),
      profits: PROFITS2,
      invoices: list("card_invoices_invest", "-month"),
      purchases: list("card_transactions_invest", "date,merchant"),
      cardRules: list("card_rules_invest", "merchant"),
      settings: list("settings_invest", "-updated"),
      broker: list("broker_transactions_invest", "date,position"),
      investments: list("investments_invest", "name"),
      fiis: list("fiis_invest", "ticker")
    }
  };

  // src/lib/pendingBundle.ts
  var lists = (side) => Object.entries(LISTS[side]).map(([name, stored]) => ({ name, ...stored }));
  var items = (side, data, today) => side === "pj" ? companyPending(JSON.parse(data), today) : personalPending(JSON.parse(data), today);
  var count = (side, data, today) => ({
    name: MODULE_NAME[side],
    route: ROUTES[side].pending,
    pages: [...groupBy(items(side, data, today), (i) => i.page)].map(([page, lines]) => ({
      page: PAGE_NAME[page],
      count: lines.length
    }))
  });
  var bills = (data, today, forecast) => ({
    route: ROUTES.pj.overview,
    bills: billsToAnnounce(JSON.parse(data), today, JSON.parse(forecast))
  });
  var held = (data, today) => {
    const { investments, broker } = JSON.parse(data);
    return heldTitles(titleStates(investments, broker, today)).map((inv) => inv.id);
  };
  return __toCommonJS(pendingBundle_exports);
})();
