import { alertText, localDay, type CoverageAlert } from "../lib/coverage";
import { WARN } from "./statements";
import { Card } from "./ui";

// Months whose statement or invoice is missing or was imported halfway. Apart
// from GapWarnings, which tells a hole inside what was imported.
export default function StatementAlerts({ items }: { items: CoverageAlert[] }) {
  if (!items.length) return null;
  const today = localDay(new Date());
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Falta importar</h2>
      <ul role="status" className="mt-2 space-y-1 text-sm tabular-nums">
        {items.map((a) => (
          <li key={a.key} data-item={a.key} className={a.state === "open" ? "text-neutral-500 dark:text-neutral-400" : WARN}>
            {alertText(a, today)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
