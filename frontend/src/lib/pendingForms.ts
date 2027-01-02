// What has to be known as it stands now before a line of Pendências opens its form. Pure.
import type { CompanyData, PendingForm, PendingItem, PersonalData } from "./pending";

type Lists = (keyof CompanyData | keyof PersonalData)[];

// The lists of the side of each form (LISTS) that say whether its line is still pending, and
// those the form starts from.
export const FORM_LISTS: Record<PendingForm, Lists> = {
  expense: ["expenses", "services"],
  link: ["transactions", "rules", "imports", "expenses", "profits", "platforms", "services", "taxes"],
  profit: ["profits"],
  category: ["transactions", "rules", "profits"],
  purchase: ["invoices", "purchases", "cardRules"],
  origin: ["broker", "investments", "fiis", "settings"],
  title: ["investments", "broker", "settings"],
  prices: ["fiis"],
};

// The line he chose among the ones of now, or undefined once it is settled. One that stands
// for a name goes by it, whatever its entries are now. A file imported again gives its rows
// other ids, so of the others one that reads the same will do.
export function currentItem(chosen: PendingItem, items: PendingItem[]) {
  const name = chosen.opens?.name;
  if (name) return items.find((i) => i.opens?.form === chosen.opens!.form && i.opens.name === name);
  return (
    items.find((i) => i.key === chosen.key) ??
    items.find(
      (i) =>
        i.page === chosen.page &&
        i.kind === chosen.kind &&
        i.label === chosen.label &&
        i.detail === chosen.detail &&
        i.amount === chosen.amount,
    )
  );
}
