import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PRO_LABORE, companyParty, type CompanyTransaction, type taxExpense } from "../lib/companyAccount";
import { fmtDate, brl, fromDateInput, quote } from "../lib/pb";
import { expenseCategories, type Expense, type PlatformRecord, type RecurringService } from "../lib/types";
import { failureText } from "../lib/errors";
import { RECENT, useCollection } from "../lib/useCollection";
import { useSubmit } from "../lib/useSubmit";
import { Field, FormActions, Input, Modal, MoneyInput, Select } from "./ui";

const words = (s: string) => ` ${s.toUpperCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

const unique = (values: (string | undefined)[]) =>
  [...new Set(values.map((v) => v?.trim()).filter((v): v is string => !!v))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );

// The record missing for a bank transaction: an expense for money going out, an
// invoice for money coming in, with the statement's date and BRL amount, and the
// transaction linked to it. With `proLabore`, the expense is that part of a transfer
// that went beyond the distribution, which the transaction stays tied to. `tax` is
// what is known of the expense when the payment is a tax.
export default function NewCompanyRecord({
  transaction: t,
  proLabore,
  tax,
  onClose,
}: {
  transaction: CompanyTransaction;
  proLabore?: number;
  tax: ReturnType<typeof taxExpense>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const expenses = useCollection<Expense>("expenses", { sort: "date", staleTime: RECENT });
  const services = useCollection<RecurringService>("recurring_services", { sort: "exp_day", staleTime: RECENT });
  const imports = useCollection("imports", { sort: "convert_day", staleTime: RECENT });
  const transactions = useCollection<CompanyTransaction>("account_transactions", { sort: "date,position", staleTime: RECENT });
  // Inactive ones too: the statement goes back to platforms no longer in use.
  const platforms = useCollection<PlatformRecord>("platforms", { sort: "name", staleTime: RECENT }).list.data ?? [];
  const isExpense = t.amount < 0;
  const amount = proLabore ?? Math.abs(t.amount);

  const party = companyParty(t.description);
  const past = expenses.list.data ?? [];
  const recurring = services.list.data ?? [];
  const payees = unique([...recurring.map((s) => s.name), ...past.map((x) => x.payee)]);
  // "ACME TECNOLOGIA LTDA" is the "Acme" already in Despesas; the longest name wins.
  const known = payees
    .filter((p) => words(party).includes(words(p)))
    .sort((a, b) => b.length - a.length)[0];
  const categoryOf = (payee: string) =>
    past.filter((x) => x.payee?.trim() === payee).pop()?.category ??
    recurring.find((s) => s.name === payee)?.category ??
    "";

  const [payee, setPayee] = useState(proLabore ? PRO_LABORE : (tax?.payee ?? known ?? party));
  const [category, setCategory] = useState(proLabore ? PRO_LABORE : (tax?.category ?? (known ? categoryOf(known) : "")));
  const [platform, setPlatform] = useState(
    platforms.find((p) => words(party).includes(words(p.name)))?.id ?? "",
  );
  const [usd, setUsd] = useState("");
  const [created, setCreated] = useState(""); // record key: from then on only the link is tried again
  const { saving, error, setError, run, recordId } = useSubmit();
  const rate = Number(usd) > 0 ? amount / Number(usd) : 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!isExpense && !rate) return setError("Informe o valor em USD.");
    const date = fromDateInput(t.date.slice(0, 10));
    let key = created;
    const done = await run(async () => {
      if (key) {
        // Already there.
      } else if (isExpense) {
        await expenses.create.mutateAsync({
          id: recordId, date, payee, category, amount, currency: "BRL", notes: "", payment_type: "manual", scheduled: false, paid: true,
        });
        key = `expenses:${recordId}`;
      } else {
        await imports.create.mutateAsync({
          id: recordId, platform, amount_usd: Number(usd), convert_day: date, rate, amount_brl: amount, notes: "",
        });
        key = `imports:${recordId}`;
        void qc.invalidateQueries({ queryKey: ["tax"] }); // expected from the invoices
      }
      setCreated(key);
      if (!proLabore) await transactions.update.mutateAsync({ id: t.id, data: { link: key } });
    }, (failure) => failureText(key ? "Registro criado, mas não relacionado." : "Não foi possível salvar.", failure));
    if (done) onClose();
  }

  return (
    <Modal title={proLabore ? "Novo pró-labore" : isExpense ? "Nova despesa" : "Nova nota"} busy={saving} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div className="flex justify-between gap-4 text-sm tabular-nums">
          <div className="min-w-0">
            <p>{party}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</p>
          </div>
          <p className="shrink-0 font-medium">{brl(amount)}</p>
        </div>
        {!proLabore && (
          <fieldset disabled={!!created} className="space-y-4">
            {isExpense ? (
              <>
                <Field label="Recebedor">
                  <Input required maxLength={100} list="record-payees" value={payee} onChange={(e) => setPayee(e.target.value)} />
                  <datalist id="record-payees">
                    {payees.map((p) => <option key={p} value={p} />)}
                  </datalist>
                </Field>
                <Field label="Categoria">
                  <Input
                    required
                    maxLength={100}
                    list="record-categories"
                    placeholder="Selecione ou digite..."
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                  <datalist id="record-categories">
                    {unique(
                      expenseCategories([...recurring.map((s) => s.category), ...past.map((x) => x.category)]),
                    ).map((c) => <option key={c} value={c} />)}
                  </datalist>
                </Field>
              </>
            ) : (
              <>
                <Field label="Plataforma">
                  <Select required value={platform} onChange={(e) => setPlatform(e.target.value)}>
                    <option value="">Selecione...</option>
                    {platforms.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Valor (USD)">
                  <MoneyInput required value={usd} onChange={(n) => setUsd(n === null ? "" : String(n))} />
                </Field>
                {rate > 0 && (
                  <p className="flex justify-between gap-4 text-sm tabular-nums">
                    <span className="text-neutral-500 dark:text-neutral-400">Cotação efetiva</span>
                    {quote(rate)}
                  </p>
                )}
              </>
            )}
          </fieldset>
        )}
        <FormActions saving={saving} error={error} onCancel={onClose} />
      </form>
    </Modal>
  );
}
