// Every address of the two sides, and where the ones that moved lead now. Pure, no
// React/IO. The sections of Config are listed in pages/Config.tsx.
import { moduleOf, type Mode } from "./mode";

export const ROUTES = {
  pj: {
    overview: "/pj/geral",
    remittances: "/pj/remessas",
    imports: "/pj/notas-fiscais",
    expenses: "/pj/despesas",
    account: "/pj/conta",
    profits: "/pj/lucros",
    taxes: "/pj/impostos",
    comparison: "/pj/comparativo",
    pending: "/pj/pendencias",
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
    pending: "/pf/pendencias",
  },
} as const;

// The section of Config that the lines about the rates lead to.
export const RATES_PAGE = "/config/taxas";

const { pj, pf } = ROUTES;

// The pages as the menu names them.
export const PAGE_NAME: Record<string, string> = {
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
  [pf.pending]: "Pendências",
};

// The CNPJ side used to be at the root.
const MOVED: Record<string, string> = {
  "/pj": pj.overview,
  "/pf": pf.overview,
  "/remessas": pj.remittances,
  "/importacoes": pj.imports,
  "/despesas": pj.expenses,
  "/conta": pj.account,
  "/lucros": pj.profits,
  "/impostos": pj.taxes,
  "/comparativo": pj.comparison,
  "/pendencias": pj.pending,
};

// The address of the app itself, from what was typed or pasted: only its origin, "" when
// empty and null when it is not one.
export function appOrigin(text: string): string | null {
  if (!text.trim()) return "";
  try {
    const { protocol, origin } = new URL(text.trim());
    return /^https?:$/.test(protocol) ? origin : null;
  } catch {
    return null;
  }
}

// An address as the pages compare it: the router ignores the case and slashes at the end.
export const cleanPath = (pathname: string) => pathname.toLowerCase().replace(/\/+$/, "");

// Where an address without a page of its own leads: "/" and an unknown one, to the
// landing page of `side`.
export function redirectOf(pathname: string, search: string, side: Mode): string {
  const path = cleanPath(pathname);
  // Renda Fixa used to be at "/pf": what asks to show or add a title is still for it.
  const params = new URLSearchParams(search);
  if (path === "/pf" && (params.has("t") || params.has("new"))) return pf.fixedIncome;
  return MOVED[path] ?? ROUTES[side].overview;
}

// The last page seen outside Config, with its query, or "" before any.
export const lastPageOf = (last: string, { pathname, search, hash }: { pathname: string; search: string; hash: string }) =>
  moduleOf(pathname) === "config" ? last : pathname + search + hash;

// Where Voltar leads. A load straight into Config has no last page.
export const backTarget = (last: string, side: Mode): string => last || ROUTES[side].overview;
