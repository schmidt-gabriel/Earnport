import { useState, type ButtonHTMLAttributes } from "react";
import type { BrokerTransaction } from "../lib/account";
import type { Investment, Rates } from "../lib/invest";
import { brl, fmtDate } from "../lib/pb";
import { NO_TITLE, candidatesFor, linkOf, redemptionTotals, type Redemption, type TitleStatus } from "../lib/titles";
import { resultTone } from "../lib/tone";
import { useSubmit } from "../lib/useSubmit";
import { Button, ErrorText, Modal, TableCard } from "./ui";

// The titles against the broker's statement: which one a line is of, and those already
// redeemed (lib/titles.ts).

const OF_NONE = "Não é de um título";

export const linkLabel = (link: string, titles: Investment[]) =>
  link === NO_TITLE ? OF_NONE : (titles.find((i) => i.id === link)?.name ?? "Sem resposta");

/** Saves the link of a line. */
export type Tie = (line: BrokerTransaction, link: string) => Promise<unknown>;

/** Ties in one tap; `last` is what was just answered, to be undone. */
export function useTie(onTie: Tie) {
  const { saving, error, run } = useSubmit();
  const [last, setLast] = useState<{ line: BrokerTransaction; link: string } | null>(null);
  async function tie(line: BrokerTransaction, link: string) {
    const undoing = last?.line === line;
    if (await run(() => onTie(line, link), "Não foi possível salvar.")) setLast(undoing ? null : { line, link });
  }
  return { tie, saving, error, last };
}

export function TieButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="text-xs font-medium text-neutral-700 underline underline-offset-2 disabled:opacity-50 max-lg:min-h-10 dark:text-neutral-300"
      {...props}
    />
  );
}

const chip =
  "rounded-full border border-neutral-300 px-3 py-1 text-left text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 max-lg:min-h-10 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800";
const FEW = 3;

/** The likeliest titles of a line, one tap each. */
export function TitleChips({
  line,
  states,
  rates,
  disabled,
  onTie,
  onMore,
}: {
  line: BrokerTransaction;
  states: TitleStatus[];
  rates: Rates;
  disabled: boolean;
  onTie: (link: string) => void;
  onMore: () => void;
}) {
  const candidates = candidatesFor(line, states, rates);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {candidates.slice(0, FEW).map((inv) => (
        <button key={inv.id} type="button" className={chip} disabled={disabled} onClick={() => onTie(inv.id)}>
          {inv.name} · {brl(inv.amount ?? 0)}
        </button>
      ))}
      {candidates.length > FEW && (
        <button type="button" className={chip} disabled={disabled} onClick={onMore}>Outro título...</button>
      )}
      <button type="button" className={chip} disabled={disabled} onClick={() => onTie(NO_TITLE)}>{OF_NONE}</button>
    </div>
  );
}

/** Every title a line may be of, to answer, change or undo. */
export function TitleModal({
  line,
  states,
  rates,
  onTie,
  onClose,
}: {
  line: BrokerTransaction;
  states: TitleStatus[];
  rates: Rates;
  onTie: Tie;
  onClose: () => void;
}) {
  const { saving, error, run } = useSubmit();
  const current = linkOf(line, states.map((s) => s.investment));
  async function pick(link: string) {
    if (link === current || (await run(() => onTie(line, link), "Não foi possível salvar."))) onClose();
  }
  const option = (link: string, name: string, detail?: string) => (
    <li key={link}>
      <button
        type="button"
        disabled={saving}
        aria-pressed={link === current}
        onClick={() => pick(link)}
        className={`flex min-h-10 w-full items-center justify-between gap-4 rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800 ${
          link === current ? "bg-neutral-100 font-medium dark:bg-neutral-800" : ""
        }`}
      >
        <span className="min-w-0 break-words">{name}</span>
        {detail && <span className="shrink-0 text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400">{detail}</span>}
      </button>
    </li>
  );
  return (
    <Modal title="De qual título?" busy={saving} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex justify-between gap-4 text-sm tabular-nums">
          <div className="min-w-0">
            <p className="break-words">{line.description}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(line.date)}</p>
          </div>
          <p className="shrink-0 font-medium">{brl(line.amount)}</p>
        </div>
        <ul className="-mx-3 space-y-1">
          {candidatesFor(line, states, rates).map((inv) =>
            option(inv.id, inv.name, `${brl(inv.amount ?? 0)}${inv.maturity ? ` · vence ${fmtDate(inv.maturity)}` : ""}`),
          )}
          {option(NO_TITLE, OF_NONE)}
        </ul>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          {current && (
            <Button type="button" variant="ghost" className="-ml-3 mr-auto" disabled={saving} onClick={() => pick("")}>
              Desfazer
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
        </div>
      </div>
    </Modal>
  );
}

const orDash = (value: number | null) => (value === null ? "—" : brl(value));

/** The titles already redeemed, below the cards of their page. */
export function RedeemedTable({
  rows,
  onEdit,
  onRemove,
}: {
  rows: Redemption[];
  onEdit: (inv: Investment) => void;
  onRemove: (inv: Investment) => void;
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
            <td data-cell="main" className="px-4 py-3 font-medium">{inv.name}</td>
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
