// The labels of the charts: what the axes say, how much room a text takes and where the
// names at the end of the lines go. Pure.
import { num } from "./numberFormat";
import { MONTH_SHORT, monthLabel } from "./period";

// Decimals a multiple of `step` may need.
const decimalsOf = (step: number) => Math.min(6, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));

// The ticks of an axis, compact: the exact values are in the tooltips and the table view.
// Below ten of a unit a decimal shows when there is one ("R$ 1,5k"). `step`, the distance
// between two ticks, tells how fine they have to be, so that no two read the same: "R$ 1.450"
// where "R$ 1,5k" would repeat, down to the cent.
const compact = (symbol: string, v: number, step?: number) => {
  const size = Math.abs(v);
  const text = (value: number, letter: string, min: number, max: number) =>
    `${v < 0 ? "-" : ""}${symbol}${num(value, min, max)}${letter}`;
  if (step) {
    if (size >= 1_000_000 && decimalsOf(step / 1_000_000) <= 2) return text(size / 1_000_000, "M", 0, 2);
    if (size >= 1000 && decimalsOf(step / 1000) <= 1) return text(size / 1000, "k", 0, 1);
    return decimalsOf(step) && size ? text(size, "", 2, 2) : text(size, "", 0, 0);
  }
  const [unit, letter] = size >= 999_500 ? [1_000_000, "M"] : size >= 1000 ? [1000, "k"] : [1, ""];
  return text(size / unit, letter, 0, letter && size / unit < 10 ? 1 : 0);
};
export const brlTick = (v: number, step?: number) => compact("R$ ", v, step);
export const usdTick = (v: number, step?: number) => compact("$", v, step);

// The months of an axis: "Jan", and "Jan/26" when they are of more than one year.
export const monthTicks = (months: string[]) => {
  const oneYear = new Set(months.map((m) => m.slice(0, 4))).size < 2;
  return months.map((m) => (oneYear ? MONTH_SHORT[Number(m.slice(5, 7)) - 1] : monthLabel(m)));
};

// About how wide a text of digits and short words is, in pixels, never less than it is.
export const textWidth = (text: string, size: number) => Math.ceil(text.length * size * 0.6);

const TICK_ROOM = 26; // px, the least between two ticks
const LEAST_STEP = 0.01; // a cent, and what a rate shows on its axis

// Without this a bound that is not a number would never end the loops below.
const finite = (...values: number[]) => values.every(Number.isFinite);

// The first of 1, 2, 5, 10, 20... at or above `v`.
function niceStep(v: number) {
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  return Math.max(LEAST_STEP, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag);
}

// The ticks of an axis from zero up to the first round value at or above `max`, so no
// mark is ever cut off, as many as fit `height`.
export function niceTicks(max: number, height: number): number[] {
  if (!(max > 0) || !finite(max, height)) return [0, 1];
  const count = Math.min(4, Math.max(2, Math.floor(height / TICK_ROOM)));
  const step = niceStep(max / count);
  const ticks: number[] = [];
  for (let i = 0; i * step < max + step; i++) ticks.push(Number((i * step).toFixed(6)));
  return ticks;
}

// The same for what does not start at zero: round values around [min, max], with a little
// air on both sides, also around a line that does not move. Never below zero for values
// that are not.
export function rangeTicks(min: number, max: number, height: number): number[] {
  if (!finite(min, max, height)) return [0, 1];
  const spread = max - min;
  const flat = Math.abs(max) * 0.02 || 1;
  const from = min - (spread ? spread * 0.25 : flat);
  const to = max + (spread ? spread * 0.15 : flat);
  const lo = min >= 0 ? Math.max(0, from) : from;
  const count = Math.min(3, Math.max(1, Math.floor(height / TICK_ROOM) - 1));
  const step = niceStep((to - lo) / count);
  const ticks: number[] = [];
  for (let i = Math.floor(lo / step + 1e-9); ; i++) {
    ticks.push(Number((i * step).toFixed(6)));
    if (i * step >= to - 1e-9) return ticks;
  }
}

// Where the value of the last point is written: over it, clear of the line that leads to it.
// `from` is where the text starts; what counts is the last point and the lines that get there.
export const endLabelY = (points: { x: number; y: number }[], from: number) =>
  Math.max(12, Math.min(...points.filter((_, i) => i === points.length - 1 || points[i + 1].x > from).map((p) => p.y)) - 10);

// Each label stays beside its line unless it would touch another: `gap` is the
// least distance between two. They keep the order of the lines and never leave
// [lo, hi]. Returned in the order given.
export function spreadLabels(ys: number[], gap: number, lo: number, hi: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]);
  const out = [...ys];
  let min = lo;
  for (const i of order) {
    out[i] = Math.max(out[i], min);
    min = out[i] + gap;
  }
  let max = hi;
  for (const i of order.reverse()) {
    out[i] = Math.min(out[i], max);
    max = out[i] - gap;
  }
  return out;
}
