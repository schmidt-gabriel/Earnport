import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useArrival } from "../lib/useArrival";
import { reload, useCollection } from "../lib/useCollection";
import { brl, fromDateInput, num, pb, pct } from "../lib/pb";
import { BILLS, POWER, WATER } from "../lib/account";
import {
  barParts,
  categoryOf,
  categoryOptions,
  installmentForecast,
  invoiceSummary,
  invoiceTotals,
  merchantKey,
  monthFromFilename,
  openInstallments,
  parseCardCsv,
  projection,
  samePurchase,
  topMerchants,
  type CardInvoice,
  type CardRule,
  type CardTransaction,
  type MonthInvoice,
  type ParsedTransaction,
} from "../lib/card";
import { isUnreachable } from "../lib/errors";
import { refuseExample } from "../lib/examples";
import { decodeText, unsureReason } from "../lib/importFile";
import { loadOf } from "../lib/load";
import { invoicesLabel, latestMonth, monthInText, newestFirst, periodOf } from "../lib/period";
import { usePicked } from "../lib/usePicked";
import { useSubmit } from "../lib/useSubmit";
import { ColumnChart } from "../components/charts";
import { ImportButton, ImportExample } from "../components/importing";
import { LoadCard } from "../components/loading";
import {
  CategoryBreakdown,
  CategoryModal,
  PeriodHeader,
  StatCards,
  TopSpending,
  monthLabel,
} from "../components/spending";
import { counted } from "../lib/numberFormat";
import { WARN } from "../lib/tone";
import { Button, Card, CardTitle, EmptyCard, Field, FormActions, Input, Modal } from "../components/ui";

const CASH = "var(--viz-s1)";
const INSTALLMENTS = "var(--viz-s2)";
const ESTIMATE = "var(--viz-neutral)";

const OPEN_ROWS = 5;

// Which purchases the forecast beside it is made of, and when each one ends.
function OpenInstallments({ items }: { items: ReturnType<typeof openInstallments> }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, OPEN_ROWS);
  return (
    <Card className="p-4">
      <CardTitle note="Quanto falta por compra">Parcelas em aberto</CardTitle>
      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        {shown.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-1.5">
            <div className="min-w-0">
              <p className="text-sm lg:truncate">{item.merchant}</p>
              <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                {item.left === 1 ? "Falta 1" : `Faltam ${num(item.left)}`} · até {monthInText(item.lastMonth)}
              </p>
            </div>
            <p className="shrink-0 text-sm font-medium tabular-nums">{brl(item.amount)}</p>
          </li>
        ))}
      </ul>
      {items.length > OPEN_ROWS && (
        <Button variant="ghost" className="mt-1 w-full" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Ver menos" : `Ver todas (${num(items.length)})`}
        </Button>
      )}
    </Card>
  );
}

function ImportModal({
  invoices,
  transactions,
  onClose,
  onImported,
}: {
  invoices: CardInvoice[];
  transactions: CardTransaction[];
  onClose: () => void;
  onImported: (month: string) => void;
}) {
  const qc = useQueryClient();
  const [parsed, setParsed] = useState<ParsedTransaction[] | null>(null);
  const [month, setMonth] = useState("");
  const { saving, error, setError, run } = useSubmit();
  const replaces = invoices.some((i) => i.month === month);

  async function readFile(file?: File) {
    setParsed(null);
    setError("");
    if (!file) return;
    try {
      const rows = parseCardCsv(decodeText(new Uint8Array(await file.arrayBuffer())));
      refuseExample("exemplo-cartao.csv", rows);
      setParsed(rows);
      setMonth(monthFromFilename(file.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o CSV.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) return;
    const done = await run(async () => {
      await pb.send("/api/card/import", {
        method: "POST",
        body: {
          month,
          transactions: parsed.map((p) => ({
            ...p,
            date: fromDateInput(p.date),
            // A purchase corrected on its own keeps the correction when its
            // invoice is replaced and on its next installments.
            category: transactions.find((t) => t.category && samePurchase(t, p))?.category ?? "",
          })),
        },
      });
      await reload(qc, "card_invoices_invest", "card_transactions_invest");
    }, (e) => {
      if (isUnreachable(e)) reload(qc, "card_invoices_invest", "card_transactions_invest");
      return unsureReason(e, "Não foi possível importar a fatura.", "A importação");
    });
    if (done) onImported(month);
  }

  return (
    <Modal title="Importar fatura" busy={saving} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Arquivo CSV">
          <Input type="file" accept=".csv,text/csv" disabled={saving} onChange={(e) => readFile(e.target.files?.[0])} />
        </Field>
        {!parsed && <ImportExample example="exemplo-cartao.csv" refused={!!error}>Estornos com sinal de menos.</ImportExample>}
        {parsed && (
          <>
            <Field label="Mês da fatura">
              <Input
                required
                type="month"
                pattern="20\d{2}-(0[1-9]|1[0-2])"
                placeholder="2027-01"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </Field>
            <p className="text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
              {counted(parsed.length, "compra", "compras")} · {brl(parsed.reduce((s, t) => s + t.amount, 0))}
            </p>
            {replaces && (
              <p className={`text-sm ${WARN}`}>Substitui a fatura já importada.</p>
            )}
          </>
        )}
        <FormActions
          saving={saving}
          error={error}
          submit="Importar"
          submitting="Importando..."
          disabled={!parsed}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}

const rowOf = (t: CardTransaction) => ({
  id: t.id,
  date: t.date,
  name: t.merchant,
  detail: t.installments > 0 ? `${t.installment} de ${t.installments}` : undefined,
  amount: t.amount,
});

// Spending by category and the top 10, the same in both views.
function Spending({
  transactions,
  rules,
  onEdit,
}: {
  transactions: CardTransaction[];
  rules: Map<string, string>;
  onEdit: (id: string) => void;
}) {
  const summary = invoiceSummary(transactions, rules);
  return (
    <>
      <CategoryBreakdown
        title="Gastos por categoria"
        legend={[
          { label: "Parcelado", color: INSTALLMENTS },
          { label: "À vista", color: CASH },
        ]}
        groups={summary.categories.map((group) => {
          const bar = barParts(group);
          return {
            category: group.category,
            total: group.total,
            parts: [
              { value: bar.installments, color: INSTALLMENTS },
              { value: bar.cash, color: CASH },
            ],
            rows: newestFirst(group.transactions, (t) => t.date).map(rowOf),
          };
        })}
        total={summary.total}
        onEdit={onEdit}
      />
      <TopSpending
        subtitle="Por loja"
        items={topMerchants(transactions, rules).map((m) => ({ ...m, rows: newestFirst(m.transactions, (t) => t.date).map(rowOf) }))}
        total={summary.total}
      />
    </>
  );
}

const shareOf = (v: number, total: number) => pct(total ? (v / total) * 100 : 0);

// The invoices due in one year, and what the next ones should look like.
function YearView({
  year,
  invoices,
  rules,
  onEdit,
}: {
  year: string;
  invoices: MonthInvoice[];
  rules: Map<string, string>;
  onEdit: (id: string) => void;
}) {
  const ofYear = invoices.filter((i) => i.month.startsWith(year));
  const transactions = ofYear.flatMap((i) => i.transactions);
  const summary = invoiceSummary(transactions, rules);
  // Always from the latest invoice, whatever the year on screen.
  const next = projection(invoices);
  return (
    <>
      <StatCards
        items={[
          { label: `Total de ${year}`, value: summary.total, icon: "card" },
          { label: `Média por fatura (${num(ofYear.length)})`, value: summary.total / Math.max(1, ofYear.length), icon: "bars" },
          { label: `À vista (${shareOf(summary.cash, summary.total)}%)`, value: summary.cash, icon: "cash" },
          { label: `Parcelado (${shareOf(summary.installments, summary.total)}%)`, value: summary.installments, icon: "calendar" },
        ]}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ColumnChart
          title={`Faturas de ${year}`}
          subtitle="Por mês de vencimento"
          data={invoiceTotals(ofYear).map((i) => ({
            label: monthLabel(i.month).slice(0, 3),
            values: [i.installments, i.cash],
          }))}
          series={[
            { key: "installments", label: "Parcelado", color: INSTALLMENTS },
            { key: "cash", label: "À vista", color: CASH },
          ]}
          format={brl}
          tick={(v) => num(v)}
          stacked
          directLabels
          height={320}
        />
        <ColumnChart
          title="Projeção das próximas faturas"
          subtitle={`Parcelas em aberto + média à vista (${counted(next.invoices, "fatura", "faturas")})`}
          data={next.months.map((m) => ({ label: monthLabel(m.month), values: [m.installments, m.cash] }))}
          series={[
            { key: "installments", label: "Parcelas em aberto", color: INSTALLMENTS },
            { key: "cash", label: "À vista estimado", color: ESTIMATE },
          ]}
          format={brl}
          tick={(v) => num(v)}
          stacked
          directLabels
          height={320}
        />
      </div>
      <Spending transactions={transactions} rules={rules} onEdit={onEdit} />
    </>
  );
}

export default function CreditCard() {
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const transactions = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const ruleRecords = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const [picked, setPicked] = usePicked();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<CardTransaction | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const load = loadOf(invoices.list, transactions.list, ruleRecords.list);
  const ready = load.status === "ready";

  const allInvoices = invoices.list.data ?? [];
  const allTransactions = transactions.list.data ?? [];
  const allRules = ruleRecords.list.data ?? [];
  const rules = new Map(allRules.map((r) => [r.merchant, r.category]));
  const months = allInvoices.map((i) => i.month).reverse();
  const period = periodOf(picked, months, latestMonth(months));
  const invoice = allInvoices.find((i) => i.month === period); // none in a whole year
  const current = allTransactions.filter((t) => t.invoice === invoice?.id);
  const summary = invoiceSummary(current, rules);
  const forecast = invoice ? installmentForecast(invoice.month, current) : [];
  const monthInvoices = allInvoices.map((i) => ({
    month: i.month,
    transactions: allTransactions.filter((t) => t.invoice === i.id),
  }));

  const categories = categoryOptions([WATER, POWER, BILLS, ...[...allRules, ...allTransactions].map((r) => r.category)]);

  const edit = (id: string) => setEditing(allTransactions.find((t) => t.id === id) ?? null);
  const ruleOf = (t: CardTransaction) => allRules.find((r) => r.merchant === merchantKey(t.merchant));

  useArrival(ready, (p, id) => {
    if (p) setPicked(p);
    edit(id);
    return allTransactions.some((t) => t.id === id);
  });

  // Writes the purchase's own category on every installment already imported.
  async function setOwnCategory(target: CardTransaction, category: string) {
    for (const t of allTransactions) {
      if (samePurchase(t, target) && (t.category ?? "") !== category) {
        await transactions.update.mutateAsync({ id: t.id, data: { category } });
      }
    }
  }

  async function saveCategory(t: CardTransaction, category: string, onlyThis: boolean) {
    if (onlyThis) return setOwnCategory(t, category);
    const rule = ruleOf(t);
    if (rule) await ruleRecords.update.mutateAsync({ id: rule.id, data: { category } });
    else await ruleRecords.create.mutateAsync({ merchant: merchantKey(t.merchant), category });
    // Its own correction would keep hiding the merchant's.
    await setOwnCategory(t, "");
  }

  // Undoes what is in effect: the purchase's own correction first, else the merchant's.
  async function resetCategory(t: CardTransaction) {
    if (t.category) return setOwnCategory(t, "");
    const rule = ruleOf(t);
    if (rule) await ruleRecords.remove.mutateAsync(rule.id);
  }

  return (
    <div className="viz space-y-6">
      <PeriodHeader
        title="Cartão"
        shown={invoicesLabel(period)}
        years={[...new Set(months.map((m) => m.slice(0, 4)))]}
        months={months}
        period={period}
        onPeriod={setPicked}
      >
        <ImportButton disabled={!ready} onClick={() => setImporting(true)}>Importar fatura</ImportButton>
      </PeriodHeader>

      {!ready ? (
        <LoadCard load={load} what="as faturas" />
      ) : !months.length ? (
        <EmptyCard message="Nenhuma fatura importada.">
          <ImportButton onClick={() => setImporting(true)}>Importar fatura</ImportButton>
        </EmptyCard>
      ) : !invoice ? (
        <YearView year={period} invoices={monthInvoices} rules={rules} onEdit={edit} />
      ) : (
        <>
          <StatCards
            items={[
              { label: "Total da fatura", value: summary.total, icon: "card" },
              { label: `À vista (${shareOf(summary.cash, summary.total)}%)`, value: summary.cash, icon: "cash" },
              { label: `Parcelado (${shareOf(summary.installments, summary.total)}%)`, value: summary.installments, icon: "calendar" },
              { label: "Ainda a vencer", value: summary.upcoming, icon: "clock" },
            ]}
          />
          <Spending transactions={current} rules={rules} onEdit={edit} />

          {forecast.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ColumnChart
                title="Parcelas já contratadas"
                subtitle="Por mês de vencimento"
                data={forecast.map((f) => ({ label: monthLabel(f.month), values: [f.amount] }))}
                series={[{ key: "installments", label: "Parcelas", color: INSTALLMENTS }]}
                format={brl}
                tick={(v) => num(v)}
                directLabels
                height={320}
              />
              <OpenInstallments key={invoice.id} items={openInstallments(invoice.month, current)} />
            </div>
          )}
        </>
      )}

      {importing && ready && (
        <ImportModal
          invoices={allInvoices}
          transactions={allTransactions}
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setPicked(m);
            setImporting(false);
          }}
        />
      )}
      {editing && (
        <CategoryModal
          name={editing.merchant}
          amount={editing.amount}
          own={!!editing.category}
          ownLabel="Só esta compra"
          current={categoryOf(editing, rules)}
          categories={categories}
          corrected={!!editing.category || !!ruleOf(editing)}
          onSave={(category, onlyThis) => saveCategory(editing, category, onlyThis)}
          onReset={() => resetCategory(editing)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
