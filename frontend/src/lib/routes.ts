// Every address of the two sides, and where the ones that moved lead now. Pure, no
// React/IO. The sections of Config are listed in pages/Config.tsx.
import type { Mode } from "./mode";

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

const { pj, pf } = ROUTES;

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

// The page an address without one of its own leads to, or undefined when there is
// none. "/" is the landing page of `side`.
export function redirectOf(pathname: string, search: string, side: Mode): string | undefined {
  // The router ignores the case and a slash at the end too.
  const path = pathname.toLowerCase().replace(/\/+$/, "");
  if (!path) return ROUTES[side].overview;
  // Renda Fixa used to be at "/pf": what asks to show or add a title is still for it.
  const params = new URLSearchParams(search);
  if (path === "/pf" && (params.has("t") || params.has("new"))) return pf.fixedIncome;
  return MOVED[path];
}
