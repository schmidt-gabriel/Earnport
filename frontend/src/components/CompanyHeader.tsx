import type { ReactNode } from "react";
import { monthOptions, useYear, yearOptions } from "../lib/year";
import { PeriodHeader } from "./spending";

// Header of the CNPJ pages: PeriodHeader over the period they share. An annual
// page offers only the years.
export default function CompanyHeader({
  title,
  subtitle,
  annual = false,
  children,
}: {
  title: string;
  subtitle?: string;
  annual?: boolean;
  children?: ReactNode;
}) {
  const { period, setPeriod, year } = useYear();
  return (
    <PeriodHeader
      title={title}
      subtitle={subtitle}
      years={yearOptions().map(String)}
      months={annual ? undefined : monthOptions()}
      period={period}
      // The year already on an annual page keeps the month of the others.
      onPeriod={(p) => (annual && p === String(year) ? undefined : setPeriod(p))}
    >
      {children}
    </PeriodHeader>
  );
}
