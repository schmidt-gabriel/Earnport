import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { localDay } from "../lib/coverage";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { useYear } from "../lib/year";
import type { Expense, RecurringService } from "../lib/types";
import {
  PAID_ELSEWHERE,
  duePayments,
  expenseCategories,
  expenseIsUsd,
  expenseLabel,
  expensePaid,
  isOverdue,
  paymentDate,
  paymentLabel,
} from "../lib/types";
import { brl, usd, fmtDate, toDateInput, fromDateInput } from "../lib/pb";
import CompanyHeader from "../components/CompanyHeader";
import { LoadCard } from "../components/loading";
import { Button, ErrorText, Field, FormActions, Input, Modal, MoneyInput, Select, TableCard } from "../components/ui";

const empty = {
  date: "",
  payee: "",
  category: "",
  amount: "",
  currency: "BRL",
  notes: "",
  payment_type: "manual",
};

// Amount in the expense's own currency.
const fmtAmount = (x: Expense) => (expenseIsUsd(x) ? usd(x.amount) : brl(x.amount));

export default function Expenses() {
  const { list, create, update, remove } = useCollection<Expense>("expenses", {
    sort: "-date",
  });
  // Recurring services show as "a pagar" rows until their expense exists,
  // mirroring the Overview "Próximos pagamentos" card.
  const services = useCollection<RecurringService>("recurring_services", { sort: "exp_day" });
  const { period, setPeriod, periodName } = useYear();
  // Saving the form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState<Record<string, string>>(empty);
  // "Já paga" checkbox; unchecked creates a future expense (a pagar) whose
  // date is the due date, shown in the Overview "Próximos pagamentos" card.
  const [paga, setPaga] = useState(true);
  // Paid, but not from the company's account: Conta does not look for it there.
  const [elsewhere, setElsewhere] = useState(false);
  // True when the modal was opened from an upcoming row's "Registrar": the
  // expense is necessarily paid, so the checkbox is hidden and the submit
  // button reads "Registrar".
  const [registering, setRegistering] = useState(false);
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

  function openNew() {
    setEditing(null);
    setForm(empty);
    setPaga(true);
    setElsewhere(false);
    setRegistering(false);
    saving.reset();
    setOpen(true);
  }
  function openEdit(x: Expense) {
    setEditing(x);
    setForm({
      date: toDateInput(x.date),
      payee: x.payee ?? "",
      category: x.category,
      amount: String(x.amount),
      currency: expenseIsUsd(x) ? "USD" : "BRL",
      notes: x.notes ?? "",
      payment_type: x.payment_type || "manual",
    });
    setPaga(expensePaid(x));
    setElsewhere(!!x.paid_elsewhere);
    setRegistering(false);
    saving.reset();
    setOpen(true);
  }
  // "Registrar" on an upcoming service row: opens the new-expense modal
  // pre-filled as paid, which removes the pending row once saved.
  function registerUpcoming(u: {
    date: string;
    payee: string;
    category: string;
    notes: string;
    amount: number;
    payment_type: string;
  }) {
    setEditing(null);
    setForm({
      date: paymentDate(u.date, today),
      payee: u.payee,
      category: u.category,
      amount: u.amount ? String(u.amount) : "",
      // Recurring services are paid in BRL.
      currency: "BRL",
      notes: u.notes,
      payment_type: u.payment_type,
    });
    setPaga(true);
    setElsewhere(false);
    setRegistering(true);
    saving.reset();
    setOpen(true);
  }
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
      // in the Overview card instead of vanishing from it.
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
    if (done) setOpen(false);
  }

  const today = localDay(new Date());
  const rows = (list.data ?? []).filter((x) => x.date.startsWith(period));

  // Recurring services without an expense in the selected month yet. Each gets
  // a "Registrar" shortcut that creates the matching expense. A whole year only
  // offers those of the current month, so a past year offers none.
  const upcomingIn = (when: string) =>
    duePayments(services.list.data ?? [], list.data ?? [], when, today)
      .flatMap(({ service: s, date, paid, overdue }) =>
        !s || paid
          ? []
          : [
              {
                key: s.id,
                date,
                overdue,
                payee: s.name,
                // A service without its own category names the category after itself,
                // which is what expenses did before they had a payee.
                category: s.category?.trim() || s.name,
                notes: "",
                amount: s.default_amount ?? 0,
                payment_type: s.payment_type === "auto" ? "auto" : "manual",
              },
            ],
      )
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  const upcoming = upcomingIn(period);

  useArrival(!!list.data && !!services.list.data, (p, id) => {
    if (p) setPeriod(p);
    const expense = list.data?.find((x) => x.id === id);
    const service = upcomingIn(p || period).find((u) => u.key === id);
    if (expense) openEdit(expense);
    else if (service) registerUpcoming(service);
    return !!expense || !!service;
  });

  // USD expenses never mix into the BRL totals; they get their own lines.
  const brlRows = rows.filter((x) => !expenseIsUsd(x));
  const usdRows = rows.filter(expenseIsUsd);
  const total = brlRows.filter(expensePaid).reduce((s, x) => s + x.amount, 0);
  const pendingTotal =
    brlRows.filter((x) => !expensePaid(x)).reduce((s, x) => s + x.amount, 0) +
    upcoming.reduce((s, u) => s + u.amount, 0);
  const usdTotal = usdRows.filter(expensePaid).reduce((s, x) => s + x.amount, 0);
  const usdPending = usdRows.filter((x) => !expensePaid(x)).reduce((s, x) => s + x.amount, 0);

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

  const load = loadOf(list, services.list);

  function removeOne(x: Expense) {
    if (!confirmDelete(`${expenseLabel(x)}, ${fmtDate(x.date)}`)) return;
    deleting.run(() => remove.mutateAsync(x.id), "Não foi possível excluir a despesa.");
  }

  return (
    <div className="space-y-6">
      <CompanyHeader title="Despesas">
        <Button disabled={load.status !== "ready"} onClick={openNew}>+ Adicionar</Button>
      </CompanyHeader>

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="as despesas" />
      ) : (
        <TableCard>
          <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
            <tr>
              <th className="px-4 py-3 text-left">Data</th>
              <th className="px-4 py-3 text-left">Recebedor</th>
              <th className="px-4 py-3 text-left">Categoria</th>
              <th className="px-4 py-3 text-left">Observação</th>
              <th className="px-4 py-3 text-left">Pagamento</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {upcoming.map((u) => (
              <tr key={u.key} className="border-t border-neutral-100 dark:border-neutral-800">
                <td className="px-4 py-3 text-neutral-500 dark:text-neutral-400">
                  {fmtDate(u.date)}
                </td>
                <td data-cell="main" className="px-4 py-3 font-medium">
                  {u.payee}
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${
                      u.overdue
                        ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
                    }`}
                  >
                    {u.overdue ? "atrasada" : "a pagar"}
                  </span>
                </td>
                <td className="px-4 py-3 text-neutral-500 dark:text-neutral-400">{u.category}</td>
                <td className={`px-4 py-3 text-neutral-500 dark:text-neutral-400 ${u.notes ? "" : "max-lg:hidden"}`}>
                  {u.notes || "—"}
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                  {paymentLabel(u.payment_type as "auto" | "manual")}
                </td>
                <td data-cell="value" className="px-4 py-3 text-right">{u.amount ? brl(u.amount) : "—"}</td>
                <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => registerUpcoming(u)}>
                    Registrar
                  </Button>
                </td>
              </tr>
            ))}
            {rows.map((x) => (
              <tr key={x.id} className="border-t border-neutral-100 dark:border-neutral-800">
                <td className="px-4 py-3">{fmtDate(x.date)}</td>
                <td data-cell="main" className="px-4 py-3 font-medium">
                  {expenseLabel(x)}
                  {!expensePaid(x) && (
                    <span
                      className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${
                        isOverdue(x.date, today)
                          ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400"
                      }`}
                    >
                      {isOverdue(x.date, today) ? "atrasada" : "a pagar"}
                    </span>
                  )}
                  {x.paid_elsewhere && (
                    <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                      Outra conta
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-neutral-500 dark:text-neutral-400">{x.category}</td>
                <td className={`px-4 py-3 text-neutral-500 dark:text-neutral-400 ${x.notes ? "" : "max-lg:hidden"}`}>
                  {x.notes || "—"}
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                  {paymentLabel(x.payment_type)}
                </td>
                <td data-cell="value" className="px-4 py-3 text-right">{fmtAmount(x)}</td>
                <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => openEdit(x)}>
                    Editar
                  </Button>
                  <Button variant="danger" onClick={() => removeOne(x)}>
                    Excluir
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && upcoming.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-neutral-400 dark:text-neutral-500">
                  Nenhuma despesa registrada em {periodName}.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
            <tr className="border-t border-neutral-200 dark:border-neutral-700">
              <td data-cell="main" className="px-4 py-3" colSpan={5}>
                Total
              </td>
              <td data-cell="value" className="px-4 py-3 text-right">{brl(total)}</td>
              <td />
            </tr>
            {pendingTotal > 0 && (
              <tr className="border-t border-neutral-200 text-amber-600 dark:border-neutral-700 dark:text-amber-400">
                <td data-cell="main" className="px-4 py-3" colSpan={5}>
                  A pagar
                </td>
                <td data-cell="value" className="px-4 py-3 text-right">{brl(pendingTotal)}</td>
                <td />
              </tr>
            )}
            {usdRows.length > 0 && (
              <tr className="border-t border-neutral-200 dark:border-neutral-700">
                <td data-cell="main" className="px-4 py-3" colSpan={5}>
                  Total em USD
                </td>
                <td data-cell="value" className="px-4 py-3 text-right">{usd(usdTotal)}</td>
                <td />
              </tr>
            )}
            {usdPending > 0 && (
              <tr className="border-t border-neutral-200 text-amber-600 dark:border-neutral-700 dark:text-amber-400">
                <td data-cell="main" className="px-4 py-3" colSpan={5}>
                  A pagar em USD
                </td>
                <td data-cell="value" className="px-4 py-3 text-right">{usd(usdPending)}</td>
                <td />
              </tr>
            )}
          </tfoot>
        </TableCard>
      )}

      {open && (
        <Modal
          title={editing ? "Editar despesa" : registering ? "Registrar pagamento" : "Nova despesa"}
          busy={saving.saving}
          onClose={() => setOpen(false)}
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
            <Field label="Recebedor">
              <Input
                list="expense-payees"
                maxLength={100}
                placeholder="Ex.: Unimed"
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
                placeholder="Selecione ou digite…"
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
                <option value="BRL">BRL</option>
                <option value="USD">USD (saldo a trazer)</option>
              </Select>
            </Field>
            <Field label={`Valor (${form.currency === "USD" ? "USD" : "BRL"})`}>
              <MoneyInput
                required
                value={form.amount}
                onChange={(n) => setForm({ ...form, amount: n === null ? "" : String(n) })}
              />
            </Field>
            <Field label="Observação">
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
                    className="h-4 w-4 cursor-pointer accent-neutral-900 dark:accent-neutral-100"
                  />
                  Já paga
                </label>
                {!paga && (
                  <p className="mt-1.5 text-xs text-neutral-400 dark:text-neutral-500">
                    Despesa futura: aparece em "Próximos pagamentos" na visão geral até ser
                    marcada como paga.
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
                  className="h-4 w-4 cursor-pointer accent-neutral-900 dark:accent-neutral-100"
                />
                {PAID_ELSEWHERE}
              </label>
            )}
            <FormActions
              saving={saving.saving}
              error={saving.error}
              submit={registering ? "Registrar" : "Salvar"}
              onCancel={() => setOpen(false)}
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
