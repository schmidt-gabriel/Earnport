import { useMemo } from "react";
import { relateCompany, type CompanyRule, type CompanyTransaction } from "./companyAccount";
import type { Expense, ImportRecord, ProfitDistribution, TaxPeriod } from "./types";
import { useCollection, usePlatforms } from "./useCollection";

// The company's statement against its records, as Conta and the form that relates an entry
// see it, with the collections it comes from and, in `lists`, what has to be loaded first.
export function useCompanyRelations(staleTime?: number) {
  const transactions = useCollection<CompanyTransaction>("account_transactions", { sort: "date,position", staleTime });
  const rules = useCollection<CompanyRule>("account_rules", { sort: "party", staleTime });
  const imports = useCollection<ImportRecord>("imports", { sort: "convert_day", staleTime });
  const expenses = useCollection<Expense>("expenses", { sort: "date", staleTime });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month", staleTime });
  const taxes = useCollection<TaxPeriod>("tax_periods", { sort: "year,quarter", staleTime });
  const platforms = usePlatforms(staleTime);
  const related = useMemo(() => {
    const names = new Map(platforms.list.data?.map((p) => [p.id, p.name]));
    return relateCompany({
      transactions: transactions.list.data ?? [],
      rules: rules.list.data ?? [],
      imports: imports.list.data ?? [],
      expenses: expenses.list.data ?? [],
      profits: profits.list.data ?? [],
      platformName: (id) => names.get(id ?? "") ?? "",
    });
  }, [transactions.list.data, rules.list.data, imports.list.data, expenses.list.data, profits.list.data, platforms.list.data]);
  const lists = [transactions.list, rules.list, imports.list, expenses.list, profits.list, taxes.list];
  return { transactions, rules, imports, expenses, profits, taxes, lists, related };
}
