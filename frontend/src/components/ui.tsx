import {
  useId,
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import {
  caretForDigitsRight,
  deleteAcrossSeparator,
  formatMoneyInput,
  parseMoneyInput,
  parsePastedMoney,
  toMoneyValue,
} from "../lib/money";
import { dateLimits } from "../lib/period";
import { useDialog } from "../lib/useDialog";
import { CardIcon } from "./cardIcons";
import { TopBarButton, useInTopBar, useMainButton } from "./topBar";

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "danger";
}) {
  const styles = {
    primary:
      "bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white",
    ghost:
      "bg-transparent text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800",
    danger: "bg-transparent text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40",
  }[variant];
  return (
    <button
      className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors max-lg:min-h-10 disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  );
}

// Header of every page: the title on the left, the actions on the right and, in
// `center`, the period lists (PeriodHeader). They are centred on the page whatever
// the width of the other two, on the title's line from 61rem of its own width
// (the same on every page), and on a line right below it when narrower. The
// height does not depend on the subtitle, so nothing moves between pages: with
// `center` it is one line, below the title from 61rem, where it runs below the lists
// or the actions if it has to, and at the other end of the title's line when narrower,
// where a part that does not fit wraps out of sight.
// `children` is the main button of the page, which below lg stands in the top bar instead
// (topBar.tsx).
export function PageHeader({
  title,
  subtitle,
  center,
  tools,
  section = false,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  center?: ReactNode;
  tools?: ReactNode; // what only changes the view: before the actions, or below the title on a phone
  section?: boolean; // heads a part of a page instead of the page
  children?: ReactNode;
}) {
  const { inPage, inBar } = useMainButton(children, section);
  const heading = section ? (
    <h2 className="text-lg/8 font-semibold">{title}</h2>
  ) : (
    <h1 className="text-2xl font-semibold">{title}</h1>
  );
  const small = "text-sm tabular-nums text-neutral-500 dark:text-neutral-400";
  if (!center)
    return (
      <div className="flex items-start gap-x-4 gap-y-3 max-sm:flex-wrap">
        <div className="min-w-0 flex-1 sm:min-h-14">
          {heading}
          {subtitle && <p className={`mt-1 ${small}`}>{subtitle}</p>}
        </div>
        {tools && <div className="max-sm:order-last max-sm:basis-full">{tools}</div>}
        {inPage && <div className="shrink-0 max-lg:-mt-1">{inPage}</div>}
        {inBar}
      </div>
    );
  return (
    <div className="@container">
      {/* The row of the title is as high as the button of lg, which not every page has. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline lg:@max-[61rem]:grid-rows-[minmax(2.375rem,auto)] @min-[61rem]:grid-cols-[minmax(0,1fr)_auto_1fr] @min-[61rem]:items-start @min-[61rem]:gap-x-4">
        {heading}
        <p
          className={`flex h-5 whitespace-pre @max-[61rem]:ml-3 @max-[61rem]:flex-wrap @max-[61rem]:justify-end @max-[61rem]:overflow-hidden @min-[61rem]:col-start-1 @min-[61rem]:row-start-2 @min-[61rem]:mt-1 @min-[61rem]:min-w-0 ${small}`}
        >
          {subtitle}
        </p>
        <div className="min-w-0 @max-[61rem]:col-span-full @max-[61rem]:mt-3 @min-[61rem]:col-start-2 @min-[61rem]:row-span-2 @min-[61rem]:row-start-1 @min-[61rem]:-mt-1">
          {center}
        </div>
        {inPage && (
          <div className="col-start-3 row-start-1 @max-[61rem]:ml-4 @max-[61rem]:self-center @min-[61rem]:row-span-2 @min-[61rem]:justify-self-end">
            {inPage}
          </div>
        )}
      </div>
      {inBar}
    </div>
  );
}

// Adds a record: beside the title of its page, or in the top bar, and where the page is empty.
export function AddButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  if (useInTopBar())
    return (
      <TopBarButton {...props} name="Adicionar" icon={<CardIcon name="plus" size={16} className="" />}>
        Adicionar
      </TopBarButton>
    );
  return <Button type="button" className="whitespace-nowrap" {...props}>+ Adicionar</Button>;
}

// Heads a card. What heads a group of cards is a PageHeader with `section` or an h2 of
// text-lg, and the name of a record on its own card is text-base. `as` is h3 inside a group
// that has an h2.
export function CardTitle({ children, note, as: Heading = "h2" }: { children: ReactNode; note?: ReactNode; as?: "h2" | "h3" }) {
  return (
    <div>
      <Heading className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">{children}</Heading>
      {note && <p className="mt-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">{note}</p>}
    </div>
  );
}

const BADGE = {
  neutral: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
  good: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-400",
  bad: "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400",
};

// The state of a record. The tones are those of lib/tone.ts.
export function Badge({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: keyof typeof BADGE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[tone]} ${className}`}>
      {children}
    </span>
  );
}

const emptyText = "text-sm text-neutral-500 dark:text-neutral-400";

// A page, or a part of one, with nothing to show yet: what is missing and, in
// `children`, the button that brings it.
export function EmptyCard({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <Card className="p-10 text-center">
      <p className={emptyText}>{message}</p>
      {children && <div className="mt-4">{children}</div>}
    </Card>
  );
}

// The same as the only row of a table.
export function EmptyRow({ columns, message, children }: { columns: number; message: string; children?: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns} className="px-4 py-8 text-center">
        <span className={`block ${emptyText}`}>{message}</span>
        {children && <span className="mt-4 block">{children}</span>}
      </td>
    </tr>
  );
}

// Outcome of a form's last action, beside its buttons.
export function SaveStatus({ status }: { status: { ok: boolean; text: string } | null }) {
  if (!status) return null;
  return (
    <span className={`text-sm ${status.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
      {status.text}
    </span>
  );
}

// Why something did not go through (lib/useSubmit.ts). It brings itself into sight, as
// what was pressed may be far down a list.
const intoSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });
export function ErrorText({ children, className = "" }: { children: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <p ref={intoSight} role="alert" className={`scroll-my-20 text-sm text-red-600 dark:text-red-400 ${className}`}>
      {children}
    </p>
  );
}

// End of the form of a dialog: what went wrong, and the buttons.
export function FormActions({
  saving,
  error,
  submit = "Salvar",
  submitting = "Salvando...",
  disabled = false,
  onCancel,
}: {
  saving: boolean;
  error: string;
  submit?: string;
  submitting?: string; // the same button while it saves
  disabled?: boolean; // nothing to save yet
  onCancel: () => void;
}) {
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancelar</Button>
        <Button type="submit" disabled={disabled || saving}>{saving ? submitting : submit}</Button>
      </div>
    </>
  );
}

// 16px below lg: iOS zooms into a field with smaller text.
const fieldClass =
  "w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 placeholder-neutral-400 outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder-neutral-500 dark:focus:border-neutral-400 dark:focus:ring-neutral-400 max-lg:min-h-10.5 lg:text-sm [&[readonly]]:bg-neutral-100 [&[readonly]]:text-neutral-600 dark:[&[readonly]]:bg-neutral-800 dark:[&[readonly]]:text-neutral-400";

// A date already stored outside the limits is left alone, not to hold the other fields.
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const stored = useRef(props.value);
  const limits = props.value !== stored.current && dateLimits(props.type);
  return <input className={fieldClass} {...limits} {...props} />;
}

// Cents-first money field: typed digits fill from the right ("1099" ->
// "10,99", or "10.99" in the "dot" number format) with the caret kept at the
// end; an edit in the middle keeps it beside the same digits. Focusing selects the whole value so typing replaces it. "0" typed into
// an empty field is a real zero ("0,00"); deleting the last significant digit
// empties it. A paste is read as a decimal number ("250" -> 250,00) and
// replaces the value. onChange hands back a plain number (or null when
// cleared); the formatted text never leaves the component. A required one takes no zero,
// as the backend refuses it.
export function MoneyInput({
  value,
  onChange,
  placeholder,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number | string | null | undefined;
  onChange: (value: number | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const zero = !!props.required && toMoneyValue(value) === 0;
  useLayoutEffect(() => ref.current?.setCustomValidity(zero ? "Informe um valor maior que zero." : ""), [zero]);
  // Digits to the right of the caret to restore after the next reformat
  // (separator-aware deletion); null = caret at the end.
  const pendingCaret = useRef<number | null>(null);
  // The mousedown that focused the field, so its mouseup can select all.
  const focusingClick = useRef(false);
  const display = formatMoneyInput(toMoneyValue(value));
  const placed = useRef(display);
  useLayoutEffect(() => {
    // Only a reformat moves the caret: on mount it would undo the selection
    // that `autoFocus` has just made.
    if (placed.current === display) return;
    placed.current = display;
    const el = ref.current;
    if (!el || document.activeElement !== el) return;
    const pos =
      pendingCaret.current === null
        ? el.value.length
        : caretForDigitsRight(el.value, pendingCaret.current);
    pendingCaret.current = null;
    el.setSelectionRange(pos, pos);
  }, [display]);
  return (
    <input
      {...props}
      ref={ref}
      className={fieldClass}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder ?? formatMoneyInput(0)}
      value={display}
      onChange={(e) => {
        const el = e.target;
        const inputType = (e.nativeEvent as InputEvent).inputType ?? "";
        const next = parseMoneyInput(el.value, inputType.startsWith("delete"));
        // An edit in the middle keeps the caret next to the same digits once
        // the value is reformatted, so a second Backspace removes the next
        // digit instead of the last cent. At the end it stays at the end.
        const caret = el.selectionStart;
        if (caret !== null && caret < el.value.length) {
          const digitsRight = el.value.slice(caret).replace(/\D/g, "").length;
          const nextDisplay = formatMoneyInput(next);
          if (nextDisplay === display) {
            // No re-render will follow: put the text back and place the caret now.
            el.value = display;
            const pos = caretForDigitsRight(display, digitsRight);
            el.setSelectionRange(pos, pos);
          } else {
            pendingCaret.current = digitsRight;
          }
        }
        onChange(next);
      }}
      onFocus={(e) => {
        props.onFocus?.(e);
        e.currentTarget.select();
      }}
      onMouseDown={(e) => {
        props.onMouseDown?.(e);
        focusingClick.current = document.activeElement !== e.currentTarget;
      }}
      onMouseUp={(e) => {
        props.onMouseUp?.(e);
        if (!focusingClick.current) return;
        focusingClick.current = false;
        const el = e.currentTarget;
        // A plain click collapses the selection made on focus: redo it. A drag
        // started by the focusing click keeps the range the user chose.
        if (el.selectionStart === el.selectionEnd) {
          e.preventDefault();
          el.select();
        }
      }}
      onKeyDown={(e) => {
        props.onKeyDown?.(e);
        if (e.defaultPrevented || (e.key !== "Backspace" && e.key !== "Delete")) return;
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const el = e.currentTarget;
        if (el.selectionStart === null || el.selectionStart !== el.selectionEnd) return;
        const edit = deleteAcrossSeparator(el.value, el.selectionStart, e.key);
        if (!edit) return;
        e.preventDefault();
        const next = parseMoneyInput(edit.text, true);
        const nextDisplay = formatMoneyInput(next);
        if (nextDisplay === display) {
          const pos = caretForDigitsRight(display, edit.digitsRight);
          el.setSelectionRange(pos, pos);
        } else {
          pendingCaret.current = edit.digitsRight;
        }
        onChange(next);
      }}
      onPaste={(e) => {
        props.onPaste?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        const pasted = parsePastedMoney(e.clipboardData.getData("text"));
        if (pasted !== null) onChange(pasted);
      }}
    />
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={fieldClass} {...props} />;
}

// Compact "Ordenar" selector for page headers: date (default) or name.
export function SortSelect({
  value,
  onChange,
  dateLabel,
}: {
  value: "date" | "name";
  onChange: (value: "date" | "name") => void;
  dateLabel: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
      Ordenar
      <select
        className={fieldClass.replace("w-full ", "").replace("py-2", "py-1.5")}
        value={value}
        onChange={(e) => onChange(e.target.value as "date" | "name")}
      >
        <option value="date">{dateLabel}</option>
        <option value="name">Nome</option>
      </select>
    </label>
  );
}

// `optional`: the form saves without it. Said here and nowhere else.
export function Field({ label, optional = false, children }: { label: string; optional?: boolean; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
        {label}
        {optional && <span className="font-normal text-neutral-500 dark:text-neutral-400"> (opcional)</span>}
      </span>
      {children}
    </label>
  );
}

export function Card({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      className={`rounded-2xl bg-white shadow-sm ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800 ${className}`}
    >
      {children}
    </div>
  );
}

// Table of records. Below lg every row becomes a stacked item (see .stack in
// index.css): a cell with data-cell="main" and one with "value" lead, the others
// follow in small print and "actions" close it. A cell that says nothing without
// its header carries it in data-label.
export function TableCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Card className="overflow-hidden lg:overflow-x-auto">
      {title && <div className="px-4 py-3"><CardTitle>{title}</CardTitle></div>}
      <table className="stack w-full text-sm">{children}</table>
    </Card>
  );
}

// `busy`: saving, when the form stays open until it is known how that went.
export function Modal({
  title,
  busy = false,
  onClose,
  children,
}: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { props, requestClose } = useDialog(onClose, busy);
  const heading = useId();
  return (
    <dialog
      {...props}
      data-overlay
      aria-labelledby={heading}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none items-center justify-center bg-black/40 p-4 text-inherit outline-none open:flex backdrop:bg-transparent"
    >
      <Card className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain">
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-4 max-lg:sticky max-lg:top-0 max-lg:z-10 max-lg:bg-white max-lg:py-2 dark:border-neutral-800 max-lg:dark:bg-neutral-900">
          <h2 id={heading} className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">{title}</h2>
          <Button type="button" variant="ghost" disabled={busy} onClick={requestClose} aria-label="Fechar">
            ✕
          </Button>
        </div>
        <div className="p-5">{children}</div>
      </Card>
    </dialog>
  );
}
