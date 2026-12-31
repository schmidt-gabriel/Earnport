// What a colour says, the same on every page. Red: late, an error or a loss. Amber: to
// check, still to pay or over a limit. Green: paid, or a gain. Pure.
export const TONE = {
  bad: "text-red-600 dark:text-red-400",
  warn: "text-amber-600 dark:text-amber-400",
  good: "text-emerald-600 dark:text-emerald-400",
} as const;

export const WARN = TONE.warn;

// Of a result, by what is shown of it: what rounds to zero cents is neither.
export function resultTone(value: number) {
  const cents = Math.round(value * 100);
  return cents < 0 ? TONE.bad : cents > 0 ? TONE.good : "";
}
