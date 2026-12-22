import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { brl, fmtDate, fromDateInput, num, pb, pct } from "../lib/pb";
import { MONTHS } from "../lib/year";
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
  type CategoryTotal,
  type MonthInvoice,
  type ParsedTransaction,
} from "../lib/card";
import { CardIcon, categoryIcon, type IconName } from "../components/cardIcons";
import { ColumnChart } from "../components/charts";
import { Button, Card, Field, Input, Modal, Select } from "../components/ui";

const CASH = "var(--viz-s1)";
const INSTALLMENTS = "var(--viz-s2)";
const ESTIMATE = "var(--viz-neutral)";
const NEW_CATEGORY = "\u0000new";

// "2027-01" -> "Jan/27"
const monthLabel = (month: string) =>
  `${MONTHS[Number(month.slice(5, 7)) - 1].slice(0, 3)}/${month.slice(2, 4)}`;

const OPEN_ROWS = 5;

// Which purchases the forecast beside it is made of, and when each one ends.
function OpenInstallments({ items }: { items: ReturnType<typeof openInstallments> }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, OPEN_ROWS);
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Parcelas em aberto</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Quanto falta por compra</p>
      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        {shown.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-1.5">
            <div className="min-w-0">
              <p className="truncate text-sm">{item.merchant}</p>
              <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                {item.left === 1 ? "Falta 1" : `Faltam ${num(item.left)}`} · até {monthLabel(item.lastMonth)}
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
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const replaces = invoices.some((i) => i.month === month);

  async function readFile(file?: File) {
    setParsed(null);
    setError("");
    if (!file) return;
    try {
      setParsed(parseCardCsv(await file.text()));
      setMonth(monthFromFilename(file.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o CSV.");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) return;
    setSaving(true);
    setError("");
    try {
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
      await Promise.all(
        ["card_invoices_invest", "card_transactions_invest"].map((name) =>
          qc.invalidateQueries({ queryKey: [name] }),
        ),
      );
      onImported(month);
    } catch {
      setError("Não foi possível importar a fatura.");
      setSaving(false);
    }
  }

  return (
    <Modal title="Importar fatura" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Arquivo CSV">
          <Input type="file" accept=".csv,text/csv" onChange={(e) => readFile(e.target.files?.[0])} />
        </Field>
        {parsed && (
          <>
            <Field label="Mês da fatura">
              <Input
                required
                type="month"
                pattern="\d{4}-(0[1-9]|1[0-2])"
                placeholder="2027-01"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </Field>
            <p className="text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
              {num(parsed.length)} compras · {brl(parsed.reduce((s, t) => s + t.amount, 0))}
            </p>
            {replaces && (
              <p className="text-sm text-amber-600 dark:text-amber-400">Substitui a fatura já importada.</p>
            )}
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={!parsed || saving}>
            {saving ? "Importando..." : replaces ? "Substituir" : "Importar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CategoryModal({
  transaction,
  current,
  categories,
  corrected,
  onSave,
  onReset,
  onClose,
}: {
  transaction: CardTransaction;
  current: string;
  categories: string[];
  corrected: boolean;
  onSave: (category: string, onlyThis: boolean) => Promise<void>;
  onReset: () => Promise<void>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(current);
  const [name, setName] = useState("");
  const [onlyThis, setOnlyThis] = useState(!!transaction.category);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function run(action: () => Promise<void>) {
    setSaving(true);
    setError("");
    try {
      await action();
      onClose();
    } catch {
      setError("Não foi possível salvar a categoria.");
      setSaving(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const typed = name.trim();
    // Typing an existing name in another case must not split the category.
    const category =
      selected === NEW_CATEGORY
        ? (categories.find((c) => merchantKey(c) === merchantKey(typed)) ?? typed)
        : selected;
    if (category) run(() => onSave(category, onlyThis));
  }

  return (
    <Modal title="Corrigir categoria" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
          {transaction.merchant} · {brl(transaction.amount)}
        </p>
        <Field label="Categoria">
          <Select value={selected} onChange={(e) => setSelected(e.target.value)}>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={NEW_CATEGORY}>Nova categoria...</option>
          </Select>
        </Field>
        {selected === NEW_CATEGORY && (
          <Field label="Nome da categoria">
            <Input required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
          <input type="checkbox" checked={onlyThis} onChange={(e) => setOnlyThis(e.target.checked)} />
          Só esta compra
        </label>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          {corrected && (
            <Button type="button" variant="ghost" className="mr-auto" disabled={saving} onClick={() => run(onReset)}>
              Desfazer correção
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving}>Salvar</Button>
        </div>
      </form>
    </Modal>
  );
}

function CategoryRow({
  group,
  peak,
  total,
  open,
  onToggle,
  onEdit,
}: {
  group: CategoryTotal<CardTransaction>;
  peak: number;
  total: number;
  open: boolean;
  onToggle: () => void;
  onEdit: (t: CardTransaction) => void;
}) {
  const bar = barParts(group);
  const width = (v: number) => `${peak > 0 ? (v / peak) * 100 : 0}%`;
  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
      >
        <span className="flex w-44 shrink-0 items-center gap-3 text-sm font-medium">
          <CardIcon name={categoryIcon(group.category)} />
          <span className="min-w-0 truncate">{group.category}</span>
        </span>
        <span className="flex h-4 min-w-0 flex-1 gap-0.5" aria-hidden="true">
          {bar.cash > 0 && (
            <span
              className={bar.installments > 0 ? "" : "rounded-r"}
              style={{ width: width(bar.cash), background: CASH }}
            />
          )}
          {bar.installments > 0 && (
            <span className="rounded-r" style={{ width: width(bar.installments), background: INSTALLMENTS }} />
          )}
        </span>
        <span className="w-28 shrink-0 text-right tabular-nums">
          <span className="block text-sm font-medium">{brl(group.total)}</span>
          <span className="block text-xs text-neutral-500 dark:text-neutral-400">
            {pct(total ? (group.total / total) * 100 : 0)}%
          </span>
        </span>
        <svg
          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="overflow-x-auto border-t border-neutral-100 dark:border-neutral-800">
          <table className="w-full min-w-[550px] text-sm">
            <tbody>
              {group.transactions.map((t) => (
                <tr key={t.id} className="border-t border-neutral-100 first:border-t-0 dark:border-neutral-800">
                  <td className="w-28 px-4 py-2 tabular-nums text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</td>
                  <td className="px-4 py-2">{t.merchant}</td>
                  <td className="px-4 py-2 tabular-nums text-neutral-500 dark:text-neutral-400">
                    {t.installments > 0 && `${t.installment} de ${t.installments}`}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{brl(t.amount)}</td>
                  <td className="w-24 px-4 py-1 text-right">
                    <Button
                      variant="ghost"
                      aria-label={`Corrigir categoria de ${t.merchant}`}
                      onClick={() => onEdit(t)}
                    >
                      Corrigir
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function StatCards({ items }: { items: { label: string; value: number; icon: IconName }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <Card key={item.label} className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{item.label}</p>
            <CardIcon name={item.icon} size={16} />
          </div>
          <p className="mt-1 text-lg font-semibold tabular-nums">{brl(item.value)}</p>
        </Card>
      ))}
    </div>
  );
}

function CategoryBreakdown({
  summary,
  onEdit,
}: {
  summary: ReturnType<typeof invoiceSummary>;
  onEdit: (t: CardTransaction) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const peak = Math.max(0, ...summary.categories.map((c) => c.total));

  function toggle(category: string) {
    const next = new Set(open);
    if (!next.delete(category)) next.add(category);
    setOpen(next);
  }

  return (
    <div>
      <h2 className="text-lg font-semibold">Gastos por categoria</h2>
      <div className="mb-3 mt-1 flex gap-4 text-xs text-neutral-500 dark:text-neutral-400">
        {[["À vista", CASH], ["Parcelado", INSTALLMENTS]].map(([label, color]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px]" style={{ background: color }} />
            {label}
          </span>
        ))}
      </div>
      <div className="space-y-2">
        {summary.categories.map((group) => (
          <CategoryRow
            key={group.category}
            group={group}
            peak={peak}
            total={summary.total}
            open={open.has(group.category)}
            onToggle={() => toggle(group.category)}
            onEdit={onEdit}
          />
        ))}
      </div>
    </div>
  );
}

function TopMerchants({ items, total }: { items: ReturnType<typeof topMerchants>; total: number }) {
  const [openKey, setOpenKey] = useState("");
  const opened = items.find((m) => m.key === openKey);
  if (!items.length) return null;
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Top 10 gastos</h2>
      <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">Por loja</p>
      {/* Two columns read top to bottom: 1 to 5, then 6 to 10. */}
      <ol className="mt-3 grid gap-x-10 lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-5">
        {items.map((m, i) => (
          <li key={m.key}>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setOpenKey(m.key)}
              className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
            >
              <span className="w-5 shrink-0 text-right text-sm tabular-nums text-neutral-400 dark:text-neutral-500">
                {num(i + 1)}
              </span>
              <CardIcon name={categoryIcon(m.category)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{m.name}</span>
                <span className="block text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                  {num(m.transactions.length)} {m.transactions.length === 1 ? "lançamento" : "lançamentos"}
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block text-sm font-medium">{brl(m.total)}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">{pct(total ? (m.total / total) * 100 : 0)}%</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {opened && (
        <Modal title={opened.name} onClose={() => setOpenKey("")}>
          <table className="w-full text-sm tabular-nums">
            <tbody>
              {opened.transactions.map((t) => (
                <tr key={t.id} className="border-b border-neutral-100 dark:border-neutral-800">
                  <td className="py-2">{fmtDate(t.date)}</td>
                  <td className="px-3 py-2 text-neutral-500 dark:text-neutral-400">
                    {t.installments > 0 && `${t.installment} de ${t.installments}`}
                  </td>
                  <td className="py-2 text-right">{brl(t.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={2} className="pt-3">Total</td>
                <td className="pt-3 text-right">{brl(opened.total)}</td>
              </tr>
            </tfoot>
          </table>
        </Modal>
      )}
    </Card>
  );
}

const shareOf = (v: number, total: number) => num(total ? (v / total) * 100 : 0);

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
  onEdit: (t: CardTransaction) => void;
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
      <div className="grid gap-4 lg:grid-cols-2">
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
          subtitle={`Parcelas em aberto + média à vista (${num(next.invoices)} ${next.invoices === 1 ? "fatura" : "faturas"})`}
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
      <CategoryBreakdown summary={summary} onEdit={onEdit} />
      <TopMerchants items={topMerchants(transactions, rules)} total={summary.total} />
    </>
  );
}

type View = "invoice" | "year";

const VIEWS: { key: View; label: string }[] = [
  { key: "invoice", label: "Fatura" },
  { key: "year", label: "Ano" },
];

// Row of options in a pill. One too long for its place scrolls sideways, with
// the selected option kept in sight.
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const selected = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && selected) el.scrollLeft = selected.offsetLeft - (el.clientWidth - selected.offsetWidth) / 2;
  }, [value, options.length]);
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className="relative flex max-w-full gap-1 overflow-x-auto rounded-lg bg-neutral-100 p-1 [scrollbar-width:thin] dark:bg-neutral-800"
    >
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium tabular-nums transition-colors ${
            value === o.key
              ? "bg-white text-neutral-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
              : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function CreditCard() {
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const transactions = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const ruleRecords = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const [month, setMonth] = useState("");
  const [view, setView] = useState<View>("invoice");
  const [pickedYear, setPickedYear] = useState("");
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<CardTransaction | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const lists = [invoices.list, transactions.list, ruleRecords.list];
  const ready = lists.every((l) => l.data);
  const failed = lists.some((l) => l.isError);

  const allInvoices = invoices.list.data ?? [];
  const allTransactions = transactions.list.data ?? [];
  const allRules = ruleRecords.list.data ?? [];
  const rules = new Map(allRules.map((r) => [r.merchant, r.category]));
  // The latest invoice until another one is picked.
  const invoice = allInvoices.find((i) => i.month === month) ?? allInvoices[0];
  const current = allTransactions.filter((t) => t.invoice === invoice?.id);
  const summary = invoiceSummary(current, rules);
  const forecast = invoice ? installmentForecast(invoice.month, current) : [];
  const monthInvoices = allInvoices.map((i) => ({
    month: i.month,
    transactions: allTransactions.filter((t) => t.invoice === i.id),
  }));
  // The current year until another one is picked, or the latest with invoices.
  const years = [...new Set(allInvoices.map((i) => i.month.slice(0, 4)))];
  const thisYear = String(new Date().getFullYear());
  const year = [pickedYear, thisYear].find((y) => years.includes(y)) ?? years[0];

  const categories = categoryOptions([...allRules, ...allTransactions].map((r) => r.category));

  const ruleOf = (t: CardTransaction) => allRules.find((r) => r.merchant === merchantKey(t.merchant));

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
      <div className="grid items-center gap-4 xl:grid-cols-[1fr_minmax(0,auto)_1fr]">
        <div>
          <h1 className="text-2xl font-semibold">Cartão</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400 whitespace-nowrap">Faturas importadas do CSV</p>
        </div>
        <div className="flex min-w-0 items-center justify-center gap-2 xl:max-w-xl 2xl:max-w-3xl">
          {invoice && (
            <>
              <div className="shrink-0">
                <Segmented label="Período" options={VIEWS} value={view} onChange={setView} />
              </div>
              {/* Periods read left to right, oldest first. Both rows share one cell, the
                  unused one invisible, so switching views never moves the start. */}
              <div className="grid min-w-0 grid-cols-[minmax(0,auto)] justify-items-start">
                <div className={`col-start-1 row-start-1 max-w-full ${view === "invoice" ? "" : "invisible"}`}>
                  <Segmented
                    label="Fatura"
                    options={[...allInvoices].reverse().map((i) => ({ key: i.month, label: monthLabel(i.month) }))}
                    value={invoice.month}
                    onChange={setMonth}
                  />
                </div>
                <div className={`col-start-1 row-start-1 max-w-full ${view === "year" ? "" : "invisible"}`}>
                  <Segmented
                    label="Ano"
                    options={[...years].reverse().map((y) => ({ key: y, label: y }))}
                    value={year}
                    onChange={setPickedYear}
                  />
                </div>
              </div>
            </>
          )}
        </div>
        <div className="flex xl:justify-end">
          <Button className="whitespace-nowrap" disabled={!ready} onClick={() => setImporting(true)}>
            Importar CSV
          </Button>
        </div>
      </div>

      {!ready || !invoice ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar as faturas." : ready ? "Nenhuma fatura importada." : "Carregando..."}
        </Card>
      ) : view === "year" ? (
        <YearView year={year} invoices={monthInvoices} rules={rules} onEdit={setEditing} />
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
          <CategoryBreakdown summary={summary} onEdit={setEditing} />
          <TopMerchants items={topMerchants(current, rules)} total={summary.total} />

          {forecast.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              <ColumnChart
                title="Parcelas já contratadas"
                subtitle="R$ por fatura"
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
            setMonth(m);
            setView("invoice");
            setImporting(false);
          }}
        />
      )}
      {editing && (
        <CategoryModal
          transaction={editing}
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
