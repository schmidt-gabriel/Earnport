import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ColumnChart } from "../components/charts";
import { StatCards } from "../components/spending";
import { Figure, ImportModal, WARN } from "../components/statements";
import { Button, Card, Field, Modal, Select } from "../components/ui";
import { fmtDate, brl, num } from "../lib/pb";
import {
  KIND_LABEL,
  MARK_LABEL,
  companyKey,
  companyMeans,
  companyParty,
  companyRecords,
  daysApart,
  isMark,
  matchCompany,
  paidExpenses,
  type CompanyMatch,
  type CompanyRecord,
  type CompanyRule,
  type CompanyTransaction,
  type Mark,
  type RecordKind,
} from "../lib/companyAccount";
import type { Expense, ImportRecord, ProfitDistribution, TaxPeriod } from "../lib/types";
import { useCollection, usePlatforms } from "../lib/useCollection";
import { MONTHS, useYear } from "../lib/year";

const IN = "var(--viz-s1)";
const OUT = "var(--viz-s2)";
const LINK_DAYS = 62; // records offered around a transaction

const UNREGISTERED = "Sem registro";

const recordDate = (r: CompanyRecord) =>
  r.wholeMonth ? `${MONTHS[Number(r.date.slice(5, 7)) - 1]}/${r.date.slice(0, 4)}` : fmtDate(r.date);

const noteOf = (m: CompanyMatch) => {
  if (m.mark || m.refunded) return "";
  if (!m.record) return UNREGISTERED;
  return m.difference ? `Diferença ${brl(m.difference)}` : "";
};

function Movements({ matches, onPick }: { matches: CompanyMatch[]; onPick: (t: CompanyTransaction) => void }) {
  return (
    <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
      {matches.map((m) => {
        const t = m.transaction;
        return (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onPick(t)}
              className="flex w-full items-center gap-4 rounded-lg px-2 py-2 text-left text-sm tabular-nums hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
            >
              <span className="w-20 shrink-0 text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{companyParty(t.description)}</span>
                <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
                  {m.record?.label ??
                    (m.refunded ? "Estornado" : m.mark ? MARK_LABEL[m.mark] : companyMeans(t.description))}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-medium">{brl(t.amount)}</span>
                {noteOf(m) && <span className={`block text-xs ${WARN}`}>{noteOf(m)}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function LinkModal({
  match,
  records,
  byName,
  onClose,
  onSave,
}: {
  match: CompanyMatch;
  records: CompanyRecord[];
  byName?: Mark; // what its name is marked as
  onClose: () => void;
  onSave: (link: string, wholeName: boolean) => Promise<unknown>;
}) {
  const t = match.transaction;
  const [link, setLink] = useState(t.link || (!match.record && byName) || "");
  const [wholeName, setWholeName] = useState(!!byName || !t.link);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const offered = records
    .filter((r) => r.key === t.link || (r.amounts[0] > 0 === t.amount > 0 && daysApart(r.date, t.date) <= LINK_DAYS))
    .sort((a, b) => daysApart(a.date, t.date) - daysApart(b.date, t.date));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(link, wholeName);
      onClose();
    } catch {
      setError("Não foi possível salvar.");
      setSaving(false);
    }
  }

  return (
    <Modal title="Relacionar" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div className="flex justify-between gap-4 text-sm tabular-nums">
          <div className="min-w-0">
            <p>{companyParty(t.description)}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</p>
          </div>
          <p className="shrink-0 font-medium">{brl(t.amount)}</p>
        </div>
        <Field label="Registro">
          <Select value={link} onChange={(e) => setLink(e.target.value)}>
            <option value="">Automático{!t.link && match.record ? `: ${match.record.label}` : ""}</option>
            <option value="none">{MARK_LABEL.none}</option>
            {t.amount < 0 && <option value="personal">{MARK_LABEL.personal}</option>}
            {(Object.keys(KIND_LABEL) as RecordKind[]).map((kind) => {
              const list = offered.filter((r) => r.kind === kind);
              return list.length ? (
                <optgroup key={kind} label={KIND_LABEL[kind]}>
                  {list.map((r) => (
                    <option key={r.key} value={r.key}>
                      {recordDate(r)} · {r.label} · {brl(Math.abs(r.amounts[0]))}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </Select>
        </Field>
        {isMark(link) && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={wholeName} onChange={(e) => setWholeName(e.target.checked)} />
            Todos com este nome
          </label>
        )}
        {link === "" && byName && (
          <p className={`text-sm ${WARN}`}>Volta a conferir todos deste nome.</p>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
        </div>
      </form>
    </Modal>
  );
}

// The company's bank statement against Notas Fiscais, Despesas, Distribuição de
// Lucros and Impostos. It never changes those records.
export default function CompanyAccount() {
  const { year, setYear, month, setMonth } = useYear();
  const transactions = useCollection<CompanyTransaction>("account_transactions", { sort: "date,position" });
  const rules = useCollection<CompanyRule>("account_rules", { sort: "party" });
  const imports = useCollection<ImportRecord>("imports", { sort: "convert_day" });
  const expenses = useCollection<Expense>("expenses", { sort: "date" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const taxes = useCollection<TaxPeriod>("tax_periods", { sort: "year,quarter" });
  const platforms = usePlatforms();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const lists = [transactions.list, rules.list, imports.list, expenses.list, profits.list, taxes.list];
  const ready = lists.every((l) => l.data);
  const failed = lists.some((l) => l.isError);

  const all = transactions.list.data ?? [];
  const records = companyRecords(
    imports.list.data ?? [],
    paidExpenses(expenses.list.data ?? []),
    profits.list.data ?? [],
    taxes.list.data ?? [],
    platforms.name,
  );
  const { matches, missing } = matchCompany(
    all,
    records,
    new Map((rules.list.data ?? []).map((r) => [r.party, r.mark])),
  );
  const inYear = (date: string) => date.startsWith(String(year));
  const current = matches.filter((m) => m.transaction.date.startsWith(`${year}-${month}`));
  const pending = matches.filter((m) => inYear(m.transaction.date) && noteOf(m));
  const absent = missing.filter((r) => inYear(r.date));
  const sum = (list: CompanyMatch[], side: 1 | -1) =>
    list.reduce((s, { transaction: t }) => s + (t.amount * side > 0 ? t.amount * side : 0), 0);
  const income = sum(current, 1);
  const spending = sum(current, -1);

  const flows = MONTHS.map((name, i) => {
    const list = matches.filter((m) => m.transaction.date.startsWith(`${year}-${String(i + 1).padStart(2, "0")}`));
    return { label: name.slice(0, 3), values: [sum(list, 1), sum(list, -1)] };
  });
  // What the company paid for the owner counts along with what was distributed.
  const personal = matches.reduce(
    (s, m) => s - (m.mark === "personal" && inYear(m.transaction.date) ? m.transaction.amount : 0),
    0,
  );
  const distributed = (profits.list.data ?? []).reduce((s, d) => s + (inYear(d.month) ? d.amount : 0), 0);
  const picked = matches.find((m) => m.transaction.id === editing);
  const ruleOf = (t: CompanyTransaction) => (rules.list.data ?? []).find((r) => r.party === companyKey(t));

  // A mark goes to the name or to this transaction only; back to automatic
  // undoes both.
  async function saveLink(t: CompanyTransaction, link: string, wholeName: boolean) {
    const rule = ruleOf(t);
    const named = isMark(link) && wholeName;
    if (named && !rule) await rules.create.mutateAsync({ party: companyKey(t), mark: link });
    if (named && rule && rule.mark !== link) await rules.update.mutateAsync({ id: rule.id, data: { mark: link } });
    if (rule && (link === "" || (isMark(link) && !wholeName))) await rules.remove.mutateAsync(rule.id);
    const own = named ? "" : link;
    if ((t.link ?? "") !== own) await transactions.update.mutateAsync({ id: t.id, data: { link: own } });
  }

  return (
    <div className="viz space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Conta</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            {MONTHS[Number(month) - 1]} de {year}
          </p>
        </div>
        <Button disabled={!ready} onClick={() => setImporting(true)}>Importar extrato</Button>
      </div>

      {!ready || !all.length ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar o extrato." : ready ? "Nenhum extrato importado." : "Carregando..."}
        </Card>
      ) : (
        <>
          <StatCards
            items={[
              { label: "Entradas", value: income, icon: "arrowIn" },
              { label: "Saídas", value: spending, icon: "arrowOut" },
              { label: "Resultado do mês", value: income - spending, icon: "wallet" },
              {
                label: "Sem registro",
                value: current.reduce((s, m) => s + (noteOf(m) === UNREGISTERED ? Math.abs(m.transaction.amount) : 0), 0),
                icon: "question",
              },
            ]}
          />
          <Card className="p-4">
            <h2 className="font-semibold">Movimentação</h2>
            {current.length ? (
              <Movements matches={current} onPick={(t) => setEditing(t.id)} />
            ) : (
              <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nada neste mês.</p>
            )}
          </Card>
          {personal > 0 && (
            <Card className="p-4">
              <h2 className="font-semibold">Distribuição de lucros em {year}</h2>
              <div className="mt-3 grid grid-cols-3 gap-4">
                <Figure label="Registrada" value={brl(distributed)} />
                <Figure label={MARK_LABEL.personal} value={brl(personal)} />
                <Figure label="Total" value={brl(distributed + personal)} />
              </div>
            </Card>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {pending.length > 0 && (
              <Card className="p-4">
                <h2 className="font-semibold">Não bate em {year}</h2>
                <Movements matches={pending} onPick={(t) => setEditing(t.id)} />
              </Card>
            )}
            {absent.length > 0 && (
              <Card className="p-4">
                <h2 className="font-semibold">Fora do extrato em {year}</h2>
                <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
                  {absent.map((r) => (
                    <li key={r.key} className="flex items-center justify-between gap-4 px-2 py-2 text-sm tabular-nums">
                      <span className="min-w-0">
                        <span className="block truncate">{r.label}</span>
                        <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                          {KIND_LABEL[r.kind]} · {recordDate(r)}
                        </span>
                      </span>
                      <span className="shrink-0 font-medium">{brl(r.amounts[0])}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
          <ColumnChart
            title="Entradas e saídas"
            subtitle={String(year)}
            data={flows}
            series={[
              { key: "in", label: "Entradas", color: IN },
              { key: "out", label: "Saídas", color: OUT },
            ]}
            format={brl}
            tick={(v) => num(v)}
          />
        </>
      )}

      {importing && ready && (
        <ImportModal
          account="company"
          stored={all}
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setYear(Number(m.slice(0, 4)));
            setMonth(m.slice(5, 7));
            setImporting(false);
          }}
        />
      )}
      {picked && (
        <LinkModal
          match={picked}
          records={records}
          byName={ruleOf(picked.transaction)?.mark}
          onClose={() => setEditing("")}
          onSave={(link, wholeName) => saveLink(picked.transaction, link, wholeName)}
        />
      )}
    </div>
  );
}
