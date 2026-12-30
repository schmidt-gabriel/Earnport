import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useArrival } from "../lib/useArrival";
import { collectionQuery, reload } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { batchFailure, isUnreachable } from "../lib/errors";
import { loadOf } from "../lib/load";
import { irrfRewrites } from "../lib/distributions";
import { useSubmit } from "../lib/useSubmit";
import { useYear } from "../lib/year";
import type { ProfitDistribution } from "../lib/types";
import {
  IRRF_MONTHLY_LIMIT,
  IRRF_START_YEAR,
  irrfDivergences,
  irrfShare,
  isPersonalDistribution,
  notesAfterEdit,
} from "../lib/types";
import { brl, fmtDate, num, pb, toDateInput, fromDateInput } from "../lib/pb";
import CompanyHeader from "../components/CompanyHeader";
import { LoadCard } from "../components/loading";
import { Button, Card, ErrorText, Field, FormActions, Input, Modal, MoneyInput, TableCard } from "../components/ui";

const ANNUAL_LIMIT = 600000; // yearly quota; above it the IRRF stops being refundable
const yearOf = (d: string) => d.slice(0, 4);
const monthOf = (d: string) => d.slice(0, 7);

const listQuery = collectionQuery<ProfitDistribution>("profit_distributions", { sort: "-month" });

const empty = { month: "", amount: "", notes: "" };

export default function ProfitDistributions() {
  const list = useQuery(listQuery);
  const qc = useQueryClient();
  // Saving the form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProfitDistribution | null>(null);
  const [form, setForm] = useState<Record<string, string>>(empty);
  const [searchParams, setSearchParams] = useSearchParams();

  // Reacts to the query string, not just to mounting: the sidebar "+" links
  // here with ?new=1, and it has to open the form even when this page is
  // already the one on screen.
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      openNew();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // The withholding belongs to the month, not to the record, so a change of one record
  // rewrites the share of the others. All in one transaction, over what is stored now:
  // saved apart, a failure halfway would leave the month with wrong shares.
  async function change(id: string, data?: Record<string, unknown> & { month: string; amount: number }) {
    const stored = await qc.fetchQuery({ ...listQuery, retry: false });
    const batch = pb.createBatch();
    const records = batch.collection("profit_distributions");
    if (data) {
      const all = { ...data, irrf: irrfShare(data.month, data.amount, stored, id) };
      if (editing) records.update(id, all);
      else records.upsert({ id, ...all }); // stored already when the answer to the first try was lost
    } else if (stored.some((d) => d.id === id)) records.delete(id);
    else return; // the same, for a delete
    for (const other of irrfRewrites(stored, { id, saved: data })) records.update(other.id, { irrf: other.irrf });
    try {
      await batch.send();
    } catch (error) {
      if (isUnreachable(error)) reload(qc, "profit_distributions"); // maybe saved all the same
      throw error;
    }
    await reload(qc, "profit_distributions");
  }

  function openNew() {
    setEditing(null);
    setForm(empty);
    saving.reset();
    setOpen(true);
  }
  function openEdit(d: ProfitDistribution) {
    setEditing(d);
    setForm({
      month: toDateInput(d.month),
      amount: String(d.amount),
      notes: d.notes ?? "",
    });
    saving.reset();
    setOpen(true);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = {
      month: fromDateInput(form.month),
      amount: Number(form.amount),
      notes: editing ? notesAfterEdit(editing, form.month, form.notes) : form.notes,
    };
    const done = await saving.run(() => change(editing?.id ?? saving.recordId, data), (e) =>
      batchFailure("Não foi possível salvar a distribuição.", e),
    );
    if (done) setOpen(false);
  }

  function removeOne(d: ProfitDistribution) {
    if (!confirmDelete(`distribuição de ${fmtDate(d.month)}, ${brl(d.amount)}`)) return;
    deleting.run(() => change(d.id), (e) => batchFailure("Não foi possível excluir a distribuição.", e));
  }

  const load = loadOf(list);
  const { year, setPeriod } = useYear();
  useArrival(!!list.data, (p, id) => {
    if (p) setPeriod(p);
    const found = list.data?.find((d) => d.id === id);
    if (found) openEdit(found);
    return !!found;
  });
  const rows = (list.data ?? []).filter((d) => yearOf(d.month) === String(year));

  // Annual total of the selected year, for the R$600k quota.
  const byYear: Record<string, number> = {};
  rows.forEach((d) => {
    const y = yearOf(d.month);
    byYear[y] = (byYear[y] ?? 0) + d.amount;
  });

  // Monthly totals: both the R$50k threshold and the 10% apply to the month as
  // a whole, so a month split across records is judged by its sum.
  const byMonth: Record<string, number> = {};
  rows.forEach((d) => {
    byMonth[monthOf(d.month)] = (byMonth[monthOf(d.month)] ?? 0) + d.amount;
  });

  // The stored value is what we report; flag it when it does not match the 10%
  // rule so a stale or missing one is visible.
  const divergent = new Map(irrfDivergences(list.data ?? []).map((x) => [x.distribution.id, x.expected]));

  // What the rule charges for what is currently typed in the form.
  const formIrrf = irrfShare(form.month, Number(form.amount), list.data ?? [], editing?.id);

  return (
    <div className="space-y-6">
      <CompanyHeader annual title="Distribuição de Lucros">
        <Button disabled={load.status !== "ready"} onClick={openNew}>+ Adicionar</Button>
      </CompanyHeader>

      {Object.entries(byYear)
        .filter(([yr]) => Number(yr) >= IRRF_START_YEAR)
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([yr, total]) => {
          const over = total > ANNUAL_LIMIT;
          const pct = Math.min(100, (total / ANNUAL_LIMIT) * 100);
          return (
            <Card key={yr} className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  Cota anual · {yr}
                </p>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    over
                      ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400"
                      : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                  }`}
                >
                  {over ? "Acima de R$600k" : "Dentro da cota"}
                </span>
              </div>
              <p
                className={`mt-1 text-2xl font-semibold ${
                  over ? "text-red-600 dark:text-red-400" : "text-neutral-900 dark:text-neutral-100"
                }`}
              >
                {brl(total)}
                <span className="text-sm font-normal text-neutral-400 dark:text-neutral-500">
                  {" "}
                  de {brl(ANNUAL_LIMIT)}
                </span>
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className={`h-full ${over ? "bg-red-500" : "bg-emerald-500"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </Card>
          );
        })}

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="as distribuições" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Mês</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3 text-right">Cota restante no mês</th>
              <th className="px-4 py-3 text-right">IRRF retido</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const applies = Number(yearOf(d.month)) >= IRRF_START_YEAR;
              const monthTotal = byMonth[monthOf(d.month)] ?? 0;
              const cota = IRRF_MONTHLY_LIMIT - monthTotal;
              const negative = applies && cota < 0;
              const irrf = d.irrf ?? 0;
              const expected = divergent.get(d.id);
              return (
                <tr key={d.id} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td data-cell="main" className="px-4 py-3 font-medium">
                    {fmtDate(d.month)}
                  </td>
                  <td data-cell="value" className="px-4 py-3 text-right">{brl(d.amount)}</td>
                  <td
                    data-label="Cota restante"
                    className={`px-4 py-3 text-right ${
                      negative
                        ? "font-medium text-red-600 dark:text-red-400"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    {applies ? brl(cota) : "—"}
                  </td>
                  <td data-label="IRRF" className="px-4 py-3 text-right">
                    {applies ? (
                      <>
                        <span
                          className={
                            irrf > 0
                              ? "font-medium text-amber-600 dark:text-amber-400"
                              : "text-neutral-600 dark:text-neutral-400"
                          }
                        >
                          {brl(irrf)}
                        </span>
                        {expected !== undefined && (
                          <span className="block text-xs text-neutral-400 dark:text-neutral-500">
                            regra: {brl(expected)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-neutral-600 dark:text-neutral-400">—</span>
                    )}
                  </td>
                  <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                    <Button variant="ghost" onClick={() => openEdit(d)}>
                      Editar
                    </Button>
                    <Button variant="danger" onClick={() => removeOne(d)}>
                      Excluir
                    </Button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-neutral-400 dark:text-neutral-500">
                  Nenhuma distribuição registrada em {year}.
                </td>
              </tr>
            )}
          </tbody>
        </TableCard>
      )}

      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        A cota restante é derivada (R$ {num(IRRF_MONTHLY_LIMIT)} − total do mês).
        Quando fica negativa, o mês excede R$50k e há retenção de 10% sobre o mês inteiro
        (restituível no IRPF se o ano ficar abaixo de R$600k). O <strong>IRRF retido</strong> é
        calculado pela regra, nunca digitado: cada registro carrega a sua parte do mês, e
        salvar ou excluir um deles reescreve a parte dos outros do mesmo mês. Se algum registro
        antigo ficou com valor diferente, a linha mostra o esperado ao lado.
      </p>

      {open && (
        <Modal
          title={editing ? "Editar distribuição" : "Nova distribuição"}
          busy={saving.saving}
          onClose={() => setOpen(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            <Field label="Mês">
              <Input
                type="date"
                required
                value={form.month}
                onChange={(e) => setForm({ ...form, month: e.target.value })}
              />
            </Field>
            <Field label="Valor (BRL)">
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
                  : "Mês isento: abaixo de R$50k ou anterior a 2026."}
              </p>
            </div>
            {/* The note of a personal distribution ties it to the Conta: never shown, and kept while the date is before 2026. */}
            {!(editing && isPersonalDistribution(editing)) && (
              <Field label="Observação">
                <Input
                  maxLength={500}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </Field>
            )}
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
