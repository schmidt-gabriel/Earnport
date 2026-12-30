import type { ReactNode } from "react";
import { monthOptions, periodLabel, yearOptions } from "../lib/period";
import { useYear } from "../lib/year";
import { PeriodHeader } from "./spending";

// Header of the CNPJ pages: PeriodHeader over the period they share. An annual
// page offers only the years; a monthly one always shows a month, which a whole
// year does not write into the period of the others, and is headed by the year, that
// of its figures.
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
  const { period, setPeriod, year, month } = useYear();
  return (
    <PeriodHeader
      title={title}
      subtitle={subtitle}
      shown={annual || monthly ? periodLabel(String(year)) : undefined}
      years={yearOptions().map(String)}
      months={annual ? undefined : monthOptions()}
      period={monthly ? month : period}
      monthRequired={monthly}
      // The year already on an annual page keeps the month of the others.
      onPeriod={(p) => (annual && p === String(year) ? undefined : setPeriod(p))}
    >
      {children}
    </PeriodHeader>
  );
}
