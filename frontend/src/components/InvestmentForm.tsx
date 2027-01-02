import { useState } from "react";
import { localDay } from "../lib/coverage";
import {
  contractedRateOf,
  indexerOf,
  indexersFor,
  maturesTooSoon,
  type Indexer,
  type Investment,
  type InvestKind,
} from "../lib/invest";
import { fromDateInput, toDateInput } from "../lib/pb";
import { RECENT, useCollection } from "../lib/useCollection";
import { useSubmit } from "../lib/useSubmit";
import { useRates } from "./invest";
import { Field, FormActions, Input, Modal, MoneyInput, Select } from "./ui";

const empty = {
  name: "",
  broker: "",
  kind: "cdb",
  indexer: "cdi",
  rate_pct: "100",
  amount: "",
  current_value: "",
  applied_at: "",
  liquidity: "maturity",
  maturity: "",
};

const indexerOptions: Record<Indexer, string> = {
  cdi: "CDI",
  selic: "Selic + taxa",
  ipca: "IPCA + taxa",
  fixed: "Prefixado",
};

const rateFieldLabel: Record<Indexer, string> = {
  cdi: "Taxa (% do CDI)",
  selic: "Taxa adicional (% a.a.)",
  ipca: "Taxa adicional (% a.a.)",
  fixed: "Taxa fixa (% a.a.)",
};

const emptyTesouro = { ...empty, kind: "tesouro", indexer: "selic", rate_pct: "", liquidity: "daily" };

const formOf = (inv: Investment) => ({
  name: inv.name,
  broker: inv.broker ?? "",
  kind: inv.kind,
  indexer: indexerOf(inv),
  rate_pct: String(contractedRateOf(inv)),
  amount: inv.amount ? String(inv.amount) : "",
  current_value: inv.current_value ? String(inv.current_value) : "",
  applied_at: toDateInput(inv.applied_at),
  liquidity: inv.liquidity ?? "maturity",
  maturity: toDateInput(inv.maturity),
});

// The form of Renda Fixa and Tesouro, which Pendências opens too: `editing` or a new one.
// The optional IPCA and Selic references can also be edited here, unless they come from
// Banco Central.
export function InvestmentForm({
  tesouro,
  editing,
  onClose,
}: {
  tesouro: boolean;
  editing?: Investment;
  onClose: () => void;
}) {
  const { list, create, update } = useCollection<Investment>("investments_invest", { sort: "name", staleTime: RECENT });
  const { rates, fetched, saveReference } = useRates(RECENT);
  const saving = useSubmit();
  const [form, setForm] = useState<Record<string, string>>(() =>
    editing ? formOf(editing) : { ...(tesouro ? emptyTesouro : empty), applied_at: localDay(new Date()) },
  );

  // `ipca_rate` and `selic_rate` only enter the form once typed, so one left
  // alone shows what is stored and is not saved back.
  const referenceInput = (indexer: "ipca" | "selic") =>
    form[`${indexer}_rate`] ?? (rates[indexer] === null ? "" : String(rates[indexer]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (maturesTooSoon(form.applied_at, form.maturity))
      return saving.setError("O vencimento é antes da aplicação.");
    const data = {
      name: form.name,
      broker: form.broker,
      kind: form.kind,
      indexer: form.indexer,
      rate_pct: Number(form.rate_pct),
      // Retained only for importing old backups that still contain cdi_pct.
      cdi_pct: form.indexer === "cdi" ? Number(form.rate_pct) : 0,
      amount: form.amount ? Number(form.amount) : 0,
      // Empty is stored as 0, which reads as "not set".
      current_value: form.current_value ? Number(form.current_value) : 0,
      applied_at: form.applied_at ? fromDateInput(form.applied_at) : "",
      liquidity: form.liquidity,
      maturity: form.maturity ? fromDateInput(form.maturity) : "",
      // Said of the maturity it had.
      ...(editing && form.maturity !== toDateInput(editing.maturity) && { credit_elsewhere: false }),
    };
    // The reference first: tried again after a failure, it adds nothing twice.
    const done = await saving.run(async () => {
      if (form.indexer === "ipca" || form.indexer === "selic") {
        const typed = form[`${form.indexer}_rate`];
        if (typed !== undefined) await saveReference(form.indexer, typed === "" ? null : Number(typed));
      }
      if (editing) await update.mutateAsync({ id: editing.id, data });
      else await create.mutateAsync({ id: saving.recordId, ...data });
    }, "Não foi possível salvar o investimento.");
    if (done) onClose();
  }

  // Corretoras já usadas, para sugerir no formulário.
  const brokers = [
    ...new Set((list.data ?? []).map((i) => i.broker?.trim()).filter(Boolean)),
  ].sort() as string[];

  return (
    <Modal
      title={editing ? "Editar investimento" : "Novo investimento"}
      busy={saving.saving}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome">
          <Input
            required
            maxLength={100}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Corretora" optional>
          <Input
            list="invest-brokers"
            maxLength={100}
            placeholder="Ex.: Banco Azul"
            value={form.broker}
            onChange={(e) => setForm({ ...form, broker: e.target.value })}
          />
        </Field>
        <datalist id="invest-brokers">
          {brokers.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        {!tesouro && (
          <Field label="Tipo">
            <Select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
            >
              <option value="cdb">CDB (IR regressivo)</option>
              <option value="lci_lca">LCI/LCA (isento)</option>
            </Select>
          </Field>
        )}
        <Field label="Indexador">
          <Select
            value={form.indexer}
            onChange={(e) => setForm({ ...form, indexer: e.target.value, rate_pct: "" })}
          >
            {indexersFor(form.kind as InvestKind).map((i) => (
              <option key={i} value={i}>{indexerOptions[i]}</option>
            ))}
          </Select>
        </Field>
        <Field label={rateFieldLabel[form.indexer as Indexer] ?? "Taxa"}>
          <Input
            type="number"
            step={form.indexer === "selic" ? "0.0001" : "0.01"}
            min={0}
            required
            value={form.rate_pct}
            onChange={(e) => setForm({ ...form, rate_pct: e.target.value })}
          />
        </Field>
        {form.indexer === "ipca" && (
          <Field label={fetched("ipca") ? "IPCA 12 meses (%)" : "IPCA est. (% a.a.)"} optional={!fetched("ipca")}>
            <Input
              type="number"
              step="0.01"
              min={fetched("ipca") ? undefined : 0}
              readOnly={fetched("ipca")}
              value={referenceInput("ipca")}
              onChange={(e) => setForm({ ...form, ipca_rate: e.target.value })}
            />
          </Field>
        )}
        {form.indexer === "selic" && (
          <Field label={fetched("selic") ? "Selic meta (% a.a.)" : "Selic est. (% a.a.)"} optional={!fetched("selic")}>
            <Input
              type="number"
              step="0.01"
              min={fetched("selic") ? undefined : 0}
              readOnly={fetched("selic")}
              value={referenceInput("selic")}
              onChange={(e) => setForm({ ...form, selic_rate: e.target.value })}
            />
          </Field>
        )}
        <Field label="Valor aplicado (R$)">
          <MoneyInput
            required
            value={form.amount}
            onChange={(n) => setForm({ ...form, amount: n === null ? "" : String(n) })}
          />
        </Field>
        <Field label="Valor atual (R$)" optional>
          <MoneyInput
            value={form.current_value}
            onChange={(n) => setForm({ ...form, current_value: n === null ? "" : String(n) })}
          />
        </Field>
        <Field label="Data da aplicação">
          <Input
            type="date"
            required
            value={form.applied_at}
            onChange={(e) => setForm({ ...form, applied_at: e.target.value })}
          />
        </Field>
        <Field label="Liquidez">
          <Select
            value={form.liquidity}
            onChange={(e) => setForm({ ...form, liquidity: e.target.value })}
          >
            <option value="maturity">No vencimento</option>
            <option value="daily">Diária</option>
            <option value="market">Mercado</option>
          </Select>
        </Field>
        <Field label="Vencimento" optional={form.liquidity !== "maturity"}>
          <Input
            type="date"
            required={form.liquidity === "maturity"}
            value={form.maturity}
            onChange={(e) => setForm({ ...form, maturity: e.target.value })}
          />
        </Field>
        <FormActions saving={saving.saving} error={saving.error} onCancel={onClose} />
      </form>
    </Modal>
  );
}
