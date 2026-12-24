import type { CoverageAlert } from "../lib/coverage";
import { MONTHS } from "../lib/period";
import { WARN, dayMonth } from "./statements";
import { Card } from "./ui";

// "2026-11" -> "Novembro", with the year when it is not the current one.
const monthName = (month: string) => {
  const year = month.slice(0, 4);
  const name = MONTHS[Number(month.slice(5, 7)) - 1];
  return year === String(new Date().getFullYear()) ? name : `${name}/${year}`;
};

const downloadNote = (download?: string) => {
  if (!download) return "";
  if (download === "part") return ", o banco só tem uma parte";
  if (download === "gone") return ", o banco não exporta mais";
  return `, baixe até ${dayMonth(download)}`;
};

function textOf({ source, month, state, lastDay, download }: CoverageAlert) {
  const name = monthName(month);
  if (source === "invoice") {
    return state === "missing" ? `Fatura de ${name} não importada` : `Fatura de ${name} importada antes de fechar`;
  }
  if (state === "open") return `${name} ainda sem extrato`;
  return `${name} ${state === "partial" ? `só até ${dayMonth(lastDay)}` : "sem extrato"}${downloadNote(download)}`;
}

// Months whose statement or invoice is missing or was imported halfway. Apart
// from GapWarnings, which tells a hole inside what was imported.
export default function StatementAlerts({ items }: { items: CoverageAlert[] }) {
  if (!items.length) return null;
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Falta importar</h2>
      <ul role="status" className="mt-2 space-y-1 text-sm tabular-nums">
        {items.map((a) => (
          <li key={a.key} className={a.state === "open" ? "text-neutral-500 dark:text-neutral-400" : WARN}>
            {textOf(a)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
