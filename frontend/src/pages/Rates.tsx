import { useState } from "react";
import { LoadCard } from "../components/loading";
import { Button, Card, ErrorText, Field, MoneyInput, SaveStatus } from "../components/ui";
import { DEFAULT_CDI, storedRates, type Rates as RateValues } from "../lib/invest";
import { loadOf } from "../lib/load";
import { num } from "../lib/pb";
import { useInvestSettings, type InvestSettings } from "../lib/useInvestSettings";
import { useSubmit } from "../lib/useSubmit";

type Typed = Partial<Record<keyof RateValues, number | null>>;

// Reference rates the fixed-income estimates use, % a year.
export default function Rates() {
  const { list, record, save } = useInvestSettings();
  const { saving, error, run } = useSubmit();
  // Only what was typed; the other fields show, and keep, what is stored.
  const [typed, setTyped] = useState<Typed>({});
  const [saved, setSaved] = useState(false);
  const stored = storedRates(record);
  const busy = saving;
  const load = loadOf(list);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaved(false);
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
    const done = await run(async () => {
      if (Object.keys(data).length) await save(data);
    }, "Não foi possível salvar.");
    if (done) setTyped({});
    setSaved(done);
  }

  const input = (key: keyof RateValues, placeholder: string) => (
    <MoneyInput
      value={typed[key] === undefined ? stored[key] : typed[key]}
      placeholder={placeholder}
      disabled={busy}
      onChange={(value) => {
        setTyped((current) => ({ ...current, [key]: value }));
        setSaved(false);
      }}
    />
  );

  if (load.status !== "ready") return <LoadCard load={load} what="as taxas" />;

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
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>{saving ? "Salvando…" : "Salvar"}</Button>
          <SaveStatus status={saved ? { ok: true, text: "Salvo" } : null} />
        </div>
      </form>
    </Card>
  );
}
