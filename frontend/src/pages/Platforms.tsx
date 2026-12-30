import { useState } from "react";
import { useCollection } from "../lib/useCollection";
import { confirmDelete, deleteError } from "../lib/confirm";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import type { PlatformRecord } from "../lib/types";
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
  PageHeader,
  TableCard,
} from "../components/ui";

const empty = { name: "", active: true };

export default function Platforms({ title }: { title: string }) {
  const { list, create, update, remove } = useCollection<PlatformRecord>("platforms", {
    sort: "name",
  });
  // Saving the form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PlatformRecord | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>(empty);

  function openNew() {
    setEditing(null);
    setForm(empty);
    saving.reset();
    setOpen(true);
  }
  function openEdit(p: PlatformRecord) {
    setEditing(p);
    setForm({ name: p.name, active: p.active ?? true });
    saving.reset();
    setOpen(true);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const done = await saving.run(
      () => (editing ? update.mutateAsync({ id: editing.id, data: form }) : create.mutateAsync({ id: saving.recordId, ...form })),
      "Não foi possível salvar a plataforma.",
    );
    if (done) setOpen(false);
  }
  // Remittances and invoices require their platform, so the backend refuses to
  // delete one still in use; deactivating it is the way to retire it.
  function removePlatform(p: PlatformRecord) {
    if (confirmDelete(p.name)) deleting.run(() => remove.mutateAsync(p.id), deleteError);
  }

  const load = loadOf(list);

  return (
    <div className="space-y-6">
      <PageHeader title={title}>
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
      </PageHeader>
      <ErrorText>{deleting.error}</ErrorText>

      {load.status !== "ready" ? (
        <LoadCard load={load} what="as plataformas" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Nome</th>
              <th className="px-4 py-3 text-left">Ativa</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {list.data?.map((p) => (
              <tr key={p.id} className="border-t border-neutral-100 dark:border-neutral-800">
                <td data-cell="main" className="px-4 py-3 font-medium">{p.name}</td>
                <td data-label="Ativa:" className="px-4 py-3">{p.active !== false ? "Sim" : "Não"}</td>
                <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => openEdit(p)}>
                    Editar
                  </Button>
                  <Button variant="danger" onClick={() => removePlatform(p)}>
                    Excluir
                  </Button>
                </td>
              </tr>
            ))}
            {list.data?.length === 0 && (
              <EmptyRow columns={3} message="Nenhuma plataforma cadastrada.">
                <AddButton onClick={openNew} />
              </EmptyRow>
            )}
          </tbody>
        </TableCard>
      )}

      {open && (
        <Modal title={editing ? "Editar plataforma" : "Nova plataforma"} busy={saving.saving} onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Nome">
              <Input
                required
                maxLength={100}
                value={form.name as string}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={form.active as boolean}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Ativa
            </label>
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
