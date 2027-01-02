import { Link } from "react-router-dom";
import { alertDeadline, alertImport, alertSource, alertText, localDay, type CoverageAlert } from "../lib/coverage";
import { WARN } from "../lib/tone";
import { Card, CardTitle } from "./ui";

// Months whose statement or invoice is missing or was imported halfway, each with the
// account or card it is of, leading to where its file is imported. Apart from GapWarnings,
// which tells a hole inside what was imported.
export default function StatementAlerts({ items }: { items: CoverageAlert[] }) {
  if (!items.length) return null;
  const today = localDay(new Date());
  return (
    <Card className="p-4">
      <CardTitle>Falta importar</CardTitle>
      <div role="status">
        <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
          {items.map((a) => (
            <li key={a.key} data-item={a.key}>
              <Link
                to={alertImport(a)}
                className="-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-2 text-sm tabular-nums hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
              >
                <span className="min-w-0">
                  <span className={`block ${a.state === "open" ? "text-neutral-500 dark:text-neutral-400" : WARN}`}>
                    {alertText(a, today)}
                  </span>
                  <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                    {[alertSource(a), alertDeadline(a)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span aria-hidden="true" className="shrink-0 text-neutral-500 dark:text-neutral-400">→</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
