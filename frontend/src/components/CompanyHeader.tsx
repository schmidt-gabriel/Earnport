import { useMemo, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { LISTS } from "../lib/pendingLists";
import { periodLabel, periodOptions } from "../lib/period";
import { collectionQuery } from "../lib/useCollection";
import { useYear } from "../lib/year";
import { PeriodHeader } from "./spending";

// The records the CNPJ pages list and the date each goes by, in the sorts that share
// the lists already loaded.
const { imports, expenses, profits, transactions } = LISTS.pj;
const DATED = [
  { ...imports, field: "convert_day" },
  { ...expenses, field: "date" },
  { ...profits, field: "month" },
  { ...transactions, field: "date" },
  { collection: "remittances", sort: "-pay_day", field: "pay_day" },
].map(({ collection, sort, field }) => ({
  ...collectionQuery<Record<string, string>>(collection, { sort }),
  select: (rows: Record<string, string>[]) => rows.map((r) => r[field]),
  staleTime: 60_000,
}));
const datesOf = (results: { data?: string[] }[]) => results.flatMap((r) => r.data ?? []);

// Header of the CNPJ pages: PeriodHeader over the period they share. An annual
// page offers only the years; a monthly one always shows a month, which a whole
// year does not write into the period of the others, and is headed by the year, that
// of its figures. The years and months offered go up to today's, and beyond where a
// record is dated in another.
export default function CompanyHeader({
  title,
  subtitle,
  annual = false,
  monthly = false,
  children,
}: {
  title: string;
  subtitle?: string;
  annual?: boolean;
  monthly?: boolean;
  children?: ReactNode;
}) {
  const { period, setPeriod, month } = useYear();
  const dates = useQueries({ queries: DATED, combine: datesOf });
  const options = useMemo(() => periodOptions(dates), [dates]);
  const year = period.slice(0, 4);
  return (
    <PeriodHeader
      title={title}
      subtitle={subtitle}
      shown={annual || monthly ? periodLabel(year) : undefined}
      years={options.years}
      months={annual ? undefined : options.months}
      period={monthly ? month : period}
      monthRequired={monthly}
      // The year already on an annual page keeps the month of the others.
      onPeriod={(p) => (annual && p === year ? undefined : setPeriod(p))}
    >
      {children}
    </PeriodHeader>
  );
}
