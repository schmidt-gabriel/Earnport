// What the company has to pay in a month: the list of "Próximos pagamentos" on Geral, and
// what the webhook notice of the bills about to fall due counts of it, which is why both
// can only agree. Pure, no React/IO.
import { addDays } from "./coverage";
import type { CompanyData } from "./pending";
import { checkDarfs, type Darf, type TaxProblem, type TaxYear } from "./taxes";
import { duePayments, type DuePayment, type Expense, type RecurringService } from "./types";

export interface Bill extends DuePayment {
  key: string; // "service:<id>", "expense:<id>" or "darf:2026-3:IRPJ"
  darf?: Darf; // instead of a service or an expense
}

// The recurring services, the expenses entered as "a pagar" and the DARFs due in `month`
// ("YYYY-MM"), paid or not. A DARF entered as "a pagar" is there as its expense.
export function monthBills(
  { services, expenses }: { services: RecurringService[]; expenses: Expense[] },
  { darfs, problems }: { darfs: Darf[]; problems: TaxProblem[] },
  month: string,
  today: string,
): Bill[] {
  return [
    ...duePayments(services, expenses, month, today).map((d) => ({
      ...d,
      key: d.service ? `service:${d.service.id}` : `expense:${d.expense!.id}`,
    })),
    ...darfs
      .filter((d) => d.due.startsWith(month) && !d.listed)
      .map((darf) => {
        const key = `darf:${darf.key}`;
        // Late only once the statement would show its payment.
        return { key, date: darf.due, paid: darf.state === "settled", overdue: problems.some((p) => p.item === key), darf };
      }),
  ];
}

// How many days before a bill is due it is announced.
export const BILL_NOTICE_DAYS = [0, 3];

// The bills to announce on a day, those due first coming first. What is paid automatically
// needs nobody. `forecast` is the assessment of forecastYear(today), as Geral has it.
export function billsToAnnounce(data: CompanyData, today: string, forecast?: TaxYear) {
  const checked = checkDarfs(data, today, forecast);
  return BILL_NOTICE_DAYS.flatMap((days) => {
    const date = addDays(today, days);
    return monthBills(data, checked, date.slice(0, 7), today)
      .filter((b) => b.date === date && !b.paid && (b.service ?? b.expense)?.payment_type !== "auto")
      .map(({ key }) => ({ key, date, days }));
  });
}
