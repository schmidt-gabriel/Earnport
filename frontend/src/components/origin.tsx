import { useState, type ButtonHTMLAttributes } from "react";
import type { BrokerTransaction } from "../lib/account";
import { NO_ASSET } from "../lib/assets";
import { NO_ANSWER, QUESTION, likeliest, type Candidate } from "../lib/origin";
import { brl, fmtDate } from "../lib/pb";
import { useSubmit } from "../lib/useSubmit";
import { Button, ErrorText, Modal } from "./ui";

// The answer to which title or fund a line of the broker's statement is of (lib/origin.ts).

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

/** The likeliest assets of a line, one tap each. */
export function OriginChips({
  line,
  candidates,
  disabled,
  onTie,
  onMore,
}: {
  line: BrokerTransaction;
  candidates: Candidate[];
  disabled: boolean;
  onTie: (link: string) => void;
  onMore: () => void;
}) {
  const few = likeliest(line, candidates);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {few.map((c) => (
        <button key={c.id} type="button" className={chip} disabled={disabled} onClick={() => onTie(c.id)}>
          {c.name}
          {c.amount !== undefined && ` · ${brl(c.amount)}`}
        </button>
      ))}
      {candidates.length > few.length && (
        <button type="button" className={chip} disabled={disabled} onClick={onMore}>Outro...</button>
      )}
      <button type="button" className={chip} disabled={disabled} onClick={() => onTie(NO_ASSET)}>{NO_ANSWER}</button>
    </div>
  );
}

/** Every asset a line may be of, to answer, change or undo. */
export function OriginModal({
  line,
  candidates,
  current,
  onTie,
  onClose,
}: {
  line: BrokerTransaction;
  candidates: Candidate[];
  current: string; // "" while nobody answered
  onTie: Tie;
  onClose: () => void;
}) {
  const { saving, error, run } = useSubmit();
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
    <Modal title={QUESTION} busy={saving} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex justify-between gap-4 text-sm tabular-nums">
          <div className="min-w-0">
            <p className="break-words">{line.description}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(line.date)}</p>
          </div>
          <p className="shrink-0 font-medium">{brl(line.amount)}</p>
        </div>
        <ul className="-mx-3 space-y-1">
          {candidates.map((c) =>
            option(c.id, c.name, c.amount === undefined ? "FII" : `${brl(c.amount)}${c.maturity ? ` · vence ${fmtDate(c.maturity)}` : ""}`),
          )}
          {option(NO_ASSET, NO_ANSWER)}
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
