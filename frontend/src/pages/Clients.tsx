import { useState } from "react";
import { useCollection, usePlatforms } from "../lib/useCollection";
import { confirmDelete, deleteError } from "../lib/confirm";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import type { Client } from "../lib/types";
import { usd } from "../lib/pb";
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
  PageHeader,
  Select,
  TableCard,
} from "../components/ui";

const empty = {
  name: "",
  default_platform: "",
  monthly_amount: "",
  billing_type: "monthly",
  pay_frequency: "monthly",
  active: true,
};

const BILLING_LABEL: Record<string, string> = { monthly: "Por mês", hourly: "Por hora" };
const FREQ_LABEL: Record<string, string> = { monthly: "Mensal", weekly: "Semanal" };

// Standard full-time month used to turn an hourly rate into a monthly reference
// (4 weeks x 40h). The monthly_amount field stores the hourly rate for hourly
// clients and the monthly amount for monthly clients.
const HOURS_PER_MONTH = 160;
function monthlyReference(c: { monthly_amount?: number; billing_type?: string }) {
  if (!c.monthly_amount) return 0;
  return c.billing_type === "hourly" ? c.monthly_amount * HOURS_PER_MONTH : c.monthly_amount;
}

export default function Clients({ title }: { title: string }) {
  const { list, create, update, remove } = useCollection<Client>("clients", {
    sort: "name",
  });
  const platforms = usePlatforms();
  // Saving the form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();
  const [editing, setEditing] = useState<Client | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Record<string, unknown>>(empty);

  function openNew() {
    setEditing(null);
    setForm(empty);
    saving.reset();
    setOpen(true);
  }
  function openEdit(c: Client) {
    setEditing(c);
    setForm({
      name: c.name,
      default_platform: c.default_platform ?? "",
      monthly_amount: c.monthly_amount != null ? String(c.monthly_amount) : "",
      billing_type: c.billing_type || "monthly",
      pay_frequency: c.pay_frequency || "monthly",
      active: c.active ?? true,
    });
    saving.reset();
    setOpen(true);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = {
      ...form,
      monthly_amount: form.monthly_amount === "" ? 0 : Number(form.monthly_amount),
    };
    const done = await saving.run(
      () => (editing ? update.mutateAsync({ id: editing.id, data }) : create.mutateAsync({ id: saving.recordId, ...data })),
      "Não foi possível salvar o cliente.",
    );
    if (done) setOpen(false);
  }
  // A client with remittances cannot be deleted.
  function removeClient(c: Client) {
    if (confirmDelete(c.name)) deleting.run(() => remove.mutateAsync(c.id), deleteError);
  }

  const load = loadOf(list, platforms.list);

  return (
    <div className="space-y-6">
      <PageHeader title={title}>
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
      </PageHeader>
      <ErrorText>{deleting.error}</ErrorText>

      {load.status !== "ready" ? (
        <LoadCard load={load} what="os clientes" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Nome</th>
              <th className="px-4 py-3 text-left">Plataforma padrão</th>
              <th className="px-4 py-3 text-left">Cobrança</th>
              <th className="px-4 py-3 text-left">Pagamento</th>
              <th className="px-4 py-3 text-right">Valor de referência mensal</th>
              <th className="px-4 py-3 text-left">Ativo</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {list.data?.map((c) => (
              <tr key={c.id} className="border-t border-neutral-100 dark:border-neutral-800">
                <td data-cell="main" className="px-4 py-3 font-medium">{c.name}</td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{platforms.name(c.default_platform) || "—"}</td>
                <td data-label="Cobrança:" className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{BILLING_LABEL[c.billing_type ?? ""] ?? "—"}</td>
                <td data-label="Pagamento:" className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{FREQ_LABEL[c.pay_frequency ?? ""] ?? "—"}</td>
                <td data-cell="value" className="px-4 py-3 text-right">
                  {c.monthly_amount ? usd(monthlyReference(c)) : "—"}
                </td>
                <td data-label="Ativo:" className="px-4 py-3">{c.active ? "Sim" : "Não"}</td>
                <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => openEdit(c)}>
                    Editar
                  </Button>
                  <Button variant="danger" onClick={() => removeClient(c)}>
                    Excluir
                  </Button>
                </td>
              </tr>
            ))}
            {list.data?.length === 0 && (
              <EmptyRow columns={7} message="Nenhum cliente cadastrado.">
                <AddButton onClick={openNew} />
              </EmptyRow>
            )}
          </tbody>
        </TableCard>
      )}

      {open && (
        <Modal title={editing ? "Editar cliente" : "Novo cliente"} busy={saving.saving} onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Nome">
              <Input
                required
                maxLength={200}
                value={form.name as string}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Plataforma padrão" optional>
              <Select
                value={form.default_platform as string}
                onChange={(e) => setForm({ ...form, default_platform: e.target.value })}
              >
                <option value="">—</option>
                {platforms.options(form.default_platform as string).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Cobrança">
                <Select
                  value={form.billing_type as string}
                  onChange={(e) => setForm({ ...form, billing_type: e.target.value })}
                >
                  <option value="monthly">Por mês</option>
                  <option value="hourly">Por hora</option>
                </Select>
              </Field>
              <Field label="Pagamento">
                <Select
                  value={form.pay_frequency as string}
                  onChange={(e) => setForm({ ...form, pay_frequency: e.target.value })}
                >
                  <option value="monthly">Mensal</option>
                  <option value="weekly">Semanal</option>
                </Select>
              </Field>
            </div>
            <Field
              optional
              label={`Valor de referência ${
                form.billing_type === "hourly" ? "por hora" : "mensal"
              } (USD)`}
            >
              <MoneyInput
                value={form.monthly_amount as string}
                onChange={(n) => setForm({ ...form, monthly_amount: n === null ? "" : String(n) })}
              />
              <span className="text-xs text-neutral-400 dark:text-neutral-500">
                {form.billing_type === "hourly"
                  ? `Taxa por hora. Referência mensal ≈ ${usd(
                      Number(form.monthly_amount || 0) * HOURS_PER_MONTH,
                    )} (${HOURS_PER_MONTH}h/mês). `
                  : ""}
                Serve só para pré-preencher a remessa, sempre editável.
              </span>
            </Field>
            <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={form.active as boolean}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Ativo
            </label>
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
