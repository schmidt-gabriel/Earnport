import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useArrival } from "../lib/useArrival";
import { collectionQuery, reload } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { localDay } from "../lib/coverage";
import { isOver, limitNote } from "../lib/limits";
import { WARN } from "../lib/tone";
import { batchFailure, isUnreachable } from "../lib/errors";
import { loadOf } from "../lib/load";
import { irrfAfter } from "../lib/distributions";
import { useSubmit } from "../lib/useSubmit";
import { useYear } from "../lib/year";
import type { ProfitDistribution } from "../lib/types";
import {
  IRRF_ANNUAL_LIMIT,
  IRRF_MONTHLY_LIMIT,
  IRRF_START_YEAR,
  irrfDivergences,
  irrfShare,
  isPersonalDistribution,
  notesAfterEdit,
} from "../lib/types";
import { newDate } from "../lib/period";
import { brl, fmtDate, pb, toDateInput, fromDateInput } from "../lib/pb";
import CompanyHeader from "../components/CompanyHeader";
import { LoadCard } from "../components/loading";
import {
  AddButton,
  Badge,
  Button,
  Card,
  EmptyRow,
  ErrorText,
  Field,
  FormActions,
  Input,
  Modal,
  MoneyInput,
  TableCard,
} from "../components/ui";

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
    const irrf = irrfAfter(stored, { id, saved: data });
    if (data) {
      const all = { ...data, irrf: irrf.own };
      if (editing) records.update(id, all);
      else records.upsert({ id, ...all }); // stored already when the answer to the first try was lost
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
  }

  function openNew() {
    setEditing(null);
    setForm({ ...empty, month: newDate(period.slice(0, 4), localDay(new Date())) });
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
  const { period, year, setPeriod } = useYear();
  useArrival(!!list.data, (p, id) => {
    if (p) setPeriod(p);
    const found = list.data?.find((d) => d.id === id);
    if (found) openEdit(found);
    return !!found;
  });
  const rows = (list.data ?? []).filter((d) => yearOf(d.month) === period.slice(0, 4));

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

  const totalIrrf = rows.reduce((s, d) => s + (d.irrf ?? 0), 0);

  // What the rule charges for what is currently typed in the form.
  const formIrrf = irrfShare(form.month, Number(form.amount), list.data ?? [], editing?.id ?? saving.recordId);

  return (
    <div className="space-y-6">
      <CompanyHeader annual title="Distribuição de Lucros">
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
      </CompanyHeader>

      {Object.entries(byYear)
        .filter(([yr]) => Number(yr) >= IRRF_START_YEAR)
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([yr, total]) => {
          const over = isOver(total, IRRF_ANNUAL_LIMIT);
          const pct = Math.min(100, (total / IRRF_ANNUAL_LIMIT) * 100);
          return (
            <Card key={yr} className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  Cota anual · {yr}
                </p>
                <Badge tone={over ? "warn" : "good"}>{over ? "Acima da cota" : "Dentro da cota"}</Badge>
              </div>
              <p
                className={`mt-1 text-2xl font-semibold ${
                  over ? WARN : "text-neutral-900 dark:text-neutral-100"
                }`}
              >
                {brl(total)}
                <span className="text-sm font-normal text-neutral-400 dark:text-neutral-500">
                  {" "}
                  de {brl(IRRF_ANNUAL_LIMIT)}
                </span>
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className={`h-full ${over ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-2 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                {limitNote(total, IRRF_ANNUAL_LIMIT)}
              </p>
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
              <th className="px-4 py-3 text-left">Data</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3 text-right">Cota do mês</th>
              <th className="px-4 py-3 text-right">IRRF retido</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const applies = Number(yearOf(d.month)) >= IRRF_START_YEAR;
              const monthTotal = byMonth[monthOf(d.month)] ?? 0;
              const over = applies && isOver(monthTotal, IRRF_MONTHLY_LIMIT);
              const irrf = d.irrf ?? 0;
              const expected = divergent.get(d.id);
              return (
                <tr key={d.id} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td data-cell="main" className="px-4 py-3 font-medium">
                    {fmtDate(d.month)}
                  </td>
                  <td data-cell="value" className="px-4 py-3 text-right">{brl(d.amount)}</td>
                  <td
                    className={`px-4 py-3 text-right ${applies ? "" : "max-lg:hidden"} ${
                      over ? `font-medium ${WARN}` : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    {applies ? limitNote(monthTotal, IRRF_MONTHLY_LIMIT) : "—"}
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
              <EmptyRow columns={5} message={`Nenhuma distribuição registrada em ${year}.`}>
                <AddButton onClick={openNew} />
              </EmptyRow>
            )}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
            <tr className="border-t border-neutral-200 dark:border-neutral-700">
              <td data-cell="main" className="px-4 py-3">Total</td>
              <td data-cell="value" className="px-4 py-3 text-right">{brl(rows.reduce((s, d) => s + d.amount, 0))}</td>
              <td />
              <td data-label="IRRF" className="px-4 py-3 text-right">{year >= IRRF_START_YEAR ? brl(totalIrrf) : null}</td>
              <td />
            </tr>
          </tfoot>
        </TableCard>
      )}

      <p className="text-xs text-neutral-400 dark:text-neutral-500">
        A cota é de R$ 50k por mês, somados todos os registros. Acima dela há retenção de
        10% sobre o mês inteiro (restituível no IRPF se o ano ficar abaixo de R$ 600k). O <strong>IRRF retido</strong> é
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
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
