// Cards in two columns, each read top to bottom. An odd number leaves the last three
// for a row of their own below them, so no place is empty; one alone has no columns.
export function inColumns<T>(items: T[]): { columns: T[][]; row: T[] } {
  if (items.length < 2) return { columns: [items], row: [] };
  const paired = items.length % 2 ? items.length - 3 : items.length;
  const half = paired / 2;
  return {
    columns: paired ? [items.slice(0, half), items.slice(half, paired)] : [],
    row: items.slice(paired),
  };
}
