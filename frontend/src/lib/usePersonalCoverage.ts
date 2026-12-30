import type { AccountTransaction } from "./account";
import type { CardInvoice, CardTransaction } from "./card";
import { invoicePeriods, localDay, statementPeriods, type CardDays } from "./coverage";
import { useCollection } from "./useCollection";

// What is stored of the PF statement and invoices, month by month. The sorts are
// the pages' own, so the lists are shared with them. Until `ready` the periods are
// empty, which is not the same as nothing missing.
export function usePersonalCoverage() {
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position" }).list;
  const invoiceList = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" }).list;
  const purchases = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" }).list;
  const settings = useCollection<{ id: string } & CardDays>("settings_invest", { sort: "-updated" }).list;
  const today = localDay(new Date());

  const statement = statementPeriods(transactions.data ?? [], today);
  const invoices =
    invoiceList.data && purchases.data && settings.data
      ? invoicePeriods(invoiceList.data, purchases.data, settings.data[0] ?? {}, today)
      : [];
  const lists = [transactions, invoiceList, purchases, settings];
  return {
    today,
    dueDay: settings.data?.[0]?.card_due_day,
    periods: { statement, invoices },
    ready: lists.every((l) => l.data),
    failed: lists.some((l) => l.isError),
  };
}
