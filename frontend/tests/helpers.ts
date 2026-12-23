// Records for the tests. All data here and in the tests is invented: the repo is
// public, so nothing comes from a real statement.
import type { AccountTransaction } from "../src/lib/account";
import type { CardTransaction } from "../src/lib/card";

let count = 0;
const nextId = () => `r${++count}`;

// The UTC moment PocketBase stores for a local "YYYY-MM-DD HH:MM", so the tests
// say the same thing in any time zone.
export const importedAt = (local: string) => new Date(local.replace(" ", "T")).toISOString().replace("T", " ");

export const LONG_AFTER = "2030-01-15 12:00:00.000Z";

// `date` is "YYYY-MM-DD", with an optional " HH:MM".
export const bank = (
  date: string,
  description: string,
  amount: number,
  more: Partial<AccountTransaction> = {},
): AccountTransaction => ({
  id: nextId(),
  date: `${date.slice(0, 10)} ${date.slice(11) || "10:00"}:00.000Z`,
  position: 0,
  created: LONG_AFTER,
  description,
  amount,
  balance: 0,
  ...more,
});

export const purchase = (merchant: string, amount: number, more: Partial<CardTransaction> = {}): CardTransaction => ({
  id: nextId(),
  invoice: "",
  date: "2026-10-01",
  created: LONG_AFTER,
  merchant,
  holder: "",
  amount,
  installment: 0,
  installments: 0,
  ...more,
});
