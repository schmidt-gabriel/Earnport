import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { irrfAfter } from "../lib/distributions";
import { batchFailure, isUnreachable } from "../lib/errors";
import { brl, fromDateInput, pb, toDateInput } from "../lib/pb";
import { irrfShare, isPersonalDistribution, notesAfterEdit, type ProfitDistribution } from "../lib/types";
import { RECENT, collectionQuery, reload, useCollection } from "../lib/useCollection";
import { useSubmit } from "../lib/useSubmit";
import { Field, FormActions, Input, Modal, MoneyInput } from "./ui";

const listQuery = collectionQuery<ProfitDistribution>("profit_distributions", { sort: "month" });

// The withholding belongs to the month, not to the record, so a change of one record
// rewrites the share of the others. All in one transaction, over what is stored now:
// saved apart, a failure halfway would leave the month with wrong shares.
export function useProfitChange() {
  const qc = useQueryClient();
  return async (
    id: string,
    data?: Record<string, unknown> & { month: string; amount: number },
    isNew = false,
  ) => {
    const stored = await qc.fetchQuery({ ...listQuery, retry: false });
    const batch = pb.createBatch();
    const records = batch.collection("profit_distributions");
    const irrf = irrfAfter(stored, { id, saved: data });
    if (data) {
      const all = { ...data, irrf: irrf.own };
      if (isNew) records.upsert({ id, ...all }); // stored already when the answer to the first try was lost
      else records.update(id, all);
    } else if (stored.some((d) => d.id === id)) records.delete(id);
    else return; // the same, for a delete
    for (const other of irrf.others) records.update(other.id, { irrf: other.irrf });
    try {
      await batch.send();
    } catch (error) {
      if (isUnreachable(error)) reload(qc, "profit_distributions"); // maybe saved all the same
      throw error;
    }
    await reload(qc, "profit_distributions");
  };
}

// The form of Distribuição de Lucros, which Pendências opens too: `editing` or a new one
// starting on `date`.
export function ProfitForm({
  editing,
  date = "",
  onClose,
}: {
  editing?: ProfitDistribution;
  date?: string;
  onClose: () => void;
}) {
  const { list } = useCollection<ProfitDistribution>("profit_distributions", { sort: "month", staleTime: RECENT });
  const change = useProfitChange();
  const saving = useSubmit();
  const [form, setForm] = useState<Record<string, string>>(() =>
    editing
      ? { month: toDateInput(editing.month), amount: String(editing.amount), notes: editing.notes ?? "" }
      : { month: date, amount: "", notes: "" },
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = {
      month: fromDateInput(form.month),
      amount: Number(form.amount),
      notes: editing ? notesAfterEdit(editing, form.month, form.notes) : form.notes,
    };
    const done = await saving.run(() => change(editing?.id ?? saving.recordId, data, !editing), (e) =>
      batchFailure("Não foi possível salvar a distribuição.", e),
    );
    if (done) onClose();
  }

  // What the rule charges for what is currently typed in the form.
  const formIrrf = irrfShare(form.month, Number(form.amount), list.data ?? [], editing?.id ?? saving.recordId);

  return (
    <Modal
      title={editing ? "Editar distribuição" : "Nova distribuição"}
      busy={saving.saving}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Data">
          <Input
            type="date"
            required
            value={form.month}
            onChange={(e) => setForm({ ...form, month: e.target.value })}
          />
        </Field>
        <Field label="Valor (R$)">
          <MoneyInput
            required
            value={form.amount}
            onChange={(n) => setForm({ ...form, amount: n === null ? "" : String(n) })}
          />
        </Field>
        {/* Derivado, nunca digitado: a retenção é 10% do mês inteiro e cada
            registro carrega a sua parte dele, então digitar um valor aqui
            só criaria divergência com a regra. */}
        <div className="rounded-lg bg-neutral-50 px-3 py-2.5 dark:bg-neutral-800/50">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
              IRRF retido
            </span>
            <span
              className={`text-lg font-semibold tabular-nums ${
                formIrrf > 0
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-neutral-500 dark:text-neutral-400"
              }`}
            >
              {brl(formIrrf)}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-neutral-400 dark:text-neutral-500">
            {formIrrf > 0
              ? "10% sobre o mês inteiro (DARF cód. 1841)."
              : "Mês isento: até R$ 50k ou anterior a 2026."}
          </p>
        </div>
        {/* The note of a personal distribution ties it to the Conta: never shown, and kept while the date is before 2026. */}
        {!(editing && isPersonalDistribution(editing)) && (
          <Field label="Observação" optional>
            <Input
              maxLength={500}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
        )}
        <FormActions saving={saving.saving} error={saving.error} onCancel={onClose} />
      </form>
    </Modal>
  );
}
