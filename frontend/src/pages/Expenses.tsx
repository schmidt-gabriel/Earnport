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
import { expenseIsUsd, expenseLabel, expensePaid, isOverdue, paymentLabel, servicesToPay } from "../lib/types";
import { newDate } from "../lib/period";
import { brl, usd, fmtDate } from "../lib/pb";
import CompanyHeader from "../components/CompanyHeader";
import { ExpenseForm, type ExpenseStart } from "../components/ExpenseForm";
import { LoadCard } from "../components/loading";
import { AddButton, Badge, Button, EmptyRow, ErrorText, TableCard } from "../components/ui";

// Amount in the expense's own currency.
const fmtAmount = (x: Expense) => (expenseIsUsd(x) ? usd(x.amount) : brl(x.amount));

const DueBadge = ({ late }: { late: boolean }) => (
  <Badge tone={late ? "bad" : "warn"} className="ml-2">{late ? "atrasada" : "a pagar"}</Badge>
);

export default function Expenses() {
  const { list, remove } = useCollection<Expense>("expenses", {
    sort: "-date",
  });
  // Recurring services show as "a pagar" rows until their expense exists,
  // mirroring the "Próximos pagamentos" card of Geral.
  const services = useCollection<RecurringService>("recurring_services", { sort: "exp_day" });
  const { period, setPeriod, periodName } = useYear();
  const today = localDay(new Date());
  const deleting = useSubmit();
  const [opened, setOpened] = useState<ExpenseStart | null>(null);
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
    setOpened({ date: newDate(period, today) });
  }

  const rows = (list.data ?? []).filter((x) => x.date.startsWith(period));

  // Recurring services without an expense in the selected month yet, each with a
  // "Registrar" shortcut that creates it.
  const upcomingIn = (when: string) => servicesToPay(services.list.data ?? [], list.data ?? [], when, today);
  const upcoming = upcomingIn(period);

  useArrival(!!list.data && !!services.list.data, (p, id) => {
    if (p) setPeriod(p);
    const expense = list.data?.find((x) => x.id === id);
    const service = upcomingIn(p || period).find((u) => u.key === id);
    if (expense) setOpened({ expense });
    else if (service) setOpened({ service });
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

  const load = loadOf(list, services.list);

  function removeOne(x: Expense) {
    if (!confirmDelete(`${expenseLabel(x)}, ${fmtDate(x.date)}`)) return;
    deleting.run(() => remove.mutateAsync(x.id), "Não foi possível excluir a despesa.");
  }

  return (
    <div className="space-y-6">
      <CompanyHeader title="Despesas">
        <AddButton disabled={load.status !== "ready"} onClick={openNew} />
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
                  <DueBadge late={u.overdue} />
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
                  <Button variant="ghost" onClick={() => setOpened({ service: u })}>
                    Registrar
                  </Button>
                </td>
              </tr>
            ))}
            {rows.map((x) => {
              // The note that names the row is not told twice.
              const note = expenseLabel(x) === x.notes?.trim() && !x.payee?.trim() ? "" : x.notes;
              return (
                <tr key={x.id} className="border-t border-neutral-100 dark:border-neutral-800">
                  <td className="px-4 py-3">{fmtDate(x.date)}</td>
                  <td data-cell="main" className="px-4 py-3 font-medium">
                    {expenseLabel(x)}
                    {!expensePaid(x) && <DueBadge late={isOverdue(x.date, today)} />}
                    {x.paid_elsewhere && <Badge className="ml-2">Outra conta</Badge>}
                  </td>
                  <td className="px-4 py-3 text-neutral-500 dark:text-neutral-400">{x.category}</td>
                  <td className={`px-4 py-3 text-neutral-500 dark:text-neutral-400 ${note ? "" : "max-lg:hidden"}`}>
                    {note || "—"}
                  </td>
                  <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                    {paymentLabel(x.payment_type)}
                  </td>
                  <td data-cell="value" className="px-4 py-3 text-right">{fmtAmount(x)}</td>
                  <td data-cell="actions" className="px-4 py-3 text-right whitespace-nowrap">
                    <Button variant="ghost" onClick={() => setOpened({ expense: x })}>
                      Editar
                    </Button>
                    <Button variant="danger" onClick={() => removeOne(x)}>
                      Excluir
                    </Button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && upcoming.length === 0 && (
              <EmptyRow columns={7} message={`Nenhuma despesa registrada em ${periodName}.`}>
                <AddButton onClick={openNew} />
              </EmptyRow>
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

      {opened && <ExpenseForm start={opened} onClose={() => setOpened(null)} />}
    </div>
  );
}
