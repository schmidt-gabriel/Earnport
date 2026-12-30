import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { relateCompany, type CompanyRule, type CompanyTransaction } from "./companyAccount";
import { pb } from "./pb";
import { LISTS } from "./pendingLists";
import { companyDarfs, taxProblems, type TaxYear } from "./taxes";
import type { Expense, ImportRecord, ProfitDistribution, TaxPeriod } from "./types";
import { collectionQuery, useCollection } from "./useCollection";

export async function taxFetch(path: string, body?: object) {
  const res = await fetch(`/api/tax/${path}`, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: { Authorization: pb.authStore.token, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error("Falha na requisição");
  return res.json();
}

const periodsKey = collectionQuery<TaxPeriod>(LISTS.pj.taxes.collection, LISTS.pj.taxes).queryKey;

// The quarterly assessment of a year. Asking for it locks the quarters already due,
// unless with `preview`, which only reads: for a year other than the one on screen.
export function useTaxYear(year: number, { preview = false, enabled = true } = {}) {
  const client = useQueryClient();
  return useQuery<TaxYear>({
    queryKey: preview ? ["tax", year, "preview"] : ["tax", year],
    queryFn: async () => {
      const answer: TaxYear = await taxFetch(`compute?year=${year}${preview ? "&preview=true" : ""}`);
      // A backend from before the revenue of now came along does not tell it.
      const quarters = answer.quarters.map((q) => ({ ...q, live_revenue: q.live_revenue ?? q.revenue, reopened: !!q.reopened }));
      const assessed = { ...answer, quarters };
      const stored = client.getQueryData(periodsKey);
      const isNew = (quarter: number) => !stored?.some((t) => t.year === year && t.quarter === quarter);
      if (!preview && stored && assessed.quarters.some((q) => q.status === "locked" && isNew(q.quarter))) {
        void client.invalidateQueries({ queryKey: ["tax_periods"] });
      }
      return assessed;
    },
    enabled,
  });
}

// What tells which DARFs were paid. Pendências already loads these lists.
export function useTaxLists() {
  const { transactions, rules, imports, expenses, profits, taxes } = LISTS.pj;
  return {
    transactions: useCollection<CompanyTransaction>(transactions.collection, transactions).list,
    rules: useCollection<CompanyRule>(rules.collection, rules).list,
    imports: useCollection<ImportRecord>(imports.collection, imports).list,
    expenses: useCollection<Expense>(expenses.collection, expenses).list,
    profits: useCollection<ProfitDistribution>(profits.collection, profits).list,
    taxes: useCollection<TaxPeriod>(taxes.collection, taxes).list,
  };
}

// Every DARF with whether it was paid, and what Impostos asks to be checked, by the
// same rules as Pendências; `data` is undefined until all the `lists` are loaded.
export function useDarfs(today: string) {
  const lists = useTaxLists();
  // Of the quarter that closed last, whose amounts are not stored until it is due.
  const year = Number(today.slice(0, 4)) - (today.slice(5, 7) === "01" ? 1 : 0);
  const forecast = useTaxYear(year, { preview: true }).data;
  const transactions = lists.transactions.data;
  const rules = lists.rules.data;
  const imports = lists.imports.data;
  const expenses = lists.expenses.data;
  const profits = lists.profits.data;
  const taxes = lists.taxes.data;
  const data = useMemo(() => {
    if (!transactions || !rules || !imports || !expenses || !profits || !taxes) return undefined;
    const stored = { transactions, rules, imports, expenses, profits, taxes };
    const { matches } = relateCompany({ ...stored, platformName: () => "" });
    const darfs = companyDarfs(stored, matches, today, forecast);
    return { darfs, problems: taxProblems(stored, darfs, today) };
  }, [transactions, rules, imports, expenses, profits, taxes, today, forecast]);
  return { data, lists: Object.values(lists) };
}
