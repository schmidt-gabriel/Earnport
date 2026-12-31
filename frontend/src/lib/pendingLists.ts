// What Pendências reads, one list per name in CompanyData and PersonalData. The app and
// the backend's weekly notice both load it from here. Conta and the CPF pages ask
// for the same sorts, so the app shares their lists; the checks depend on this order, and a
// page that shows the newest first turns it on display (`newestFirst`).
import type { CompanyData, PersonalData } from "./pending";

export interface StoredList {
  collection: string;
  sort: string;
}

const list = (collection: string, sort: string): StoredList => ({ collection, sort });

const PROFITS = list("profit_distributions", "month");

export const LISTS: { pj: Record<keyof CompanyData, StoredList>; pf: Record<keyof PersonalData, StoredList> } = {
  pj: {
    transactions: list("account_transactions", "date,position"),
    rules: list("account_rules", "party"),
    imports: list("imports", "convert_day"),
    expenses: list("expenses", "date"),
    profits: PROFITS,
    platforms: list("platforms", "name"),
    services: list("recurring_services", "exp_day"),
    taxes: list("tax_periods", "year,quarter"),
  },
  pf: {
    transactions: list("account_transactions_invest", "date,position"),
    rules: list("account_rules_invest", "party"),
    profits: PROFITS,
    invoices: list("card_invoices_invest", "-month"),
    purchases: list("card_transactions_invest", "date,merchant"),
    cardRules: list("card_rules_invest", "merchant"),
    settings: list("settings_invest", "-updated"),
    broker: list("broker_transactions_invest", "date,position"),
    investments: list("investments_invest", "name"),
    fiis: list("fiis_invest", "ticker"),
    dividends: list("fii_dividends_invest", "-payment_date"),
  },
};
