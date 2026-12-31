// Entry of backend/internal/pending/bundle.js: the rules of Pendências as the backend
// runs them for the weekly notice. `npm run bundle:pending` writes it again, and has to
// after any change to the rules.
//
// It runs in goja, not in a browser. What is imported here cannot use web APIs
// (URLSearchParams), `Intl`, options of localeCompare/toLocaleString or `\p{}` in a
// regular expression, which goja gets wrong without an error.
import { groupBy } from "./coverage";
import { MODULE_NAME, type Mode } from "./mode";
import { companyPending, personalPending, type PendingItem, type PersonalData } from "./pending";
import { LISTS } from "./pendingLists";
import { heldTitles, titleStates } from "./titles";
import { PAGE_NAME, ROUTES } from "./routes";

export const lists = (side: Mode) => Object.entries(LISTS[side]).map(([name, stored]) => ({ name, ...stored }));

// `data` is the JSON of an object with the lists of the side and `today` is "YYYY-MM-DD".
export const items = (side: Mode, data: string, today: string): PendingItem[] =>
  side === "pj" ? companyPending(JSON.parse(data), today) : personalPending(JSON.parse(data), today);

// All the notice may tell: how many lines each page has, in the order of Pendências.
export const count = (side: Mode, data: string, today: string) => ({
  name: MODULE_NAME[side],
  route: ROUTES[side].pending,
  pages: [...groupBy(items(side, data, today), (i) => i.page)].map(([page, lines]) => ({
    page: PAGE_NAME[page],
    count: lines.length,
  })),
});

// Ids of the titles still held, the only ones with a maturity to announce. `data` is the
// JSON of the CPF lists.
export const held = (data: string, today: string): string[] => {
  const { investments, broker }: PersonalData = JSON.parse(data);
  return heldTitles(titleStates(investments, broker, today)).map((inv) => inv.id);
};
