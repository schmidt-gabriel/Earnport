// Vertical positions of the labels at the end of the lines of a chart. Pure.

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
