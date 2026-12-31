import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCollection, usePlatforms } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { localDay } from "../lib/coverage";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { useYear } from "../lib/year";
import type { Client, Remittance } from "../lib/types";
import { newDate } from "../lib/period";
import { usd, fmtDate, toDateInput, fromDateInput } from "../lib/pb";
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

const empty = { client: "", platform: "", amount_usd: "", pay_day: "", notes: "" };

// Default remittance value from the client's reference amount, assuming
// 40h/week and 4 weeks/month:
//   monthly billing + monthly pay = reference * 1
//   monthly billing + weekly pay  = reference / 4
//   hourly billing  + weekly pay  = reference * 40
//   hourly billing  + monthly pay = reference * 160
function defaultAmount(c: Client): string {
  if (!c.monthly_amount) return "";
  const weekly = c.pay_frequency === "weekly";
  // Rounded to cents: the money field shows two decimals, so it must also store two.
  const cents = (v: number) => String(Math.round(v * 100) / 100);
  if (c.billing_type === "hourly") {
    return cents(c.monthly_amount * (weekly ? 40 : 160));
  }
  return cents(weekly ? c.monthly_amount / 4 : c.monthly_amount);
}

export default function Remittances() {
  const { list, create, update, remove } = useCollection<Remittance>("remittances", {
    sort: "-pay_day",
    expand: "client",
  });
  const clients = useCollection<Client>("clients", { sort: "name" });
  const platforms = usePlatforms();

  // Saving the form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Remittance | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>(empty);
  const [searchParams, setSearchParams] = useSearchParams();

  // Active clients only, but keep the selected one visible when editing a
  // remittance whose client has since been deactivated.
  const clientOptions = (clients.list.data ?? []).filter(
    (c) => c.active !== false || c.id === form.client,
  );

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

  function openNew() {
    setEditing(null);
    setForm({ ...empty, pay_day: newDate(period, localDay(new Date())) });
    saving.reset();
    setOpen(true);
  }
  function openEdit(r: Remittance) {
    setEditing(r);
    setForm({
      client: r.client,
      platform: r.platform,
      amount_usd: r.amount_usd,
      pay_day: toDateInput(r.pay_day),
      notes: r.notes ?? "",
    });
    saving.reset();
    setOpen(true);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = {
      ...form,
      amount_usd: Number(form.amount_usd),
      pay_day: fromDateInput(form.pay_day as string),
    };
    const done = await saving.run(
      () => (editing ? update.mutateAsync({ id: editing.id, data }) : create.mutateAsync({ id: saving.recordId, ...data })),
      "Não foi possível salvar a remessa.",
    );
    if (done) setOpen(false);
  }

  const { period, periodName } = useYear();
  const rows = (list.data ?? []).filter((r) => r.pay_day.startsWith(period));
  const total = rows.reduce((s, r) => s + r.amount_usd, 0);

  const load = loadOf(list, clients.list, platforms.list);

  function removeOne(r: Remittance) {
    if (!confirmDelete(`remessa de ${r.expand?.client?.name ?? usd(r.amount_usd)}, ${fmtDate(r.pay_day)}`)) return;
    deleting.run(() => remove.mutateAsync(r.id), "Não foi possível excluir a remessa.");
  }

  return (
    <div className="space-y-6">
      <CompanyHeader title="Remessas">
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
      </CompanyHeader>

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="as remessas" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Data</th>
              <th className="px-4 py-3 text-left">Cliente</th>
              <th className="px-4 py-3 text-left">Plataforma</th>
              <th className="px-4 py-3 text-right">Valor (USD)</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-neutral-100 dark:border-neutral-800">
                <td className="px-4 py-3">{fmtDate(r.pay_day)}</td>
                <td data-cell="main" className="px-4 py-3 font-medium">{r.expand?.client?.name ?? "—"}</td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{platforms.name(r.platform)}</td>
                <td data-cell="value" className="px-4 py-3 text-right">{usd(r.amount_usd)}</td>
                <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => openEdit(r)}>
                    Editar
                  </Button>
                  <Button variant="danger" onClick={() => removeOne(r)}>
                    Excluir
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <EmptyRow columns={5} message={`Nenhuma remessa registrada em ${periodName}.`}>
                <AddButton onClick={openNew} />
              </EmptyRow>
            )}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
            <tr className="border-t border-neutral-200 dark:border-neutral-700">
              <td data-cell="main" className="px-4 py-3" colSpan={3}>
                Total
              </td>
              <td data-cell="value" className="px-4 py-3 text-right">{usd(total)}</td>
              <td />
            </tr>
          </tfoot>
        </TableCard>
      )}

      {open && (
        <Modal
          title={editing ? "Editar remessa" : "Nova remessa"}
          busy={saving.saving}
          onClose={() => setOpen(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            <Field label="Cliente">
              <Select
                required
                value={form.client as string}
                onChange={(e) => {
                  const c = clients.list.data?.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    client: e.target.value,
                    platform: c?.default_platform || form.platform,
                    // pre-fill with the computed default; stays editable for
                    // differences (e.g. vacation).
                    amount_usd: c ? defaultAmount(c) || form.amount_usd : form.amount_usd,
                  });
                }}
              >
                <option value="">Selecione...</option>
                {clientOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Plataforma">
              <Select
                required
                value={form.platform as string}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
              >
                <option value="">Selecione...</option>
                {platforms.options(form.platform as string).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Valor (USD)">
              <MoneyInput
                required
                value={form.amount_usd as string}
                onChange={(n) => setForm({ ...form, amount_usd: n === null ? "" : String(n) })}
              />
            </Field>
            <Field label="Data do pagamento">
              <Input
                type="date"
                required
                value={form.pay_day as string}
                onChange={(e) => setForm({ ...form, pay_day: e.target.value })}
              />
            </Field>
            <Field label="Observação" optional>
              <Input
                maxLength={500}
                value={form.notes as string}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </Field>
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
