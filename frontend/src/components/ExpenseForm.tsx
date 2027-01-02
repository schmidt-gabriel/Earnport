import { useState } from "react";
import { localDay } from "../lib/coverage";
import { fromDateInput, toDateInput } from "../lib/pb";
import {
  PAID_ELSEWHERE,
  expenseCategories,
  expenseIsUsd,
  expensePaid,
  paymentDate,
  type Expense,
  type RecurringService,
  type ServiceToPay,
} from "../lib/types";
import { RECENT, useCollection } from "../lib/useCollection";
import { useSubmit } from "../lib/useSubmit";
import { Field, FormActions, Input, Modal, MoneyInput, Select } from "./ui";

const empty = {
  date: "",
  payee: "",
  category: "",
  amount: "",
  currency: "BRL",
  notes: "",
  payment_type: "manual",
};

// What the form opens on: an expense to edit, a month of a recurring service to register as
// paid, or a new expense of that date.
export type ExpenseStart = { expense: Expense } | { service: ServiceToPay } | { date: string };

function formOf(start: ExpenseStart): Record<string, string> {
  if ("expense" in start) {
    const x = start.expense;
    return {
      date: toDateInput(x.date),
      payee: x.payee ?? "",
      category: x.category,
      amount: String(x.amount),
      currency: expenseIsUsd(x) ? "USD" : "BRL",
      notes: x.notes ?? "",
      payment_type: x.payment_type || "manual",
    };
  }
  if ("service" in start) {
    const u = start.service;
    return {
      date: paymentDate(u.date, localDay(new Date())),
      payee: u.payee,
      category: u.category,
      amount: u.amount ? String(u.amount) : "",
      // Recurring services are paid in BRL.
      currency: "BRL",
      notes: u.notes,
      payment_type: u.payment_type,
    };
  }
  return { ...empty, date: start.date };
}

// The form of Despesas, which Pendências opens too.
export function ExpenseForm({ start, onClose }: { start: ExpenseStart; onClose: () => void }) {
  const { list, create, update } = useCollection<Expense>("expenses", { sort: "date", staleTime: RECENT });
  const services = useCollection<RecurringService>("recurring_services", { sort: "exp_day", staleTime: RECENT });
  const saving = useSubmit();
  const editing = "expense" in start ? start.expense : null;
  // Opened by "Registrar" of a recurring service: the expense is necessarily paid, so the
  // checkbox is hidden and the submit button reads "Registrar".
  const registering = "service" in start;
  const [form, setForm] = useState(() => formOf(start));
  // "Já paga" checkbox; unchecked creates a future expense (a pagar) whose
  // date is the due date, shown in the "Próximos pagamentos" card of Geral.
  const [paga, setPaga] = useState(!editing || expensePaid(editing));
  // Paid, but not from the company's account: Conta does not look for it there.
  const [elsewhere, setElsewhere] = useState(!!editing?.paid_elsewhere);

  // What the company's statement could show: it has no USD, nor what is still to pay.
  const canBeElsewhere = paga && form.currency !== "USD";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const marked = canBeElsewhere && elsewhere;
    const data = {
      date: fromDateInput(form.date),
      payee: form.payee,
      category: form.category,
      amount: Number(form.amount),
      currency: form.currency === "USD" ? "USD" : "BRL",
      notes: form.notes,
      payment_type: form.payment_type,
      // Once scheduled, stay scheduled so a paid one still shows as "pago"
      // in the card of Geral instead of vanishing from it.
      scheduled: (editing?.scheduled ?? false) || !paga,
      paid: paga,
      // Only when it changes, so a form left open does not undo a mark made on
      // Conta meanwhile. What the statement cannot show never keeps one.
      ...(marked !== !!editing?.paid_elsewhere || (editing && !canBeElsewhere) ? { paid_elsewhere: marked } : {}),
    };
    const done = await saving.run(
      () => (editing ? update.mutateAsync({ id: editing.id, data }) : create.mutateAsync({ id: saving.recordId, ...data })),
      "Não foi possível salvar a despesa.",
    );
    if (done) onClose();
  }

  // Both fields are free text. Payees suggest the recurring services (a service
  // is marked paid by an expense naming it as payee) plus the payees already in
  // use; categories, the known ones plus whatever is already in the data.
  const suggestions = (values: (string | undefined)[]) =>
    [...new Set(values.map((v) => v?.trim()).filter((v): v is string => !!v))].sort((a, b) =>
      a.localeCompare(b, "pt-BR"),
    );
  const payeeSuggestions = suggestions([
    ...(services.list.data ?? []).map((s) => s.name),
    ...(list.data ?? []).map((x) => x.payee),
  ]);
  const categorySuggestions = suggestions(
    expenseCategories([
      ...(services.list.data ?? []).map((s) => s.category),
      ...(list.data ?? []).map((x) => x.category),
    ]),
  );

  return (
    <Modal
      title={editing ? "Editar despesa" : registering ? "Registrar pagamento" : "Nova despesa"}
      busy={saving.saving}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label={paga ? "Data" : "Vencimento"}>
          <Input
            type="date"
            required
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
        </Field>
        <Field label="Recebedor" optional>
          <Input
            list="expense-payees"
            maxLength={100}
            placeholder="Ex.: Saúde Sol"
            value={form.payee}
            onChange={(e) => setForm({ ...form, payee: e.target.value })}
          />
          <datalist id="expense-payees">
            {payeeSuggestions.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Field>
        <Field label="Categoria">
          <Input
            required
            list="expense-categories"
            maxLength={100}
            placeholder="Selecione ou digite..."
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
          />
          <datalist id="expense-categories">
            {categorySuggestions.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Moeda">
          <Select
            value={form.currency}
            onChange={(e) => setForm({ ...form, currency: e.target.value })}
          >
            <option value="BRL">R$</option>
            <option value="USD">USD (saldo a trazer)</option>
          </Select>
        </Field>
        <Field label={`Valor (${form.currency === "USD" ? "USD" : "R$"})`}>
          <MoneyInput
            required
            value={form.amount}
            onChange={(n) => setForm({ ...form, amount: n === null ? "" : String(n) })}
          />
        </Field>
        <Field label="Observação" optional>
          <Input
            maxLength={500}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </Field>
        <Field label="Pagamento">
          <Select
            value={form.payment_type}
            onChange={(e) => setForm({ ...form, payment_type: e.target.value })}
          >
            <option value="manual">Manual</option>
            <option value="auto">Automático (débito automático)</option>
          </Select>
        </Field>
        {!registering && (
          <div>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={paga}
                onChange={(e) => setPaga(e.target.checked)}
                className="cursor-pointer"
              />
              Já paga
            </label>
            {!paga && (
              <p className="mt-1.5 text-xs text-neutral-400 dark:text-neutral-500">
                Despesa futura: aparece em "Próximos pagamentos", em Geral, até ser marcada
                como paga.
              </p>
            )}
          </div>
        )}
        {canBeElsewhere && (
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700 dark:text-neutral-300">
            <input
              type="checkbox"
              checked={elsewhere}
              onChange={(e) => setElsewhere(e.target.checked)}
              className="cursor-pointer"
            />
            {PAID_ELSEWHERE}
          </label>
        )}
        <FormActions
          saving={saving.saving}
          error={saving.error}
          submit={registering ? "Registrar" : "Salvar"}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
