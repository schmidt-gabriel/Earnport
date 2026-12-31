import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollection, usePlatforms } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { localDay } from "../lib/coverage";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { useYear } from "../lib/year";
import type { ImportRecord } from "../lib/types";
import { LISTS } from "../lib/pendingLists";
import { newDate, newestFirst } from "../lib/period";
import { brl, usd, usdQuote, fmtDate, quote, toDateInput, fromDateInput } from "../lib/pb";
import CompanyHeader from "../components/CompanyHeader";
import { LoadCard } from "../components/loading";
import {
  AddButton,
  Button,
  EmptyRow,
  ErrorText,
  Field,
  FormActions,
  Input,
  Modal,
  MoneyInput,
  Select,
  TableCard,
} from "../components/ui";

const empty = { platform: "", amount_usd: "", convert_day: "", amount_brl: "", notes: "" };

export default function Imports() {
  const { list, create, update, remove } = useCollection<ImportRecord>("imports", {
    sort: LISTS.pj.imports.sort, // the list Pendências and Conta load too
  });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ImportRecord | null>(null);
  const [form, setForm] = useState<Record<string, string>>(empty);
  const [fetchingFx, setFetchingFx] = useState(false);
  const [fxError, setFxError] = useState("");
  const platforms = usePlatforms();
  // Saving the form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();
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

  // Effective rate = BRL received / USD sent (embeds the platform fee).
  const effectiveRate = (() => {
    const u = Number(form.amount_usd);
    const b = Number(form.amount_brl);
    return u > 0 && b > 0 ? b / u : 0;
  })();

  function openNew() {
    setEditing(null);
    setForm({ ...empty, convert_day: newDate(period, localDay(new Date())) });
    setFxError("");
    saving.reset();
    setOpen(true);
  }
  function openEdit(i: ImportRecord) {
    setEditing(i);
    setFxError("");
    setForm({
      platform: i.platform,
      amount_usd: String(i.amount_usd),
      convert_day: toDateInput(i.convert_day),
      amount_brl: String(i.amount_brl),
      notes: i.notes ?? "",
    });
    saving.reset();
    setOpen(true);
  }

  // Estimate the BRL received from the market rate (starting point; the user
  // then adjusts to the actual value received after the platform fee).
  async function estimateBrl() {
    setFetchingFx(true);
    setFxError("");
    try {
      const data = await usdQuote(form.convert_day);
      const u = Number(form.amount_usd);
      setForm((f) => ({ ...f, amount_brl: u > 0 ? (u * data.rate).toFixed(2) : f.amount_brl }));
    } catch {
      setFxError("Não foi possível buscar a cotação.");
    } finally {
      setFetchingFx(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = {
      platform: form.platform,
      amount_usd: Number(form.amount_usd),
      convert_day: fromDateInput(form.convert_day),
      rate: effectiveRate,
      amount_brl: Number(form.amount_brl),
      notes: form.notes,
    };
    const done = await saving.run(
      () => (editing ? update.mutateAsync({ id: editing.id, data }) : create.mutateAsync({ id: saving.recordId, ...data })),
      "Não foi possível salvar a nota.",
    );
    if (done) setOpen(false);
  }

  const { period, periodName } = useYear();
  const rows = newestFirst((list.data ?? []).filter((i) => i.convert_day.startsWith(period)), (i) => i.convert_day);
  const totalUsd = rows.reduce((s, i) => s + i.amount_usd, 0);
  const totalBrl = rows.reduce((s, i) => s + i.amount_brl, 0);

  const load = loadOf(list, platforms.list);

  function removeOne(i: ImportRecord) {
    if (!confirmDelete(`nota ${platforms.name(i.platform)}, ${fmtDate(i.convert_day)}`)) return;
    deleting.run(() => remove.mutateAsync(i.id), "Não foi possível excluir a nota.");
  }

  return (
    <div className="space-y-6">
      <CompanyHeader title="Notas Fiscais">
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
      </CompanyHeader>

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="as notas" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Data</th>
              <th className="px-4 py-3 text-left">Plataforma</th>
              <th className="px-4 py-3 text-right">Valor (USD)</th>
              <th className="px-4 py-3 text-right">Cotação</th>
              <th className="px-4 py-3 text-right">Recebido (R$)</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id} className="border-t border-neutral-100 dark:border-neutral-800">
                <td className="px-4 py-3">{fmtDate(i.convert_day)}</td>
                <td data-cell="main" className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{platforms.name(i.platform)}</td>
                <td className="px-4 py-3 text-right">{usd(i.amount_usd)}</td>
                <td data-label="a" className="px-4 py-3 text-right">{quote(i.rate)}</td>
                <td data-cell="value" className="px-4 py-3 text-right font-medium">{brl(i.amount_brl)}</td>
                <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => openEdit(i)}>
                    Editar
                  </Button>
                  <Button variant="danger" onClick={() => removeOne(i)}>
                    Excluir
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <EmptyRow columns={6} message={`Nenhuma nota registrada em ${periodName}.`}>
                <AddButton onClick={openNew} />
              </EmptyRow>
            )}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
            <tr className="border-t border-neutral-200 dark:border-neutral-700">
              <td data-cell="main" className="px-4 py-3" colSpan={2}>
                Total
              </td>
              <td className="px-4 py-3 text-right">{usd(totalUsd)}</td>
              <td />
              <td data-cell="value" className="px-4 py-3 text-right">{brl(totalBrl)}</td>
              <td />
            </tr>
          </tfoot>
        </TableCard>
      )}

      {open && (
        <Modal
          title={editing ? "Editar nota" : "Nova nota"}
          busy={saving.saving}
          onClose={() => setOpen(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            <Field label="Plataforma">
              <Select
                required
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
              >
                <option value="">Selecione...</option>
                {platforms.options(form.platform).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Valor (USD)">
              <MoneyInput
                required
                value={form.amount_usd}
                onChange={(n) => setForm({ ...form, amount_usd: n === null ? "" : String(n) })}
              />
            </Field>
            <Field label="Data da conversão">
              <Input
                type="date"
                required
                value={form.convert_day}
                onChange={(e) => setForm({ ...form, convert_day: e.target.value })}
              />
            </Field>
            <div className="flex flex-wrap items-end justify-end gap-2 lg:flex-nowrap">
              <div className="min-w-40 flex-1">
                <Field label="Valor recebido (R$)">
                  <MoneyInput
                    required
                    value={form.amount_brl}
                    onChange={(n) => setForm({ ...form, amount_brl: n === null ? "" : String(n) })}
                  />
                </Field>
              </div>
              <Button type="button" variant="ghost" onClick={estimateBrl} disabled={fetchingFx}>
                {fetchingFx ? "Buscando..." : "Estimar pelo câmbio"}
              </Button>
            </div>
            <ErrorText>{fxError}</ErrorText>
            <div className="rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
              Cotação efetiva:{" "}
              <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                {effectiveRate ? quote(effectiveRate) : "—"}
              </span>
              <span className="text-neutral-400 dark:text-neutral-500"> (R$ ÷ USD, já com a taxa da plataforma)</span>
            </div>
            <Field label="Observação" optional>
              <Input maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
