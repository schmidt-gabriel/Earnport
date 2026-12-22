import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { brl, fmtDate, fromDateInput, num, pb, pct } from "../lib/pb";
import { MONTHS } from "../lib/year";
import {
  DEFAULT_CATEGORIES,
  UNKNOWN,
  categoryOf,
  installmentForecast,
  invoiceSummary,
  merchantKey,
  monthFromFilename,
  openInstallments,
  parseCardCsv,
  samePurchase,
  type CardInvoice,
  type CardRule,
  type CardTransaction,
  type CategoryTotal,
  type ParsedTransaction,
} from "../lib/card";
import { ColumnChart } from "../components/charts";
import { Button, Card, Field, Input, Modal, Select } from "../components/ui";

const CASH = "var(--viz-s1)";
const INSTALLMENTS = "var(--viz-s2)";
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
  // Refunds can turn a part negative; a bar has no length for that.
  const width = (v: number) => `${peak > 0 ? (Math.max(0, v) / peak) * 100 : 0}%`;
  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
      >
        <span className="w-36 shrink-0 text-sm font-medium">{group.category}</span>
        <span className="flex h-4 min-w-0 flex-1 gap-0.5" aria-hidden="true">
          {group.cash > 0 && (
            <span
              className={group.installments > 0 ? "" : "rounded-r"}
              style={{ width: width(group.cash), background: CASH }}
            />
          )}
          {group.installments > 0 && (
            <span className="rounded-r" style={{ width: width(group.installments), background: INSTALLMENTS }} />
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

export default function CreditCard() {
  const invoices = useCollection<CardInvoice>("card_invoices_invest", { sort: "-month" });
  const transactions = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant" });
  const ruleRecords = useCollection<CardRule>("card_rules_invest", { sort: "merchant" });
  const [month, setMonth] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<CardTransaction | null>(null);
  const [error, setError] = useState("");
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
  const peak = Math.max(0, ...summary.categories.map((c) => Math.max(0, c.cash) + Math.max(0, c.installments)));
  const forecast = invoice ? installmentForecast(invoice.month, current) : [];
  const share = (v: number) => num(summary.total ? (v / summary.total) * 100 : 0);

  const custom = [...allRules, ...allTransactions]
    .map((r) => r.category)
    .filter((c): c is string => !!c && !DEFAULT_CATEGORIES.includes(c));
  const categories = [
    ...[...new Set([...DEFAULT_CATEGORIES.filter((c) => c !== UNKNOWN), ...custom])].sort((a, b) =>
      a.localeCompare(b, "pt-BR"),
    ),
    UNKNOWN,
  ];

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

  async function deleteInvoice() {
    if (!invoice || !window.confirm(`Excluir a fatura de ${monthLabel(invoice.month)}?`)) return;
    setError("");
    try {
      await invoices.remove.mutateAsync(invoice.id);
      setMonth("");
    } catch {
      setError("Não foi possível excluir a fatura.");
    }
  }

  function toggle(category: string) {
    const next = new Set(open);
    if (!next.delete(category)) next.add(category);
    setOpen(next);
  }

  return (
    <div className="viz space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Cartão</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Faturas importadas do CSV</p>
        </div>
        <div className="flex items-center gap-2">
          {invoice && (
            <>
              <Select aria-label="Fatura" value={invoice.month} onChange={(e) => setMonth(e.target.value)}>
                {allInvoices.map((i) => <option key={i.id} value={i.month}>{monthLabel(i.month)}</option>)}
              </Select>
              <Button variant="danger" onClick={deleteInvoice}>Excluir</Button>
            </>
          )}
          <Button className="whitespace-nowrap" disabled={!ready} onClick={() => setImporting(true)}>
            Importar CSV
          </Button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {!ready || !invoice ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar as faturas." : ready ? "Nenhuma fatura importada." : "Carregando..."}
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Total da fatura", value: summary.total },
              { label: `À vista (${share(summary.cash)}%)`, value: summary.cash },
              { label: `Parcelado (${share(summary.installments)}%)`, value: summary.installments },
              { label: "Ainda a vencer", value: summary.upcoming },
            ].map((item) => (
              <Card key={item.label} className="p-4">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{item.label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{brl(item.value)}</p>
              </Card>
            ))}
          </div>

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
                  onEdit={setEditing}
                />
              ))}
            </div>
          </div>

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
