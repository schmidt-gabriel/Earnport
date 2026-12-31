import { useMemo } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { relateCompany, type CompanyRule, type CompanyTransaction } from "./companyAccount";
import { pb } from "./pb";
import { LISTS } from "./pendingLists";
import { companyDarfs, taxProblems, type TaxYear } from "./taxes";
import type { Expense, ImportRecord, ProfitDistribution, TaxPeriod } from "./types";
import { collectionQuery, useCollection } from "./useCollection";

export const taxFetch = (path: string, body?: object) =>
  pb.send(`/api/tax/${path}`, { method: body ? "POST" : "GET", body, requestKey: null });

const periodsKey = collectionQuery<TaxPeriod>(LISTS.pj.taxes.collection, LISTS.pj.taxes).queryKey;

async function assess(year: number, preview: boolean): Promise<TaxYear> {
  const answer: TaxYear = await taxFetch(`compute?year=${year}${preview ? "&preview=true" : ""}`);
  // A backend from before the revenue of now came along does not tell it.
  const quarters = answer.quarters.map((q) => ({ ...q, live_revenue: q.live_revenue ?? q.revenue, reopened: !!q.reopened }));
  return { ...answer, quarters };
}

const previewQuery = (year: number) => ({
  queryKey: ["tax", year, "preview"],
  queryFn: () => assess(year, true),
});

// The years as they stand now, without locking anything. Those that answered.
export const useTaxForecasts = (years: number[]) =>
  useQueries({ queries: years.map(previewQuery) }).flatMap((q) => q.data ?? []);

// The quarterly assessment of a year. Asking for it locks the quarters already due,
// unless with `preview`, which only reads: for a year other than the one on screen.
export function useTaxYear(year: number, { preview = false, enabled = true } = {}) {
  const client = useQueryClient();
  const asked = {
    queryKey: ["tax", year],
    queryFn: async () => {
      const assessed = await assess(year, false);
      const stored = client.getQueryData(periodsKey);
      const isNew = (quarter: number) => !stored?.some((t) => t.year === year && t.quarter === quarter);
      if (stored && assessed.quarters.some((q) => q.status === "locked" && isNew(q.quarter))) {
        void client.invalidateQueries({ queryKey: ["tax_periods"] });
      }
      return assessed;
    },
  };
  return useQuery<TaxYear>({ ...(preview ? previewQuery(year) : asked), enabled });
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
