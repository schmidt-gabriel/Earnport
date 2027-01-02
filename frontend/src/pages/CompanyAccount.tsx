import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ColumnChart } from "../components/charts";
import { CompanyLink } from "../components/CompanyLink";
import StatementAlerts from "../components/StatementAlerts";
import CompanyHeader from "../components/CompanyHeader";
import { ImportButton } from "../components/importing";
import { StatCards } from "../components/spending";
import { Figure, ImportModal } from "../components/statements";
import { brlTick } from "../lib/labels";
import { counted } from "../lib/numberFormat";
import { WARN, resultTone } from "../lib/tone";
import { LoadCard } from "../components/loading";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { Button, Card, CardTitle, EmptyCard, ErrorText, Field, Select } from "../components/ui";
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
  filterMovements,
  pendingMatches,
  personalMonths,
  personalUncovered,
  problemOf,
  recordDate,
  relationsOf,
  type CompanyMatch,
  type CompanyRecord,
  type CompanyTransaction,
  type Mark,
  type MovementFilter,
  type PersonalMonth,
  type Relation,
} from "../lib/companyAccount";
import { localDay, statementAlerts, statementPeriods } from "../lib/coverage";
import {
  PAID_ELSEWHERE,
  PERSONAL_NOTES,
  isPersonalDistribution,
  suggestedIrrf,
  type ProfitDistribution,
} from "../lib/types";
import { anchor } from "../lib/pending";
import { useArrival } from "../lib/useArrival";
import { reload } from "../lib/useCollection";
import { useCompanyRelations } from "../lib/useCompanyRelations";
import { MONTH_SHORT, isMonth, monthYear, newestFirst } from "../lib/period";
import { useYear } from "../lib/year";

const IN = "var(--viz-s1)";
const OUT = "var(--viz-s2)";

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
      {[...matches].reverse().map((m) => {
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
  const { saving, error, run } = useSubmit();
  const chosen = items.filter((item) => ids.has(idOf(item)));

  function toggle(id: string) {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    setIds(next);
  }
  async function save(change: (chosen: T[]) => Promise<unknown>) {
    if (await run(() => change(chosen), "Não foi possível salvar tudo.")) setIds(new Set());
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
        <CardTitle>{title}</CardTitle>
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
      <ErrorText className="mt-2">{error}</ErrorText>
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
        {newestFirst(records, (r) => r.date).map((r) => {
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
  const { saving, error, run } = useSubmit();
  const filled = months.filter((m) => m.amount > 0); // the others would be deleted

  const save = (list: PersonalMonth[]) => run(() => onSave(list), "Não foi possível salvar tudo.");

  return (
    <div className="mt-4 border-t border-neutral-100 pt-2 dark:border-neutral-800">
      <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {newestFirst(months, (m) => m.month).map((m) => {
          const name = monthYear(m.month);
          const action = m.registered ? "Atualizar" : "Adicionar";
          return (
            <li key={m.month} data-item={anchor.personal(m)} className="flex items-center gap-2 py-1 text-sm tabular-nums sm:gap-4">
              <span className="min-w-0 flex-1">
                <span className="block">{name}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  {counted(m.count, "lançamento", "lançamentos")}
                </span>
                {m.registered > 0 && <span className={`block text-xs ${WARN}`}>Registrada {brl(m.registered)}</span>}
              </span>
              <span className="shrink-0 font-medium">{brl(m.amount)}</span>
              <Button
                variant="ghost"
                className="w-24"
                aria-label={`${action} ${name}`}
                disabled={saving}
                onClick={() => (m.amount > 0 || confirmDelete(`a distribuição de ${name.toLowerCase()}`)) && save([m])}
              >
                {action}
              </Button>
            </li>
          );
        })}
      </ul>
      <ErrorText className="mt-2">{error}</ErrorText>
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
      <CardTitle>Movimentação</CardTitle>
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
                {counted(listed.length, "lançamento", "lançamentos")} · Entradas{" "}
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

// The company's bank statement against Notas Fiscais, Despesas and Distribuição de
// Lucros. It only changes those records when asked to correct an amount or to mark
// an expense as paid from another account, and adds what is missing: an expense, an invoice or a month's personal distribution.
export default function CompanyAccount() {
  const queryClient = useQueryClient();
  const { year, period, setPeriod } = useYear();
  const { transactions, profits, lists, related } = useCompanyRelations();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<{ id: string; add?: boolean } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setImporting(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const load = loadOf(...lists);
  const ready = load.status === "ready";

  const all = transactions.list.data ?? [];
  const { records, matches, missing } = related;
  useArrival(ready, (p, id) => {
    if (p) setPeriod(p);
    const found = matches.some((m) => m.transaction.id === id);
    if (found) setEditing({ id });
    return found;
  });
  const inYear = (date: string) => date.startsWith(String(year));
  const current = matches.filter((m) => m.transaction.date.startsWith(period));
  const pending = pendingMatches(matches, String(year));
  const absent = absentRecords(missing, String(year));
  const income = sumSide(current, 1);
  const spending = sumSide(current, -1);

  const flows = MONTH_SHORT.map((label, i) => {
    const list = matches.filter((m) => m.transaction.date.startsWith(`${year}-${String(i + 1).padStart(2, "0")}`));
    return { label, values: [sumSide(list, 1), sumSide(list, -1)] };
  });
  // What the company paid for the owner counts along with what was distributed.
  const toRegister = personalMonths(related, records);
  const personal = personalUncovered(matches, toRegister, year);
  const shownToRegister = toRegister.filter((m) => m.month.startsWith(period));
  const hasPersonal =
    personal !== 0 || matches.some((m) => m.record?.personal && inYear(m.record.date));
  const distributed = (profits.list.data ?? []).reduce((s, d) => s + (inYear(d.month) ? d.amount : 0), 0);
  const today = localDay(new Date());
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
      await reload(queryClient, "account_rules", "account_transactions");
    }
  }

  async function markElsewhere(list: CompanyRecord[]) {
    try {
      for (const r of list) {
        await pb.collection("expenses").update(r.key.split(":")[1], { paid_elsewhere: true }, { requestKey: null });
      }
    } finally {
      await reload(queryClient, "expenses");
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
      await reload(queryClient, "profit_distributions");
    }
  }

  return (
    <div className="viz space-y-6">
      <CompanyHeader title="Conta" subtitle={all.length ? "Extrato importado" : undefined}>
        <ImportButton disabled={!ready} onClick={() => setImporting(true)}>Importar extrato</ImportButton>
      </CompanyHeader>

      {load.status !== "ready" ? (
        <LoadCard load={load} what="o extrato" />
      ) : !all.length ? (
        <EmptyCard message="Nenhum extrato importado.">
          <ImportButton onClick={() => setImporting(true)}>Importar extrato</ImportButton>
        </EmptyCard>
      ) : (
        <>
          <StatementAlerts items={statementAlerts(statementPeriods(all, today), today, "pj")} />
          <StatCards
            items={[
              { label: "Entradas", value: income, icon: "arrowIn" },
              { label: "Saídas", value: spending, icon: "arrowOut" },
              { label: isMonth(period) ? "Resultado do mês" : "Resultado do ano", value: income - spending, icon: "wallet", tone: resultTone(income - spending) },
              {
                label: "Sem registro",
                value: current.reduce((s, m) => s + (isUnregistered(m) ? Math.abs(m.transaction.amount) : 0), 0),
                icon: "question",
              },
            ]}
          />
          {(hasPersonal || shownToRegister.length > 0) && (
            <Card className="p-4">
              <CardTitle>Distribuição de lucros em {year}</CardTitle>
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
                onPick={(t) => setEditing({ id: t.id })}
                onAdd={(t) => setEditing({ id: t.id, add: true })}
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
            tick={brlTick}
          />
          <MovementsCard
            matches={current}
            empty={isMonth(period) ? "Nada neste mês." : "Nada neste ano."}
            onPick={(t) => setEditing({ id: t.id })}
          />
        </>
      )}

      {importing && ready && (
        <ImportModal
          account="company"
          onClose={() => setImporting(false)}
          onImported={(m) => {
            setPeriod(m);
            setImporting(false);
          }}
        />
      )}
      {editing && <CompanyLink {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
