import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  KIND_LABEL,
  MARK_LABEL,
  companyKey,
  companyParty,
  correctionFor,
  daysApart,
  isMark,
  recordDate,
  standingLink,
  taxExpense,
  type CompanyMatch,
  type CompanyRecord,
  type CompanyTransaction,
  type Mark,
  type RecordKind,
} from "../lib/companyAccount";
import { brl, fmtDate } from "../lib/pb";
import { WARN } from "../lib/tone";
import { RECENT } from "../lib/useCollection";
import { useCompanyRelations } from "../lib/useCompanyRelations";
import { useSubmit } from "../lib/useSubmit";
import NewCompanyRecord from "./NewCompanyRecord";
import { Button, ErrorText, Field, Modal, Select } from "./ui";

const LINK_DAYS = 62; // records offered around a transaction

type Correction = NonNullable<ReturnType<typeof correctionFor>>;

function LinkModal({
  match,
  records,
  transactions,
  byName,
  onClose,
  onAdd,
  onSave,
}: {
  match: CompanyMatch;
  records: CompanyRecord[];
  transactions: CompanyTransaction[];
  byName?: Mark; // what its name is marked as
  onClose: () => void;
  onAdd: (proLabore?: number) => void;
  onSave: (link: string, wholeName: boolean, correction: Correction | null) => Promise<unknown>;
}) {
  const t = match.transaction;
  // Covered by a personal distribution, its mark is still what it goes by.
  const unrelated = !match.record || !!match.record.personal;
  const own = standingLink(t, records);
  const [link, setLink] = useState(own || (unrelated && byName) || "");
  const [wholeName, setWholeName] = useState(!own);
  const { saving, error, run } = useSubmit();
  const offered = records
    .filter((r) => r.key === own || (r.amounts[0] > 0 === t.amount > 0 && daysApart(r.date, t.date) <= LINK_DAYS))
    .sort((a, b) => daysApart(a.date, t.date) - daysApart(b.date, t.date));

  const chosen = records.find((r) => r.key === link);
  // Back to automatic from a choice of its own: what it will find is not known yet.
  const correction = isMark(link) || (!link && own) ? null : correctionFor(match, transactions, chosen);

  async function save(correct: boolean) {
    if (await run(() => onSave(link, wholeName, correct ? correction : null), "Não foi possível salvar.")) onClose();
  }

  return (
    <Modal title="Relacionar" busy={saving} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(false);
        }}
        className="space-y-4"
      >
        <div className="flex justify-between gap-4 text-sm tabular-nums">
          <div className="min-w-0">
            <p>{companyParty(t.description)}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</p>
          </div>
          <p className="shrink-0 font-medium">{brl(t.amount)}</p>
        </div>
        <Field label="Registro">
          <Select value={link} onChange={(e) => setLink(e.target.value)}>
            <option value="">Automático{!own && match.record && !unrelated ? `: ${match.record.label}` : ""}</option>
            <option value="none">{MARK_LABEL.none}</option>
            {t.amount < 0 && <option value="personal">{MARK_LABEL.personal}</option>}
            {(Object.keys(KIND_LABEL) as RecordKind[]).map((kind) => {
              const list = offered.filter((r) => r.kind === kind);
              return list.length ? (
                <optgroup key={kind} label={KIND_LABEL[kind]}>
                  {list.map((r) => (
                    <option key={r.key} value={r.key}>
                      {recordDate(r)} · {r.label} · {brl(Math.abs(r.amounts[0]))}{r.elsewhere && " · Outra conta"}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </Select>
        </Field>
        {isMark(link) && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={wholeName} onChange={(e) => setWholeName(e.target.checked)} />
            Todos com este nome
          </label>
        )}
        {link === "" && byName && !own && (
          <p className={`text-sm ${WARN}`}>Volta a conferir todos deste nome.</p>
        )}
        <ErrorText>{error}</ErrorText>
        {correction && (
          <div className="space-y-1 text-sm tabular-nums">
            <p className="flex justify-between gap-4">
              <span className="text-neutral-500 dark:text-neutral-400">Registrado</span>
              {brl(correction.registered)}
            </p>
            <p className="flex justify-between gap-4">
              <span className="text-neutral-500 dark:text-neutral-400">No extrato</span>
              {brl(correction.paid)}
            </p>
            <p className={`pt-1 ${WARN}`}>Corrigir o registro para {brl(correction.paid)}?</p>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {unrelated && !match.refunded && (
            <Button type="button" variant="ghost" className="mr-auto -ml-3" disabled={saving} onClick={() => onAdd()}>
              {t.amount < 0 ? "Adicionar despesa" : "Adicionar nota"}
            </Button>
          )}
          {match.record?.kind === "profit_distributions" && match.difference < 0 && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto -ml-3"
              disabled={saving}
              onClick={() => onAdd(-match.difference)}
            >
              Adicionar pró-labore
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
          {correction ? (
            <>
              <Button type="submit" variant="ghost" disabled={saving}>Manter</Button>
              <Button type="button" disabled={saving} onClick={() => save(true)}>
                {saving ? "Salvando..." : "Corrigir"}
              </Button>
            </>
          ) : (
            <Button type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

// What settles an entry of the company's statement, on Conta and in Pendências: the record
// it is related to or, with `add` or when asked there, the form of the one missing.
export function CompanyLink({ id, add = false, onClose }: { id: string; add?: boolean; onClose: () => void }) {
  const { transactions, rules, imports, expenses, taxes, related } = useCompanyRelations(RECENT);
  const { records, matches } = related;
  const found = matches.find((m) => m.transaction.id === id);
  // Gone from a list loaded again meanwhile, it stays for the form to say it could not save.
  const [first] = useState(found);
  const match = found ?? first;
  const [adding, setAdding] = useState<{ transaction: CompanyTransaction; proLabore?: number } | null>(
    add && match ? { transaction: match.transaction } : null,
  );
  const qc = useQueryClient();
  const ruleOf = (t: CompanyTransaction) => (rules.list.data ?? []).find((r) => r.party === companyKey(t));

  // A mark goes to the name or to this transaction only. The name's own mark is
  // undone from a transaction that follows it, by going back to automatic or by
  // keeping that mark just there; an exception leaves the others as they are.
  async function saveLink(t: CompanyTransaction, link: string, wholeName: boolean, correction: Correction | null) {
    if (correction) {
      const id = correction.record.key.split(":")[1];
      if (correction.record.kind === "expenses") {
        await expenses.update.mutateAsync({ id, data: { amount: correction.paid } });
      } else {
        const usd = imports.list.data?.find((i) => i.id === id)?.amount_usd ?? 0;
        // The effective rate is BRL received / USD sent, as in Notas Fiscais.
        await imports.update.mutateAsync({ id, data: { amount_brl: correction.paid, rate: usd > 0 ? correction.paid / usd : 0 } });
        void qc.invalidateQueries({ queryKey: ["tax"] }); // expected from the invoices
      }
    }
    const rule = ruleOf(t);
    const named = isMark(link) && wholeName;
    if (named && !rule) await rules.create.mutateAsync({ party: companyKey(t), mark: link });
    if (named && rule && rule.mark !== link) await rules.update.mutateAsync({ id: rule.id, data: { mark: link } });
    if (rule && !named && !standingLink(t, records) && (link === "" || link === rule.mark)) {
      await rules.remove.mutateAsync(rule.id);
    }
    const own = named ? "" : link;
    if ((t.link ?? "") !== own) await transactions.update.mutateAsync({ id: t.id, data: { link: own } });
  }

  if (adding) {
    return <NewCompanyRecord {...adding} tax={taxExpense(adding.transaction, taxes.list.data ?? [])} onClose={onClose} />;
  }
  if (!match) return null;
  const t = match.transaction;
  return (
    <LinkModal
      match={match}
      records={records}
      transactions={transactions.list.data ?? []}
      byName={ruleOf(t)?.mark}
      onClose={onClose}
      onAdd={(proLabore) => setAdding({ transaction: t, proLabore })}
      onSave={(link, wholeName, correction) => saveLink(t, link, wholeName, correction)}
    />
  );
}
