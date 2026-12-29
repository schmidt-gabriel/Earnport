import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueries, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import type { AccountRule, AccountTransaction, BrokerTransaction } from "./account";
import type { CardInvoice, CardRule, CardTransaction } from "./card";
import type { CompanyRule, CompanyTransaction } from "./companyAccount";
import { localDay } from "./coverage";
import type { FiiDividend, FiiHolding } from "./fiis";
import type { Investment } from "./invest";
import { moduleOf, savedMode, type Mode } from "./mode";
import { companyPending, personalPending, type CompanyData, type PendingItem, type PersonalData } from "./pending";
import type { Expense, ImportRecord, PlatformRecord, ProfitDistribution, RecurringService } from "./types";
import { collectionQuery } from "./useCollection";
import type { InvestSettings } from "./useInvestSettings";

// The sorts are the pages' own, so the lists are shared with them.
const COMPANY = {
  transactions: collectionQuery<CompanyTransaction>("account_transactions", { sort: "date,position" }),
  rules: collectionQuery<CompanyRule>("account_rules", { sort: "party" }),
  imports: collectionQuery<ImportRecord>("imports", { sort: "convert_day" }),
  expenses: collectionQuery<Expense>("expenses", { sort: "date" }),
  profits: collectionQuery<ProfitDistribution>("profit_distributions", { sort: "month" }),
  platforms: collectionQuery<PlatformRecord>("platforms", { sort: "name" }),
  services: collectionQuery<RecurringService>("recurring_services", { sort: "exp_day" }),
};
const PERSONAL = {
  transactions: collectionQuery<AccountTransaction>("account_transactions_invest", { sort: "date,position" }),
  rules: collectionQuery<AccountRule>("account_rules_invest", { sort: "party" }),
  profits: COMPANY.profits,
  invoices: collectionQuery<CardInvoice>("card_invoices_invest", { sort: "-month" }),
  purchases: collectionQuery<CardTransaction>("card_transactions_invest", { sort: "date,merchant" }),
  cardRules: collectionQuery<CardRule>("card_rules_invest", { sort: "merchant" }),
  settings: collectionQuery<InvestSettings>("settings_invest", { sort: "-updated" }),
  broker: collectionQuery<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" }),
  investments: collectionQuery<Investment>("investments_invest", { sort: "name" }),
  fiis: collectionQuery<FiiHolding>("fiis_invest", { sort: "ticker" }),
  dividends: collectionQuery<FiiDividend>("fii_dividends_invest", { sort: "-payment_date" }),
};

// Every list here is always in use, so coming back to the tab would load all of them
// each time. A change made in the app still reloads what it touched.
const FRESH = 60_000;

export interface PendingSide {
  side: Mode;
  status: "loading" | "failed" | "ready";
  items: PendingItem[]; // empty unless ready, which is not the same as nothing pending
}

const combine = (results: UseQueryResult<unknown[]>[]) => ({
  status: results.some((r) => r.isError)
    ? ("failed" as const)
    : results.every((r) => r.data)
      ? ("ready" as const)
      : ("loading" as const),
  data: results.map((r) => r.data),
});

function useSide<Data>(
  side: Mode,
  lists: Record<keyof Data, object>,
  itemsOf: (data: Data, today: string) => PendingItem[],
  enabled: boolean,
): PendingSide {
  const { status, data } = useQueries({
    queries: Object.values(lists).map((query) => ({
      ...(query as ReturnType<typeof collectionQuery<unknown>>),
      staleTime: FRESH,
      enabled,
    })),
    combine,
  });
  const today = localDay(new Date());
  return useMemo(
    () => ({
      side,
      status,
      items:
        status === "ready"
          ? itemsOf(Object.fromEntries(Object.keys(lists).map((name, i) => [name, data[i]])) as Data, today)
          : [],
    }),
    [side, status, data, today, lists, itemsOf],
  );
}

export interface Pending {
  sides: PendingSide[]; // the one on screen first
  status: PendingSide["status"];
  total: number; // 0 unless both sides are ready
  countOf: (page: string) => number;
  retry: () => void;
}

export const CHECK_FAILED = "Não foi possível conferir";

const PendingContext = createContext<Pending | null>(null);

export const usePending = () => useContext(PendingContext)!;

// Mounted once, by the Layout: the sidebar is rendered twice.
export function PendingProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const module = moduleOf(useLocation().pathname);
  const current = module === "config" ? savedMode() : module;
  // The other side only loads once the page has been painted.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let timer = 0;
    const frame = requestAnimationFrame(() => (timer = window.setTimeout(() => setPainted(true))));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);
  const company = useSide<CompanyData>("pj", COMPANY, companyPending, painted || current === "pj");
  const personal = useSide<PersonalData>("pf", PERSONAL, personalPending, painted || current === "pf");

  const value = useMemo((): Pending => {
    const sides = current === "pj" ? [company, personal] : [personal, company];
    const has = (status: PendingSide["status"]) => sides.some((s) => s.status === status);
    const status = has("failed") ? "failed" : has("loading") ? "loading" : "ready";
    const items = sides.flatMap((s) => s.items);
    return {
      sides,
      status,
      total: status === "ready" ? items.length : 0,
      countOf: (page) => items.filter((i) => i.page === page).length,
      retry: () => client.refetchQueries({ type: "active", predicate: (q) => q.state.status === "error" }),
    };
  }, [company, personal, current, client]);
  return <PendingContext.Provider value={value}>{children}</PendingContext.Provider>;
}
