import type { Investment } from "../lib/invest";
import { brl, fmtDate } from "../lib/pb";
import { redemptionTotals, type Redemption } from "../lib/titles";
import { resultTone } from "../lib/tone";
import { TieButton } from "./origin";
import { Button, TableCard } from "./ui";

/** Dismisses a credit that will never be in the statement. */
export const ELSEWHERE = "Caiu em outra conta";

const orDash = (value: number | null) => (value === null ? "—" : brl(value));

/** The titles already redeemed, below the cards of their page. */
export function RedeemedTable({
  rows,
  onEdit,
  onRemove,
  onFind,
}: {
  rows: Redemption[];
  onEdit: (inv: Investment) => void;
  onRemove: (inv: Investment) => void;
  onFind: (inv: Investment) => void; // looks for its credit again
}) {
  const total = redemptionTotals(rows);
  return (
    <TableCard title="Resgatados">
      <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
        <tr>
          <th className="px-4 py-3 text-left">Título</th>
          <th className="px-4 py-3 text-left">Resgate</th>
          <th className="px-4 py-3 text-right">Aplicado</th>
          <th className="px-4 py-3 text-right">Recebido</th>
          <th className="px-4 py-3 text-right">Resultado</th>
          <th className="px-4 py-3" />
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map(({ investment: inv, date, amount, received, result }) => (
          <tr key={inv.id} className="border-t border-neutral-100 dark:border-neutral-800">
            <td data-cell="main" className="px-4 py-3 font-medium">
              {inv.name}
              {inv.credit_elsewhere && received === null && (
                <span className="block text-xs font-normal text-neutral-500 dark:text-neutral-400">
                  {ELSEWHERE} · <TieButton onClick={() => onFind(inv)}>Desfazer</TieButton>
                </span>
              )}
            </td>
            <td className="px-4 py-3">{fmtDate(date)}</td>
            <td data-label="Aplicado" className="px-4 py-3 text-right">{brl(amount)}</td>
            <td data-cell="value" className="px-4 py-3 text-right">{orDash(received)}</td>
            <td data-label="Resultado" className="px-4 py-3 text-right">
              <span className={result === null ? "" : resultTone(result)}>{orDash(result)}</span>
            </td>
            <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
              <Button variant="ghost" onClick={() => onEdit(inv)}>Editar</Button>
              <Button variant="danger" onClick={() => onRemove(inv)}>Excluir</Button>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot className="bg-neutral-50 font-semibold tabular-nums dark:bg-neutral-800/50">
        <tr className="border-t border-neutral-200 dark:border-neutral-700">
          <td data-cell="main" className="px-4 py-3">Total</td>
          <td />
          <td data-label="Aplicado" className="px-4 py-3 text-right">{brl(total.amount)}</td>
          <td data-cell="value" className="px-4 py-3 text-right">{orDash(total.received)}</td>
          <td data-label="Resultado" className="px-4 py-3 text-right">{orDash(total.result)}</td>
          <td />
        </tr>
      </tfoot>
    </TableCard>
  );
}
