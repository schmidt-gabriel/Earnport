import type { ComponentType, ReactNode } from "react";
import { useState } from "react";
import type { AccountTransaction, BrokerTransaction } from "../lib/account";
import type { CardTransaction } from "../lib/card";
import { localDay } from "../lib/coverage";
import { sortFiis, type FiiHolding } from "../lib/fiis";
import { isTesouro, type Investment } from "../lib/invest";
import type { PendingForm as Form, PendingItem } from "../lib/pending";
import { LISTS, type StoredList } from "../lib/pendingLists";
import { servicesToPay, type Expense, type ProfitDistribution, type RecurringService } from "../lib/types";
import { RECENT, useCollection } from "../lib/useCollection";
import { readSortPref } from "../lib/useSortPref";
import { CompanyLink } from "./CompanyLink";
import { ExpenseForm } from "./ExpenseForm";
import { FundPrices } from "./FundPrices";
import { InvestmentForm } from "./InvestmentForm";
import { ProfitForm } from "./ProfitForm";
import { AccountCategory, PurchaseCategory } from "./categories";
import { AssetOrigin } from "./origin";

type Opens = NonNullable<PendingItem["opens"]>;
type Props = Opens & { onClose: () => void };

// What Pendências has just loaded (`useFreshItems`), without asking for it twice.
const useStored = <T extends { id: string }>({ collection, sort }: StoredList) =>
  useCollection<T>(collection, { sort, staleTime: RECENT }).list.data ?? [];

// The form of one record, as it was when the line was clicked: the list changes while it saves.
function ofRecord<T extends { id: string }>(list: StoredList, form: (record: T, onClose: () => void) => ReactNode) {
  return function RecordForm({ item, onClose }: Props) {
    const records = useStored<T>(list);
    const [record] = useState(() => records.find((r) => r.id === item));
    return record && form(record, onClose);
  };
}

function OverdueForm({ item, period = "", onClose }: Props) {
  const expenses = useStored<Expense>(LISTS.pj.expenses);
  const services = useStored<RecurringService>(LISTS.pj.services);
  const [start] = useState(() => {
    const expense = expenses.find((x) => x.id === item);
    if (expense) return { expense };
    const service = servicesToPay(services, expenses, period, localDay(new Date())).find((s) => s.key === item);
    return service && { service };
  });
  return start && <ExpenseForm start={start} onClose={onClose} />;
}

function PricesForm({ onClose }: Props) {
  const fiis = useStored<FiiHolding>(LISTS.pf.fiis);
  return <FundPrices fiis={sortFiis(fiis, readSortPref("fiis"))} onClose={onClose} />;
}

const { pf, pj } = LISTS;

const FORMS: Record<Form, ComponentType<Props>> = {
  expense: OverdueForm,
  link: ({ item, onClose }) => <CompanyLink id={item} onClose={onClose} />,
  profit: ofRecord<ProfitDistribution>(pj.profits, (d, onClose) => <ProfitForm editing={d} onClose={onClose} />),
  category: ofRecord<AccountTransaction>(pf.transactions, (t, onClose) => <AccountCategory transaction={t} onClose={onClose} />),
  purchase: ofRecord<CardTransaction>(pf.purchases, (t, onClose) => <PurchaseCategory purchase={t} onClose={onClose} />),
  origin: ofRecord<BrokerTransaction>(pf.broker, (t, onClose) => <AssetOrigin line={t} onClose={onClose} />),
  title: ofRecord<Investment>(pf.investments, (inv, onClose) => (
    <InvestmentForm tesouro={isTesouro(inv)} editing={inv} onClose={onClose} />
  )),
  prices: PricesForm,
};

// The dialog of a line of Pendências, the same its page opens, over the list. Only for a line
// that `useFreshItems` has confirmed: what a form starts with is what it saves.
export function PendingForm(props: Props) {
  const Form = FORMS[props.form];
  return <Form {...props} />;
}
