import { useState, type ButtonHTMLAttributes } from "react";
import type { BrokerTransaction } from "../lib/account";
import { localDay } from "../lib/coverage";
import type { FiiHolding } from "../lib/fiis";
import type { Investment, Rates } from "../lib/invest";
import { NO_ASSET, answersOf } from "../lib/links";
import { NO_ANSWER, QUESTION, candidatesFor, doubtOf, type Candidate } from "../lib/origin";
import { brl, fmtDate } from "../lib/pb";
import { titleStates } from "../lib/titles";
import { RECENT, useCollection } from "../lib/useCollection";
import { useSubmit } from "../lib/useSubmit";
import { useRates } from "./invest";
import { Button, ErrorText, Modal } from "./ui";

// The answer to which title or fund a line of the broker's statement is of (lib/origin.ts).

/** Answers in one tap; `last` tells what was just answered, to be undone. */
export function useAnswer() {
  const { saving, error, run } = useSubmit();
  const [last, setLast] = useState<{ text: string; undo: () => Promise<unknown> } | null>(null);
  const save = (write: () => Promise<unknown>) => run(write, "Não foi possível salvar.");
  return {
    saving,
    error,
    last,
    async answer(text: string, write: () => Promise<unknown>, undo: () => Promise<unknown>) {
      if (await save(write)) setLast({ text, undo });
    },
    async undo() {
      if (last && (await save(last.undo))) setLast(null);
    },
  };
}

const DOUBT = {
  above: (value: string, name: string) => `${value} é bem mais do que ${name} valeria. Ligar mesmo assim?`,
  part: (value: string, name: string) =>
    `${name} sai da carteira como resgatado por ${value}, menos do que vale. Se foi só uma parte, cancele e responda "${NO_ANSWER}". Ligar?`,
};

/** Asks first when the credit does not look like the redemption of the whole title. */
export const confirmTie = (line: BrokerTransaction, inv: Investment | undefined, rates: Rates) => {
  const doubt = inv && doubtOf(line, inv, rates);
  return !doubt || window.confirm(DOUBT[doubt](brl(line.amount), inv.name));
};

export function TieButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="text-xs font-medium text-neutral-700 underline underline-offset-2 disabled:opacity-50 max-lg:min-h-10 dark:text-neutral-300"
      {...props}
    />
  );
}

export const chip =
  "rounded-full border border-neutral-300 px-3 py-1 text-left text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 max-lg:min-h-10 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800";

/** The likeliest assets of a line, one tap each. */
export function OriginChips({
  candidates,
  disabled,
  onTie,
  onMore,
}: {
  candidates: Candidate[];
  disabled: boolean;
  onTie: (link: string) => void;
  onMore: () => void;
}) {
  const few = candidates.slice(0, 3);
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
function OriginModal({
  line,
  candidates,
  current,
  confirmed,
  onTie,
  onClose,
}: {
  line: BrokerTransaction;
  candidates: Candidate[];
  current: string; // "" while nobody answered
  confirmed: (line: BrokerTransaction, link: string) => boolean;
  onTie: (line: BrokerTransaction, link: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { saving, error, run } = useSubmit();
  async function pick(link: string) {
    if (link !== current && !confirmed(line, link)) return;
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

/** That dialog with what it needs, for a line of the broker's statement. */
export function AssetOrigin({ line, onClose }: { line: BrokerTransaction; onClose: () => void }) {
  const broker = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position", staleTime: RECENT });
  const titles = useCollection<Investment>("investments_invest", { sort: "name", staleTime: RECENT }).list.data ?? [];
  const fiis = useCollection<FiiHolding>("fiis_invest", { sort: "ticker", staleTime: RECENT }).list.data ?? [];
  const { rates } = useRates(RECENT);
  const statement = broker.list.data ?? [];
  return (
    <OriginModal
      line={line}
      candidates={candidatesFor(line, titleStates(titles, statement, localDay(new Date())), fiis)}
      current={answersOf(statement, { titles, fiis }).get(line.id) ?? ""}
      confirmed={(t, link) => confirmTie(t, titles.find((i) => i.id === link), rates)}
      onTie={(t, link) => broker.update.mutateAsync({ id: t.id, data: { link } })}
      onClose={onClose}
    />
  );
}
