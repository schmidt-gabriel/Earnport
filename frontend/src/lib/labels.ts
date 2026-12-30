// The labels of the charts: what the axes say, how much room a text takes and where the
// names at the end of the lines go. Pure.
import { num } from "./numberFormat";
import { MONTH_SHORT, monthLabel } from "./period";

// The ticks of an axis, compact: the exact values are in the tooltips and the table view.
// Below ten of a unit a decimal shows when there is one ("R$ 1,5k").
const compact = (symbol: string, v: number) => {
  const size = Math.abs(v);
  const [unit, letter] = size >= 999_500 ? [1_000_000, "M"] : size >= 1000 ? [1000, "k"] : [1, ""];
  const value = size / unit;
  return `${v < 0 ? "-" : ""}${symbol}${num(value, 0, letter && value < 10 ? 1 : 0)}${letter}`;
};
export const brlTick = (v: number) => compact("R$ ", v);
export const usdTick = (v: number) => compact("$", v);

// The months of an axis: "Jan", and "Jan/26" when they are of more than one year.
export const monthTicks = (months: string[]) => {
  const oneYear = new Set(months.map((m) => m.slice(0, 4))).size < 2;
  return months.map((m) => (oneYear ? MONTH_SHORT[Number(m.slice(5, 7)) - 1] : monthLabel(m)));
};

// About how wide a text of digits and short words is, in pixels, never less than it is.
export const textWidth = (text: string, size: number) => Math.ceil(text.length * size * 0.6);

const TICK_ROOM = 26; // px, the least between two ticks

// The ticks of an axis from zero up to the first round value at or above `max`, so no
// mark is ever cut off, as many as fit `height`.
export function niceTicks(max: number, height: number): number[] {
  if (!(max > 0)) return [0, 1];
  const count = Math.min(4, Math.max(2, Math.floor(height / TICK_ROOM)));
  const mag = Math.pow(10, Math.floor(Math.log10(max / count)));
  const norm = max / count / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(Number(v.toFixed(6)));
  return ticks;
}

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
