import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ColumnChart } from "../components/charts";
import NewCompanyRecord from "../components/NewCompanyRecord";
import StatementAlerts from "../components/StatementAlerts";
import CompanyHeader from "../components/CompanyHeader";
import { ImportButton } from "../components/importing";
import { StatCards } from "../components/spending";
import { Figure, ImportModal, WARN } from "../components/statements";
import { Button, Card, Field, Modal, Select } from "../components/ui";
import { cents } from "../lib/account";
import { confirmDelete } from "../lib/confirm";
import { pb, fmtDate, brl, fromDateInput, num } from "../lib/pb";
import {
  KIND_LABEL,
  MARK_LABEL,
  NO_FILTER,
  RELATION_LABEL,
  absentRecords,
  companyKey,
  companyMeans,
  companyParty,
  correctionFor,
  daysApart,
  filterMovements,
  isMark,
  pendingMatches,
  personalMonths,
  personalUncovered,
  problemOf,
  recordDate,
  relateCompany,
  relationsOf,
  standingLink,
  taxExpense,
  type CompanyMatch,
  type CompanyRecord,
  type CompanyRule,
  type CompanyTransaction,
  type Mark,
  type MovementFilter,
  type PersonalMonth,
  type RecordKind,
  type Relation,
} from "../lib/companyAccount";
import { localDay, statementAlerts, statementPeriods } from "../lib/coverage";
import {
  PAID_ELSEWHERE,
  PERSONAL_NOTES,
  isPersonalDistribution,
  suggestedIrrf,
  type Expense,
  type ImportRecord,
  type ProfitDistribution,
  type TaxPeriod,
} from "../lib/types";
import { anchor } from "../lib/pending";
import { useArrival } from "../lib/useArrival";
import { useCollection, usePlatforms } from "../lib/useCollection";
import { MONTHS, isMonth, monthYear } from "../lib/period";
import { useYear } from "../lib/year";

const IN = "var(--viz-s1)";
const OUT = "var(--viz-s2)";
const LINK_DAYS = 62; // records offered around a transaction

const sumSide = (list: CompanyMatch[], side: 1 | -1) =>
  list.reduce((s, { transaction: t }) => s + (t.amount * side > 0 ? t.amount * side : 0), 0);

const isUnregistered = (m: CompanyMatch) => problemOf(m) === "unregistered";
const noteOf = (m: CompanyMatch) => {
  if (isUnregistered(m)) return RELATION_LABEL.unregistered;
  return problemOf(m) ? `Diferença ${brl(m.difference)}` : "";
};

function Movements({
  matches,
  onPick,
  onAdd,
  selected,
  onToggle,
}: {
  matches: CompanyMatch[];
  onPick: (t: CompanyTransaction) => void;
  onAdd?: (t: CompanyTransaction) => void; // with it, so does a button for the missing record
  selected?: Set<string>; // with it, what has no record gets a checkbox
  onToggle?: (id: string) => void;
}) {
  return (
    <ul className="@container mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
      {matches.map((m) => {
        const t = m.transaction;
        return (
          <li key={t.id} data-item={t.id} className="flex items-center @max-lg:flex-wrap">
            {selected && (
              <label className="w-6 shrink-0 max-lg:flex max-lg:w-10 max-lg:items-center">
                {isUnregistered(m) && (
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${companyParty(t.description)}, ${fmtDate(t.date)}`}
                    checked={selected.has(t.id)}
                    onChange={() => onToggle?.(t.id)}
                  />
                )}
              </label>
            )}
            <button
              type="button"
              onClick={() => onPick(t)}
              className="flex min-w-0 flex-1 items-center gap-4 rounded-lg max-sm:flex-wrap max-sm:gap-y-0 px-2 py-2 text-left text-sm tabular-nums hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
            >
              <span className="w-20 shrink-0 text-neutral-500 max-sm:w-full max-sm:text-xs dark:text-neutral-400">{fmtDate(t.date)}</span>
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
            {onAdd && (
              // Empty on a wide screen, so the amounts stay lined up.
              <span className="w-26 shrink-0 text-right @max-lg:-mt-1 @max-lg:w-full @max-lg:empty:hidden">
                {isUnregistered(m) && (
                  <Button
                    variant="ghost"
                    aria-label={`Adicionar ${t.amount < 0 ? "despesa" : "nota"}: ${companyParty(t.description)}, ${fmtDate(t.date)}`}
                    onClick={() => onAdd(t)}
                  >
                    {t.amount < 0 ? "+ Despesa" : "+ Nota"}
                  </Button>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Rows picked by checkbox to be changed together. What is no longer offered leaves
// the selection by itself, so after a failure only what is left stays selected.
function useSelection<T>(items: T[], idOf: (item: T) => string) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const chosen = items.filter((item) => ids.has(idOf(item)));

  function toggle(id: string) {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    setIds(next);
  }
  async function save(change: (chosen: T[]) => Promise<unknown>) {
    setSaving(true);
    setError("");
    try {
      await change(chosen);
      setIds(new Set());
    } catch {
      setError("Não foi possível salvar tudo.");
    }
    setSaving(false);
  }
  return {
    ids,
    chosen,
    saving,
    error,
    toggle,
    save,
    all: items.length > 0 && chosen.length === items.length,
    several: items.length > 1,
    toggleAll: (on: boolean) => setIds(new Set(on ? items.map(idOf) : [])),
  };
}

// The heading of a list with checkboxes and, once something is selected, what can be
// done with it. `children` are the buttons, beside the total or, with `options` there, below.
function SelectionHeader({
  title,
  selection,
  total,
  options,
  children,
}: {
  title: string;
  selection: ReturnType<typeof useSelection>;
  total: number;
  options?: ReactNode;
  children: ReactNode;
}) {
  const { chosen, all, several, toggleAll, error } = selection;
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-semibold">{title}</h2>
        {several && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              aria-label={`Selecionar todos: ${title}`}
              checked={all}
              onChange={(e) => toggleAll(e.target.checked)}
            />
            Selecionar todos
          </label>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="sticky top-2 z-10 max-lg:top-16 mt-3 space-y-2 rounded-lg border border-neutral-200 bg-white p-3 text-sm dark:border-neutral-700 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="tabular-nums">
              {num(chosen.length, 0)} · {brl(total)}
            </span>
            {options ?? children}
          </div>
          {options && <div className="flex flex-wrap justify-end gap-2">{children}</div>}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </>
  );
}

// The year's differences. What has no record can be marked several at a time; a
// difference in amount is settled one by one, in "Relacionar".
function PendingCard({
  year,
  matches,
  onPick,
  onAdd,
  onMark,
}: {
  year: number;
  matches: CompanyMatch[];
  onPick: (t: CompanyTransaction) => void;
  onAdd: (t: CompanyTransaction) => void;
  onMark: (list: CompanyTransaction[], mark: Mark, wholeName: boolean) => Promise<unknown>;
}) {
  const [wholeName, setWholeName] = useState(false);
  const selection = useSelection(
    matches.filter(isUnregistered).map((m) => m.transaction),
    (t) => t.id,
  );
  const { chosen, saving } = selection;
  const mark = (value: Mark) => selection.save((list) => onMark(list, value, wholeName));

  return (
    <Card className="p-4">
      <SelectionHeader
        title={`Não bate em ${year}`}
        selection={selection}
        total={chosen.reduce((s, t) => s + Math.abs(t.amount), 0)}
        options={
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={wholeName} onChange={(e) => setWholeName(e.target.checked)} />
            Todos com estes nomes
          </label>
        }
      >
        <Button variant="ghost" disabled={saving} onClick={() => mark("none")}>{MARK_LABEL.none}</Button>
        {chosen.every((t) => t.amount < 0) && (
          <Button disabled={saving} onClick={() => mark("personal")}>{MARK_LABEL.personal}</Button>
        )}
      </SelectionHeader>
      <Movements matches={matches} onPick={onPick} onAdd={onAdd} selected={selection.ids} onToggle={selection.toggle} />
    </Card>
  );
}

// The year's records the statement does not show. An expense may have been paid from
// another account, which takes it off the list and changes nothing else.
function AbsentCard({
  year,
  records,
  onElsewhere,
}: {
  year: number;
  records: CompanyRecord[];
  onElsewhere: (list: CompanyRecord[]) => Promise<unknown>;
}) {
  const expenses = records.filter((r) => r.kind === "expenses");
  const selection = useSelection(expenses, (r) => r.key);
  return (
    <Card className="p-4">
      <SelectionHeader
        title={`Fora do extrato em ${year}`}
        selection={selection}
        total={selection.chosen.reduce((s, r) => s + Math.abs(r.amounts[0]), 0)}
      >
        <Button disabled={selection.saving} onClick={() => selection.save(onElsewhere)}>
          {PAID_ELSEWHERE}
        </Button>
      </SelectionHeader>
      <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
        {records.map((r) => {
          const isExpense = r.kind === "expenses";
          // The whole row is the target of its checkbox.
          const Row = isExpense ? "label" : "div";
          return (
            <li key={r.key} data-item={r.key}>
              <Row
                className={`flex items-center py-2 pr-2 text-sm tabular-nums ${expenses.length ? "" : "pl-2"} ${
                  isExpense ? "cursor-pointer rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800/50" : ""
                }`}
              >
                {expenses.length > 0 && (
                  // Empty beside the other kinds, so the names stay lined up.
                  <span className="flex w-8 shrink-0 items-center max-lg:w-10">
                    {isExpense && (
                      <input
                        type="checkbox"
                        checked={selection.ids.has(r.key)}
                        onChange={() => selection.toggle(r.key)}
                      />
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block lg:truncate">{r.label}</span>
                  <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                    {KIND_LABEL[r.kind]} · {recordDate(r)}
                  </span>
                </span>
                <span className="ml-4 shrink-0 font-medium">{brl(r.amounts[0])}</span>
              </Row>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// The months whose personal expenses are not, or no longer, a distribution.
function PersonalMonths({
  months,
  onSave,
}: {
  months: PersonalMonth[];
  onSave: (months: PersonalMonth[]) => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const filled = months.filter((m) => m.amount > 0); // the others would be deleted

  async function save(list: PersonalMonth[]) {
    setSaving(true);
    setError("");
    try {
      await onSave(list);
    } catch {
      setError("Não foi possível salvar tudo.");
    }
    setSaving(false);
  }

  return (
    <div className="mt-4 border-t border-neutral-100 pt-2 dark:border-neutral-800">
      <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {months.map((m) => {
          const name = monthYear(m.month);
          const action = m.registered ? "Atualizar" : "Adicionar";
          return (
            <li key={m.month} data-item={anchor.personal(m)} className="flex items-center gap-2 py-1 text-sm tabular-nums sm:gap-4">
              <span className="min-w-0 flex-1">
                <span className="block">{name}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  {num(m.count, 0)} {m.count === 1 ? "lançamento" : "lançamentos"}
                </span>
                {m.registered > 0 && <span className={`block text-xs ${WARN}`}>Registrada {brl(m.registered)}</span>}
              </span>
              <span className="shrink-0 font-medium">{brl(m.amount)}</span>
              <Button
                variant="ghost"
                className="w-24"
                aria-label={`${action} ${name}`}
                disabled={saving}
                onClick={() => (m.amount > 0 || confirmDelete(`a distribuição de ${name}`)) && save([m])}
              >
                {action}
              </Button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {filled.length > 1 && (
        <div className="mt-2 flex justify-end">
          <Button disabled={saving} onClick={() => save(filled)}>
            {saving ? "Salvando..." : filled.some((m) => m.registered) ? "Atualizar todas" : "Adicionar todas"}
          </Button>
        </div>
      )}
    </div>
  );
}

// The transactions of the period, last on the page: a whole year of rows would
// push the checks out of sight. The filters are its own and survive the period.
function MovementsCard({
  matches,
  empty,
  onPick,
}: {
  matches: CompanyMatch[];
  empty: string;
  onPick: (t: CompanyTransaction) => void;
}) {
  const [filter, setFilter] = useState(NO_FILTER);
  const change = (next: Partial<MovementFilter>) => setFilter({ ...filter, ...next });
  const present = new Set(matches.flatMap(relationsOf));
  const relations = (Object.keys(RELATION_LABEL) as Relation[]).filter((r) => present.has(r) || r === filter.relation);
  const listed = filterMovements(matches, filter);
  return (
    <Card className="p-4">
      <h2 className="font-semibold">Movimentação</h2>
      {matches.length ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Tipo">
              <Select value={filter.side} onChange={(e) => change({ side: e.target.value as MovementFilter["side"] })}>
                <option value="">Todos</option>
                <option value="in">Entradas</option>
                <option value="out">Saídas</option>
              </Select>
            </Field>
            <Field label="Relação">
              <Select
                value={filter.relation}
                onChange={(e) => change({ relation: e.target.value as MovementFilter["relation"] })}
              >
                <option value="">Todas</option>
                {relations.map((r) => <option key={r} value={r}>{RELATION_LABEL[r]}</option>)}
              </Select>
            </Field>
          </div>
          {listed.length ? (
            <>
              <p className="mt-3 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                {num(listed.length, 0)} {listed.length === 1 ? "lançamento" : "lançamentos"} · Entradas{" "}
                {brl(sumSide(listed, 1))} · Saídas {brl(sumSide(listed, -1))}
              </p>
              <Movements matches={listed} onPick={onPick} />
            </>
          ) : (
            <div className="mt-3 flex items-center justify-between gap-4 text-sm text-neutral-500 dark:text-neutral-400">
              Nada encontrado.
              <Button variant="ghost" onClick={() => setFilter(NO_FILTER)}>Limpar</Button>
            </div>
          )}
        </>
      ) : (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">{empty}</p>
      )}
    </Card>
  );
}

type Correction = NonNullable<ReturnType<typeof correctionFor>>;

function LinkModal({
  match,
  records,
  transactions,
  byName,
  onClose,
  onAdd,
  onSave,
}: {
  match: CompanyMatch;
  records: CompanyRecord[];
  transactions: CompanyTransaction[];
  byName?: Mark; // what its name is marked as
  onClose: () => void;
  onAdd: (proLabore?: number) => void;
  onSave: (link: string, wholeName: boolean, correction: Correction | null) => Promise<unknown>;
}) {
  const t = match.transaction;
  // Covered by a personal distribution, its mark is still what it goes by.
  const unrelated = !match.record || !!match.record.personal;
  const own = standingLink(t, records);
  const [link, setLink] = useState(own || (unrelated && byName) || "");
  const [wholeName, setWholeName] = useState(!own);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const offered = records
    .filter((r) => r.key === own || (r.amounts[0] > 0 === t.amount > 0 && daysApart(r.date, t.date) <= LINK_DAYS))
    .sort((a, b) => daysApart(a.date, t.date) - daysApart(b.date, t.date));

  const chosen = records.find((r) => r.key === link);
  // Back to automatic from a choice of its own: what it will find is not known yet.
  const correction = isMark(link) || (!link && own) ? null : correctionFor(match, transactions, chosen);

  async function save(correct: boolean) {
    setSaving(true);
    setError("");
    try {
      await onSave(link, wholeName, correct ? correction : null);
      onClose();
    } catch {
      setError("Não foi possível salvar.");
      setSaving(false);
    }
  }

  return (
    <Modal title="Relacionar" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(false);
        }}
        className="space-y-4"
      >
        <div className="flex justify-between gap-4 text-sm tabular-nums">
          <div className="min-w-0">
            <p>{companyParty(t.description)}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</p>
          </div>
          <p className="shrink-0 font-medium">{brl(t.amount)}</p>
        </div>
        <Field label="Registro">
          <Select value={link} onChange={(e) => setLink(e.target.value)}>
            <option value="">Automático{!own && match.record && !unrelated ? `: ${match.record.label}` : ""}</option>
            <option value="none">{MARK_LABEL.none}</option>
            {t.amount < 0 && <option value="personal">{MARK_LABEL.personal}</option>}
            {(Object.keys(KIND_LABEL) as RecordKind[]).map((kind) => {
              const list = offered.filter((r) => r.kind === kind);
              return list.length ? (
                <optgroup key={kind} label={KIND_LABEL[kind]}>
                  {list.map((r) => (
                    <option key={r.key} value={r.key}>
                      {recordDate(r)} · {r.label} · {brl(Math.abs(r.amounts[0]))}{r.elsewhere && " · Outra conta"}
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
        {link === "" && byName && !own && (
          <p className={`text-sm ${WARN}`}>Volta a conferir todos deste nome.</p>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {correction && (
          <div className="space-y-1 text-sm tabular-nums">
            <p className="flex justify-between gap-4">
              <span className="text-neutral-500 dark:text-neutral-400">Registrado</span>
              {brl(correction.registered)}
            </p>
            <p className="flex justify-between gap-4">
              <span className="text-neutral-500 dark:text-neutral-400">No extrato</span>
              {brl(correction.paid)}
            </p>
            <p className={`pt-1 ${WARN}`}>Corrigir o registro para {brl(correction.paid)}?</p>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {unrelated && !match.refunded && (
            <Button type="button" variant="ghost" className="mr-auto -ml-3" disabled={saving} onClick={() => onAdd()}>
              {t.amount < 0 ? "Adicionar despesa" : "Adicionar nota"}
            </Button>
          )}
          {match.record?.kind === "profit_distributions" && match.difference < 0 && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto -ml-3"
              disabled={saving}
              onClick={() => onAdd(-match.difference)}
            >
              Adicionar pró-labore
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          {correction ? (
            <>
              <Button type="submit" variant="ghost" disabled={saving}>Manter</Button>
              <Button type="button" disabled={saving} onClick={() => save(true)}>
                {saving ? "Salvando..." : "Corrigir"}
              </Button>
            </>
          ) : (
            <Button type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

// The company's bank statement against Notas Fiscais, Despesas and Distribuição de
// Lucros. It only changes those records when asked to correct an amount or to mark
// an expense as paid from another account, and adds what is missing: an expense, an invoice or a month's personal distribution.
export default function CompanyAccount() {
  const queryClient = useQueryClient();
  const { year, period, setPeriod } = useYear();
  const transactions = useCollection<CompanyTransaction>("account_transactions", { sort: "date,position" });
  const rules = useCollection<CompanyRule>("account_rules", { sort: "party" });
  const imports = useCollection<ImportRecord>("imports", { sort: "convert_day" });
  const expenses = useCollection<Expense>("expenses", { sort: "date" });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month" });
  const taxes = useCollection<TaxPeriod>("tax_periods", { sort: "year,quarter" });
  const platforms = usePlatforms();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState("");
  const [adding, setAdding] = useState<{ transaction: CompanyTransaction; proLabore?: number } | null>(null);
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
  const matched = relateCompany({
    transactions: all,
    rules: rules.list.data ?? [],
    imports: imports.list.data ?? [],
    expenses: expenses.list.data ?? [],
    profits: profits.list.data ?? [],
    platformName: platforms.name,
  });
  const { records, matches, missing } = matched;
  useArrival(ready, (p, id) => {
    if (p) setPeriod(p);
    setEditing(id);
    return matches.some((m) => m.transaction.id === id);
  });
  const inYear = (date: string) => date.startsWith(String(year));
  const current = matches.filter((m) => m.transaction.date.startsWith(period));
  const pending = pendingMatches(matches, String(year));
  const absent = absentRecords(missing, String(year));
  const income = sumSide(current, 1);
  const spending = sumSide(current, -1);

  const flows = MONTHS.map((name, i) => {
    const list = matches.filter((m) => m.transaction.date.startsWith(`${year}-${String(i + 1).padStart(2, "0")}`));
    return { label: name.slice(0, 3), values: [sumSide(list, 1), sumSide(list, -1)] };
  });
  // What the company paid for the owner counts along with what was distributed.
  const toRegister = personalMonths(matched, records);
  const personal = personalUncovered(matches, toRegister, year);
  const shownToRegister = toRegister.filter((m) => m.month.startsWith(period));
  const hasPersonal =
    personal !== 0 || matches.some((m) => m.record?.personal && inYear(m.record.date));
  const distributed = (profits.list.data ?? []).reduce((s, d) => s + (inYear(d.month) ? d.amount : 0), 0);
  const today = localDay(new Date());
  const picked = matches.find((m) => m.transaction.id === editing);
  const ruleOf = (t: CompanyTransaction) => (rules.list.data ?? []).find((r) => r.party === companyKey(t));

  // A mark goes to the name or to this transaction only. The name's own mark is
  // undone from a transaction that follows it, by going back to automatic or by
  // keeping that mark just there; an exception leaves the others as they are.
  async function saveLink(t: CompanyTransaction, link: string, wholeName: boolean, correction: Correction | null) {
    if (correction) {
      const id = correction.record.key.split(":")[1];
      if (correction.record.kind === "expenses") {
        await expenses.update.mutateAsync({ id, data: { amount: correction.paid } });
      } else {
        const usd = imports.list.data?.find((i) => i.id === id)?.amount_usd ?? 0;
        // The effective rate is BRL received / USD sent, as in Notas Fiscais.
        await imports.update.mutateAsync({ id, data: { amount_brl: correction.paid, rate: usd > 0 ? correction.paid / usd : 0 } });
      }
    }
    const rule = ruleOf(t);
    const named = isMark(link) && wholeName;
    if (named && !rule) await rules.create.mutateAsync({ party: companyKey(t), mark: link });
    if (named && rule && rule.mark !== link) await rules.update.mutateAsync({ id: rule.id, data: { mark: link } });
    if (rule && !named && !standingLink(t, records) && (link === "" || link === rule.mark)) {
      await rules.remove.mutateAsync(rule.id);
    }
    const own = named ? "" : link;
    if ((t.link ?? "") !== own) await transactions.update.mutateAsync({ id: t.id, data: { link: own } });
  }

  // Several at once, straight to the API so the lists reload only at the end.
  async function markMany(list: CompanyTransaction[], mark: Mark, wholeName: boolean) {
    const options = { requestKey: null };
    const setLink = (t: CompanyTransaction, link: string) =>
      pb.collection("account_transactions").update(t.id, { link }, options);
    try {
      if (wholeName) {
        for (const party of new Set(list.map(companyKey))) {
          await pb.collection("account_rules").create({ party, mark }, options);
        }
        for (const t of list) if (t.link) await setLink(t, "");
      } else {
        for (const t of list) await setLink(t, mark);
      }
    } finally {
      await Promise.all(
        ["account_rules", "account_transactions"].map((name) => queryClient.invalidateQueries({ queryKey: [name] })),
      );
    }
  }

  async function markElsewhere(list: CompanyRecord[]) {
    try {
      for (const r of list) {
        await pb.collection("expenses").update(r.key.split(":")[1], { paid_elsewhere: true }, { requestKey: null });
      }
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["expenses"] });
    }
  }

  // One personal distribution per month, one at a time. What is stored is read again
  // first, so trying again after a failure never adds a second one.
  async function savePersonal(list: PersonalMonth[]) {
    const options = { requestKey: null };
    const collection = pb.collection("profit_distributions");
    try {
      const stored = (await collection.getFullList<ProfitDistribution>(options)).filter(isPersonalDistribution);
      for (const { month, amount } of list) {
        const [own, ...repeated] = stored.filter((d) => d.month.startsWith(month));
        if (!own) {
          if (amount > 0) {
            await collection.create(
              {
                month: fromDateInput(`${month}-01`),
                amount,
                irrf: suggestedIrrf(amount, Number(month.slice(0, 4))),
                notes: PERSONAL_NOTES,
              },
              options,
            );
          }
          continue;
        }
        if (!amount) await collection.delete(own.id, options);
        else if (cents(own.amount) !== cents(amount)) await collection.update(own.id, { amount }, options);
        for (const d of repeated) await collection.delete(d.id, options);
      }
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["profit_distributions"] });
    }
  }

  return (
    <div className="viz space-y-6">
      <CompanyHeader title="Conta" subtitle="Extrato importado">
        <ImportButton disabled={!ready} onClick={() => setImporting(true)}>Importar extrato</ImportButton>
      </CompanyHeader>

      {!ready || !all.length ? (
        <Card className="p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
          {failed ? "Não foi possível carregar o extrato." : ready ? "Nenhum extrato importado." : "Carregando..."}
        </Card>
      ) : (
        <>
          <StatementAlerts items={statementAlerts(statementPeriods(all, today), today)} />
          <StatCards
            items={[
              { label: "Entradas", value: income, icon: "arrowIn" },
              { label: "Saídas", value: spending, icon: "arrowOut" },
              { label: isMonth(period) ? "Resultado do mês" : "Resultado do ano", value: income - spending, icon: "wallet" },
              {
                label: "Sem registro",
                value: current.reduce((s, m) => s + (isUnregistered(m) ? Math.abs(m.transaction.amount) : 0), 0),
                icon: "question",
              },
            ]}
          />
          {(hasPersonal || shownToRegister.length > 0) && (
            <Card className="p-4">
              <h2 className="font-semibold">Distribuição de lucros em {year}</h2>
              <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Figure label="Registrada" value={brl(distributed)} />
                <Figure label={MARK_LABEL.personal} value={brl(personal)} />
                <Figure label="Total" value={brl(distributed + personal)} />
              </div>
              {shownToRegister.length > 0 && <PersonalMonths key={year} months={shownToRegister} onSave={savePersonal} />}
            </Card>
          )}
          <div className="grid items-start grid-cols-1 gap-4 lg:grid-cols-2">
            {pending.length > 0 && (
              <PendingCard
                key={`pending-${year}`}
                year={year}
                matches={pending}
                onPick={(t) => setEditing(t.id)}
                onAdd={(transaction) => setAdding({ transaction })}
                onMark={markMany}
              />
            )}
            {absent.length > 0 && (
              <AbsentCard key={`absent-${year}`} year={year} records={absent} onElsewhere={markElsewhere} />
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
          <MovementsCard
            matches={current}
            empty={isMonth(period) ? "Nada neste mês." : "Nada neste ano."}
            onPick={(t) => setEditing(t.id)}
          />
        </>
      )}

      {importing && ready && (
        <ImportModal
          account="company"
          stored={all}
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setPeriod(m);
            setImporting(false);
          }}
        />
      )}
      {picked && (
        <LinkModal
          match={picked}
          records={records}
          transactions={all}
          byName={ruleOf(picked.transaction)?.mark}
          onClose={() => setEditing("")}
          onAdd={(proLabore) => {
            setAdding({ transaction: picked.transaction, proLabore });
            setEditing("");
          }}
          onSave={(link, wholeName, correction) => saveLink(picked.transaction, link, wholeName, correction)}
        />
      )}
      {adding && (
        <NewCompanyRecord
          {...adding}
          tax={taxExpense(adding.transaction, taxes.list.data ?? [])}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}
