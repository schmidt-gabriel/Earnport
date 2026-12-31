import { createContext, useContext, useState, type ReactNode } from "react";
import { currentMonth, isMonth, monthOf, periodLabel } from "./period";

// Period of the CNPJ pages, picked in their header (components/CompanyHeader)
// and shared by all of them, so it survives moving between pages. A load always
// starts on the current month.

const YearContext = createContext<{
  period: string;
  setPeriod: (p: string) => void;
}>({
  period: currentMonth(),
  setPeriod: () => {},
});

export function YearProvider({ children }: { children: ReactNode }) {
  const [period, setPeriod] = useState(() => currentMonth());
  return <YearContext.Provider value={{ period, setPeriod }}>{children}</YearContext.Provider>;
}

export function useYear() {
  const { period, setPeriod } = useContext(YearContext);
  const year = period.slice(0, 4);
  return {
    period,
    setPeriod,
    year: Number(year),
    month: monthOf(period),
    // "2026" or "janeiro de 2026", inside a sentence
    periodName: isMonth(period) ? periodLabel(period).toLowerCase() : year,
  };
}
