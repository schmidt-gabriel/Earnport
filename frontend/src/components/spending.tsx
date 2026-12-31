import { useEffect, useRef, useState, type ReactNode } from "react";
import { merchantKey } from "../lib/card";
import { inColumns } from "../lib/columns";
import { brl, fmtDate, num, pct } from "../lib/pb";
import { MONTHS, currentOrLatestMonth, isMonth, monthLabel, periodLabel } from "../lib/period";
import { counted } from "../lib/numberFormat";
import { CardIcon, categoryIcon, type IconName } from "./cardIcons";
import { useSubmit } from "../lib/useSubmit";
import { Button, Card, CardTitle, ErrorText, Field, Input, Modal, PageHeader, Select } from "./ui";

// Pieces shared by the Cartão and Conta pages: period picker, totals, spending
// by category, top 10 and the category correction.

const NEW_CATEGORY = "\u0000new";

export interface SpendingRow {
  id: string;
  date?: string; // no date column without it
  name: string;
  detail?: string;
  amount: number;
  action?: ReactNode;
}

export interface SpendingGroup {
  category: string;
  total: number;
  parts: { value: number; color: string }[];
  rows: SpendingRow[];
  action?: ReactNode; // beside the row, apart from what opens it
}

export { monthLabel };

// Row of options in a pill: the lists of the page header (PeriodHeader), whose
// width sizes them, and the years of a card that filters only itself.
// One too long for its place scrolls sideways, fading where there is more, with the selected
// option kept in sight or, with none, `rest`.
export function Segmented({
  label,
  options,
  value,
  rest,
  onChange,
  className = "",
  optionClass,
}: {
  label: string;
  options: { key: string; label: string; disabled?: boolean }[];
  value: string;
  rest?: string;
  onChange: (value: string) => void;
  className?: string;
  optionClass: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fade = () => {
      const left = el.scrollLeft;
      const right = el.scrollWidth - el.clientWidth - left;
      const [start, end] = [left, right].map((more) => (more > 1 ? "transparent" : "black"));
      el.style.maskImage =
        left > 1 || right > 1
          ? `linear-gradient(to right, ${start}, black 1.25rem, black calc(100% - 1.25rem), ${end})`
          : "";
    };
    // Runs once on observe, and again whenever the room for it changes.
    const observer = new ResizeObserver(() => {
      const target =
        el.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        el.querySelector<HTMLElement>("[data-rest]") ??
        el.querySelector<HTMLElement>("button:enabled");
      if (target) el.scrollLeft = target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2;
      fade();
    });
    observer.observe(el);
    el.addEventListener("scroll", fade, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", fade);
    };
  }, [value, rest, options.length]);
  return (
    // Without a scrollbar, which would change the height of the row.
    <div
      ref={box}
      role="group"
      aria-label={label}
      className={`relative flex max-w-full gap-1 overflow-x-auto rounded-lg bg-neutral-100 p-1 [scrollbar-width:none] @min-[44rem]:gap-0 dark:bg-neutral-800 ${className}`}
    >
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          disabled={o.disabled}
          aria-pressed={value === o.key}
          data-rest={o.key === rest || undefined}
          onClick={() => onChange(o.key)}
          className={`shrink-0 rounded-md py-1.5 text-sm font-medium tabular-nums max-lg:py-2.5 @min-[61rem]:@max-[68rem]:text-xs/5 transition-colors ${optionClass} ${
            o.disabled
              ? "text-neutral-300 dark:text-neutral-600"
              : value === o.key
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

const YEAR_OF = "Ano de "; // as periodLabel says a year

// Page header with the period picker: the years and, after them, the months of
// the selected one. No month selected is the whole year; the selected month,
// clicked again, clears, unless `monthRequired`. Without `months`, only the years.
//
// The subtitle starts with the period in words, as no month selected says little.
//
// PageHeader places the lists. Their size follows the header's own width too, so
// that five years fit: beside the title from 61rem (in a smaller text up to
// 68rem), and on one line below it from 44rem. Narrower than that they still share the
// line, smaller, and each scrolls by itself: the years in the width of two and a half, the
// months in what is left.
export function PeriodHeader({
  title,
  subtitle,
  years,
  months,
  period,
  shown = periodLabel(period),
  onPeriod,
  monthRequired = false,
  section = false,
  children,
}: {
  title: string;
  subtitle?: string; // after the period
  shown?: string; // the period in words
  years: string[];
  months?: string[]; // "YYYY-MM", of every year
  period: string; // "YYYY" or "YYYY-MM"
  onPeriod: (period: string) => void;
  monthRequired?: boolean;
  section?: boolean; // heads a part of a page instead of the page
  children?: ReactNode;
}) {
  const year = period.slice(0, 4);
  // Beside the other list on a narrow header, still 40px tall.
  const small = months ? "@max-[44rem]:px-2 @max-[44rem]:py-3 @max-[44rem]:text-xs/4" : "";
  return (
    <PageHeader
      title={title}
      subtitle={
        <>
          <span className="font-medium text-neutral-800 dark:text-neutral-200">
            {/* Beside the longest title a narrow phone has room for the year alone. */}
            {title.length > 20 && shown.startsWith(YEAR_OF) ? (
              <>
                <span className="@max-[21rem]:sr-only">{YEAR_OF}</span>
                {shown.slice(YEAR_OF.length)}
              </>
            ) : (
              shown
            )}
          </span>
          {subtitle && (
            <span>
              {shown && " · "}
              {subtitle}
            </span>
          )}
        </>
      }
      section={section}
      center={
        // The height is kept while the data loads.
        <div className="flex min-h-12 items-center justify-center gap-2 lg:@min-[44rem]:min-h-10">
          {years.length > 0 && (
            <Segmented
              label="Ano"
              options={years.map((y) => ({ key: y, label: y }))}
              value={year}
              onChange={onPeriod}
              className={months ? "shrink-0 @max-[44rem]:max-w-30 @max-[44rem]:gap-0" : ""}
              optionClass={`px-3 @min-[44rem]:px-2 @min-[61rem]:@max-[68rem]:px-1.5 ${small}`}
            />
          )}
          {/* Always the 12 months, so another year never moves the list. */}
          {years.length > 0 && months && (
            <Segmented
              key={year}
              label="Mês"
              options={MONTHS.map((name, i) => {
                const key = `${year}-${String(i + 1).padStart(2, "0")}`;
                return { key, label: name.slice(0, 3), disabled: !months.includes(key) };
              })}
              value={isMonth(period) ? period : ""}
              rest={currentOrLatestMonth(months.filter((m) => m.startsWith(year)))}
              onChange={(m) => {
                if (m !== period) onPeriod(m);
                else if (!monthRequired) onPeriod(year);
              }}
              className="min-w-0 @max-[44rem]:gap-0"
              optionClass={`w-10 @min-[44rem]:w-9 @min-[61rem]:@max-[68rem]:w-8 ${small}`}
            />
          )}
        </div>
      }
    >
      {children}
    </PageHeader>
  );
}

// `note` is a small line below the value, in pieces: those at its end are left out
// where they do not fit. One card with it makes room for it in all. `tone` is of a result
// (resultTone) or of what has to be looked at, said by a text instead of a value.
// Four cards make one row. An odd number makes two and a last row of three, and on a
// phone, where three do not fit, the first takes a row.
export function StatCards({
  items,
}: {
  items: { label: string; value: number | string; icon: IconName; note?: string[]; tone?: string }[];
}) {
  const noted = items.some((item) => item.note);
  const { row } = inColumns(items);
  const span = (item: (typeof items)[number]) => {
    if (!row.length) return "";
    return row.includes(item) ? "sm:col-span-2" : "max-sm:first:col-span-2 sm:col-span-3";
  };
  return (
    <div className={`grid grid-cols-2 gap-3 ${row.length ? "sm:grid-cols-6" : "xl:grid-cols-4"}`}>
      {items.map((item) => (
        <Card key={item.label} className={`p-3 sm:p-4 ${span(item)}`}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{item.label}</p>
            <CardIcon name={item.icon} size={16} />
          </div>
          <p className={`mt-1 font-semibold tabular-nums sm:text-lg ${item.tone ?? ""}`}>
            {typeof item.value === "string" ? item.value : brl(item.value)}
          </p>
          {noted && (
            // Of one line: what wraps falls out of it.
            <p className="mt-0.5 flex h-4 flex-wrap overflow-hidden text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
              {item.note?.map((piece) => (
                <span key={piece} className="whitespace-pre">{piece}</span>
              ))}
            </p>
          )}
        </Card>
      ))}
    </div>
  );
}

// The card's own width lays it out: one line, or, where it is narrow (a phone, half
// of a page), the bar below the name. A third of a page (`tight`) has the name on a
// line of its own. Its rows follow (`stacked` in index.css).
function CategoryRow({
  group,
  peak,
  total,
  open,
  onToggle,
  onEdit,
}: {
  group: SpendingGroup;
  peak: number;
  total?: number; // leaves the share out when missing
  open: boolean;
  onToggle: () => void;
  onEdit?: (id: string) => void;
}) {
  const parts = group.parts.filter((p) => p.value > 0);
  const share = total !== undefined;
  const width = (v: number) => `${peak > 0 ? (v / peak) * 100 : 0}%`;
  return (
    <Card className="@container/category overflow-hidden">
      <div className="flex flex-wrap items-center">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="grid min-w-0 flex-1 basis-80 grid-cols-[minmax(0,1fr)_minmax(3.5rem,auto)_2.75rem_1rem] items-center gap-x-2 gap-y-1 px-4 py-2 text-left tabular-nums tight:px-3 @xl/category:grid-cols-[11rem_minmax(0,1fr)_7rem_1rem] in-data-row:@xl/category:grid-cols-[13rem_minmax(0,1fr)_7rem_1rem] @xl/category:gap-x-4 @xl/category:gap-y-0 @xl/category:py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
        >
          <span className="flex min-w-0 items-center gap-3 text-sm font-medium tight:[grid-area:1/1/2/5] @xl/category:row-span-2">
            <CardIcon name={categoryIcon(group.category)} />
            <span className="min-w-0">{group.category}</span>
          </span>
          <span
            className={`flex h-2 gap-0.5 tight:[grid-area:3/1/4/5] @xl/category:h-4 @xl/category:[grid-area:1/2/3/3] ${share ? "[grid-area:2/1/3/3]" : "[grid-area:2/1/3/4]"}`}
            aria-hidden="true"
          >
            {parts.map((p, i) => (
              <span
                key={p.color}
                className={i === parts.length - 1 ? "rounded-r" : ""}
                style={{ width: width(p.value), background: p.color }}
              />
            ))}
          </span>
          <span
            className={`text-right text-sm font-medium [grid-area:1/2/2/4] tight:text-left tight:[grid-area:2/1/3/3] ${share ? "@xl/category:[grid-area:1/3/2/4]" : "@xl/category:[grid-area:1/3/3/4]"}`}
          >
            {brl(group.total)}
          </span>
          {share && (
            <span className="text-right text-xs text-neutral-500 [grid-area:2/3/3/4] dark:text-neutral-400">
              {pct(total ? (group.total / total) * 100 : 0)}%
            </span>
          )}
          <svg
            width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            className={`transition-transform [grid-area:1/4/3/5] tight:[grid-area:2/4/3/5] ${open ? "rotate-180" : ""}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {group.action && <div className="ml-auto w-48 shrink-0 pr-4 text-right max-sm:-mt-2 max-sm:w-auto max-sm:pb-1">{group.action}</div>}
      </div>
      {open && (
        <div className="overflow-x-auto border-t border-neutral-100 dark:border-neutral-800">
          <table className="stack w-full text-sm lg:@xl/category:min-w-[550px]">
            <tbody>
              {group.rows.map((t) => (
                <tr key={t.id} className="border-t border-neutral-100 first:border-t-0 dark:border-neutral-800">
                  {t.date && (
                    <td className="w-28 px-4 py-2 tabular-nums text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</td>
                  )}
                  <td data-cell="main" className="px-4 py-2">{t.name}</td>
                  <td className="px-4 py-2 tabular-nums text-neutral-500 dark:text-neutral-400">
                    {t.detail}
                  </td>
                  <td data-cell="value" className="px-4 py-2 text-right tabular-nums">{brl(t.amount)}</td>
                  <td data-cell="actions" className={`${t.action ? "w-48" : "w-24"} px-4 py-1 text-right`}>
                    {t.action}
                    {onEdit && (
                      <Button
                        variant="ghost"
                        aria-label={`Corrigir categoria de ${t.name}`}
                        onClick={() => onEdit(t.id)}
                      >
                        Corrigir
                      </Button>
                    )}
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

export function CategoryBreakdown({
  title,
  legend = [],
  groups,
  total,
  columns = false,
  onEdit,
}: {
  title: string;
  legend?: { label: string; color: string }[];
  groups: SpendingGroup[];
  total?: number;
  columns?: boolean; // two of them, where they fit (inColumns)
  onEdit?: (id: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const peak = Math.max(0, ...groups.map((g) => g.total));

  function toggle(category: string) {
    const next = new Set(open);
    if (!next.delete(category)) next.add(category);
    setOpen(next);
  }

  if (!groups.length) return null;
  const { columns: lists, row } = columns ? inColumns(groups) : { columns: [groups], row: [] };
  const card = (group: SpendingGroup) => (
    <CategoryRow
      key={group.category}
      group={group}
      peak={peak}
      total={total}
      open={open.has(group.category)}
      onToggle={() => toggle(group.category)}
      onEdit={onEdit}
    />
  );
  return (
    <div className="@container/cards">
      <h2 className="text-lg font-semibold">{title}</h2>
      {legend.length > 0 && (
        <div className="mt-1 flex gap-4 text-xs text-neutral-500 dark:text-neutral-400">
          {legend.map(({ label, color }) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[2px]" style={{ background: color }} />
              {label}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 space-y-2">
        {/* Each column is a list of its own, so opening a card only moves the ones below
            it. Where there is no room for two, they follow each other. */}
        {lists.length > 0 && (
          <div className={`grid items-start gap-x-3 gap-y-2 ${lists.length > 1 ? "@min-[44rem]/cards:grid-cols-2" : ""}`}>
            {lists.map((list, i) => (
              <div key={i} className="min-w-0 space-y-2">
                {list.map(card)}
              </div>
            ))}
          </div>
        )}
        {row.length > 0 && (
          <div data-row className="grid grid-cols-1 items-start gap-x-3 gap-y-2 @min-[44rem]/cards:grid-cols-3">
            {row.map(card)}
          </div>
        )}
      </div>
    </div>
  );
}

export function TopSpending({
  subtitle,
  items,
  total,
}: {
  subtitle: string;
  items: { key: string; name: string; category: string; total: number; rows: SpendingRow[] }[];
  total: number;
}) {
  const [openKey, setOpenKey] = useState("");
  const opened = items.find((m) => m.key === openKey);
  if (!items.length) return null;
  return (
    <Card className="p-4">
      <CardTitle note={subtitle}>Top 10 gastos</CardTitle>
      {/* Two columns read top to bottom: 1 to 5, then 6 to 10. */}
      <ol className="mt-3 grid grid-cols-1 gap-x-10 lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-5">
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
                  {counted(m.rows.length, "lançamento", "lançamentos")}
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
              {opened.rows.map((t) => (
                <tr key={t.id} className="border-b border-neutral-100 dark:border-neutral-800">
                  <td className="py-2">{fmtDate(t.date)}</td>
                  <td className="px-3 py-2 text-neutral-500 dark:text-neutral-400">
                    {t.detail}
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

export function CategoryModal({
  name: party,
  amount,
  current,
  categories,
  own,
  ownLabel,
  corrected,
  onSave,
  onReset,
  onClose,
}: {
  name: string;
  amount: number;
  current: string;
  categories: string[];
  own: boolean; // corrected on its own already
  ownLabel: string;
  corrected: boolean;
  onSave: (category: string, onlyThis: boolean) => Promise<void>;
  onReset: () => Promise<void>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(current);
  const [name, setName] = useState("");
  const [onlyThis, setOnlyThis] = useState(own);
  const submission = useSubmit();
  const { saving, error } = submission;

  async function run(action: () => Promise<void>) {
    if (await submission.run(action, "Não foi possível salvar a categoria.")) onClose();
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
    <Modal title="Corrigir categoria" busy={saving} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
          {party} · {brl(amount)}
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
          {ownLabel}
        </label>
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {corrected && (
            <Button type="button" variant="ghost" className="mr-auto" disabled={saving} onClick={() => run(onReset)}>
              Desfazer correção
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
        </div>
      </form>
    </Modal>
  );
}
