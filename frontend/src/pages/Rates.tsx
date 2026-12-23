import { useState } from "react";
import { Button, Card, Field, MoneyInput, SaveStatus } from "../components/ui";
import { DEFAULT_CDI, storedRates, type Rates as RateValues } from "../lib/invest";
import { num } from "../lib/pb";
import { useInvestSettings, type InvestSettings } from "../lib/useInvestSettings";

type Typed = Partial<Record<keyof RateValues, number | null>>;

// Reference rates the fixed-income estimates use, % a year.
export default function Rates() {
  const { list, record, save, saving } = useInvestSettings();
  // Only what was typed; the other fields show, and keep, what is stored.
  const [typed, setTyped] = useState<Typed>({});
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const stored = storedRates(record);
  const busy = !list.data || saving;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    const data: Partial<InvestSettings> = {};
    if (typed.cdi !== undefined) data.cdi_rate = typed.cdi ?? 0;
    if (typed.ipca !== undefined) {
      data.ipca_rate = typed.ipca ?? 0;
      data.ipca_rate_set = typed.ipca !== null;
    }
    if (typed.selic !== undefined) {
      data.selic_rate = typed.selic ?? 0;
      data.selic_rate_set = typed.selic !== null;
    }
    try {
      if (Object.keys(data).length) await save(data);
      setTyped({});
      setStatus({ ok: true, text: "Salvo" });
    } catch {
      setStatus({ ok: false, text: "Não foi possível salvar" });
    }
  }

  const input = (key: keyof RateValues, placeholder: string) => (
    <MoneyInput
      value={typed[key] === undefined ? stored[key] : typed[key]}
      placeholder={placeholder}
      disabled={busy}
      onChange={(value) => {
        setTyped((current) => ({ ...current, [key]: value }));
        setStatus(null);
      }}
    />
  );

  return (
    <Card className="max-w-xl p-5">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="CDI (% a.a.)">{input("cdi", num(DEFAULT_CDI, 2))}</Field>
          <Field label="IPCA est. (% a.a.)">{input("ipca", "-")}</Field>
          <Field label="Selic est. (% a.a.)">{input("selic", "-")}</Field>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          CDI vazio ou zero usa {num(DEFAULT_CDI, 2)}%. IPCA e Selic são opcionais.
        </p>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>{saving ? "Salvando…" : "Salvar"}</Button>
          <SaveStatus status={list.isError ? { ok: false, text: "Não foi possível carregar" } : status} />
        </div>
      </form>
    </Card>
  );
}
