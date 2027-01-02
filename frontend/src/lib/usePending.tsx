import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueries, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { localDay } from "./coverage";
import { moduleOf, savedMode, type Mode } from "./mode";
import { companyPending, personalPending, type CompanyData, type PendingItem, type PersonalData } from "./pending";
import { FORM_LISTS, currentItem } from "./pendingForms";
import { LISTS, type StoredList } from "./pendingLists";
import { RECENT, collectionQuery } from "./useCollection";

const queriesOf = (lists: Record<string, StoredList>) =>
  Object.fromEntries(
    Object.entries(lists).map(([name, { collection, sort }]) => [name, collectionQuery<unknown>(collection, { sort })]),
  );
const COMPANY = queriesOf(LISTS.pj);
const PERSONAL = queriesOf(LISTS.pf);

// Every list here is always in use, so coming back to the tab would load them all: that
// is left to the lists of the page on screen. A change made in the app still reloads
// what it touched.
const OBSERVED = { staleTime: RECENT, refetchOnWindowFocus: false };
const MINUTE = 60_000;

export interface PendingSide {
  side: Mode;
  status: "loading" | "failed" | "ready";
  items: PendingItem[]; // empty unless ready, which is not the same as nothing pending
}

// A reload that fails keeps the complete list it had, which still counts.
const combine = (results: UseQueryResult<unknown[]>[]) => ({
  status: results.some((r) => r.isError && !r.data)
    ? ("failed" as const)
    : results.every((r) => r.data)
      ? ("ready" as const)
      : ("loading" as const),
  data: results.map((r) => r.data),
});

function useSide<Data>(
  side: Mode,
  lists: ReturnType<typeof queriesOf>,
  itemsOf: (data: Data, today: string) => PendingItem[],
  { enabled, today }: { enabled: boolean; today: string },
): PendingSide {
  const { status, data } = useQueries({
    queries: Object.values(lists).map((query) => ({
      ...query,
      ...OBSERVED,
      enabled,
    })),
    combine,
  });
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

// A line as it stands now, for its form to open on, or undefined when it was settled
// meanwhile, on another device or by the backend. The lists above may have been loaded at any
// time, so what the form needs is always asked for again. Throws when that fails.
export function useFreshItem() {
  const client = useQueryClient();
  return async (item: PendingItem) => {
    const lists = item.side === "pj" ? COMPANY : PERSONAL;
    await Promise.all(
      FORM_LISTS[item.opens!.form].map(async (name) => {
        const query = lists[name];
        // One on its way may have been read before the change.
        await client.cancelQueries({ queryKey: query.queryKey, exact: true });
        await client.fetchQuery({ ...query, staleTime: 0, retry: false });
      }),
    );
    const data = Object.fromEntries(Object.entries(lists).map(([name, { queryKey }]) => [name, client.getQueryData(queryKey) ?? []]));
    const today = localDay(new Date());
    const items = item.side === "pj" ? companyPending(data as unknown as CompanyData, today) : personalPending(data as unknown as PersonalData, today);
    return currentItem(item, items);
  };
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

// The day changes with nothing else happening.
function useToday() {
  const [, refresh] = useState("");
  useEffect(() => {
    const timer = window.setInterval(() => refresh(localDay(new Date())), MINUTE);
    return () => clearInterval(timer);
  }, []);
  return localDay(new Date());
}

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
  const today = useToday();
  const company = useSide<CompanyData>("pj", COMPANY, companyPending, { enabled: painted || current === "pj", today });
  const personal = useSide<PersonalData>("pf", PERSONAL, personalPending, { enabled: painted || current === "pf", today });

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
      retry: () => void client.refetchQueries({ type: "active", predicate: (q) => q.state.status === "error" }),
    };
  }, [company, personal, current, client]);
  return <PendingContext.Provider value={value}>{children}</PendingContext.Provider>;
}
