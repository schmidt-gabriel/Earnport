import { createContext, useContext, useState, type ReactNode } from "react";

// Period of the CNPJ pages, picked in their header (components/CompanyHeader)
// and shared by all of them, so it survives moving between pages.

const FIRST_YEAR = 2023; // first year with data

export const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const ymOf = (year: number, index: number) => `${year}-${String(index + 1).padStart(2, "0")}`;

export const currentMonth = () => ymOf(new Date().getFullYear(), new Date().getMonth());

// Oldest first, up to the current year.
export function yearOptions(): number[] {
  const years: number[] = [];
  for (let y = FIRST_YEAR; y <= new Date().getFullYear(); y++) years.push(y);
  return years;
}

// "YYYY-MM", oldest first, up to the current month.
export const monthOptions = () =>
  yearOptions()
    .flatMap((y) => MONTHS.map((_, i) => ymOf(y, i)))
    .filter((m) => m <= currentMonth());

// The current month in the current year and December in past years.
export const defaultMonth = (year: number) =>
  year === new Date().getFullYear() ? currentMonth() : ymOf(year, 11);

const initialYear = () => {
  const saved = Number(localStorage.getItem("app_year"));
  const current = new Date().getFullYear();
  return saved >= FIRST_YEAR && saved <= current ? saved : current;
};

// A period is a whole year ("2026") or one month of it ("2026-03"), which is
// what the dates in it start with.
export const isMonth = (period: string) => period.length > 4;

const YearContext = createContext<{
  period: string;
  setPeriod: (p: string) => void;
}>({
  period: String(new Date().getFullYear()),
  setPeriod: () => {},
});

export function YearProvider({ children }: { children: ReactNode }) {
  const [period, setPeriodState] = useState(() => String(initialYear()));
  const setPeriod = (p: string) => {
    // A reload keeps the year, not the month.
    localStorage.setItem("app_year", p.slice(0, 4));
    setPeriodState(p);
  };
  return <YearContext.Provider value={{ period, setPeriod }}>{children}</YearContext.Provider>;
}

export function useYear() {
  const { period, setPeriod } = useContext(YearContext);
  const year = period.slice(0, 4);
  return {
    period,
    setPeriod,
    year: Number(year),
    // "2026" or "Janeiro de 2026"
    periodName: isMonth(period) ? `${MONTHS[Number(period.slice(5)) - 1]} de ${year}` : year,
  };
}
