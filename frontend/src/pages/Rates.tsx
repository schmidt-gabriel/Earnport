import { useState } from "react";
import { LoadCard } from "../components/loading";
import { Button, Card, ErrorText, Field, Input, MoneyInput, SaveStatus } from "../components/ui";
import { localDay } from "../lib/coverage";
import {
  DEFAULT_CDI,
  RATES_FAILED,
  automaticRates,
  isFetched,
  monthsAgo,
  oldSince,
  ratesToSave,
  storedRates,
  type RateKey,
  type TypedRates,
} from "../lib/invest";
import { loadOf } from "../lib/load";
import { fmtDate, num, pb } from "../lib/pb";
import { monthYear } from "../lib/period";
import { WARN } from "../lib/tone";
import { useInvestSettings } from "../lib/useInvestSettings";
import { useSubmit } from "../lib/useSubmit";

const LABEL: Record<RateKey, { typed: string; fetched: string }> = {
  cdi: { typed: "CDI (% a.a.)", fetched: "CDI (% a.a.)" },
  ipca: { typed: "IPCA est. (% a.a.)", fetched: "IPCA 12 meses (%)" },
  selic: { typed: "Selic est. (% a.a.)", fetched: "Selic meta (% a.a.)" },
};

// Reference rates the fixed-income estimates use, % a year: those of Banco Central or
// the typed ones, which stay stored meanwhile.
export default function Rates() {
  const { list, record, save } = useInvestSettings();
  const { saving, error, run } = useSubmit();
  // Only what was changed; the rest shows, and keeps, what is stored.
  const [typed, setTyped] = useState<TypedRates>({});
  const [switched, setSwitched] = useState<boolean>();
  const [saved, setSaved] = useState(false);
  const [unanswered, setUnanswered] = useState(false);
  const today = localDay(new Date());
  const stored = storedRates(record);
  const automatic = switched ?? automaticRates(record);
  // The settings as the switch on the screen leaves them.
  const shown = { ...record, rates_mode: automatic ? ("auto" as const) : ("manual" as const) };
  const load = loadOf(list);

  function changed() {
    setSaved(false);
    setUnanswered(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    changed();
    const done = await run(async () => {
      const data = ratesToSave(record, automatic, typed, today);
      if (Object.keys(data).length) await save(data);
    }, "Não foi possível salvar.");
    if (!done) return;
    setTyped({});
    setSwitched(undefined);
    setSaved(true);
    if (!automatic) return;
    // Saved whatever comes of this, which asks nothing when it was already done today.
    await run(async () => {
      const { failed } = await pb.send<{ failed: string[] }>("/api/invest/rates/update", { method: "POST" });
      setUnanswered(failed.length > 0);
      await list.refetch();
    }, "Não foi possível atualizar as taxas.");
  }

  function note(key: RateKey) {
    if (!automatic && typed[key] !== undefined) return null;
    const since = oldSince(key, shown, today);
    if (isFetched(key, shown)) {
      const day = record![`bcb_${key}_date`] ?? "";
      return since
        ? <span className={WARN}>Atualizada em {fmtDate(since)}</span>
        : `De ${key === "ipca" ? monthYear(day).toLowerCase() : fmtDate(day)}`;
    }
    if (stored[key] === null) return "Não informada";
    if (automatic) return since ? <span className={WARN}>Informada, sem resposta desde {fmtDate(since)}</span> : "Informada";
    const day = record?.[`${key}_typed_at`];
    if (since) return <span className={WARN}>De {fmtDate(since)}, {monthsAgo(since, today)}</span>;
    return day ? `De ${fmtDate(day)}` : "Sem data";
  }

  const field = (key: RateKey) => {
    const fetched = isFetched(key, shown);
    const value = fetched ? (record![`bcb_${key}`] ?? 0) : stored[key];
    return (
      <div>
        <Field label={LABEL[key][fetched ? "fetched" : "typed"]} optional={!automatic}>
          {automatic ? (
            <Input readOnly value={value === null ? "" : num(value, 2)} />
          ) : (
            <MoneyInput
              value={typed[key] === undefined ? stored[key] : typed[key]}
              disabled={saving}
              onChange={(next) => {
                setTyped((current) => ({ ...current, [key]: next }));
                changed();
              }}
            />
          )}
        </Field>
        <p className="mt-1.5 min-h-4 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">{note(key)}</p>
      </div>
    );
  };

  if (load.status !== "ready") return <LoadCard load={load} what="as taxas" />;

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700 dark:text-neutral-300">
          <input
            type="checkbox"
            checked={automatic}
            onChange={(event) => {
              setSwitched(event.target.checked);
              changed();
            }}
            disabled={saving}
            className="cursor-pointer"
          />
          Atualizar pelo Banco Central
        </label>
        <div className="grid items-end gap-4 sm:grid-cols-3">
          {field("cdi")}
          {field("ipca")}
          {field("selic")}
        </div>
        {!isFetched("cdi", shown) && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            CDI vazio ou zero usa {num(DEFAULT_CDI, 2)}%.
          </p>
        )}
        <ErrorText>{error || (unanswered && RATES_FAILED)}</ErrorText>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</Button>
          <SaveStatus status={saved ? { ok: true, text: "Salvo" } : null} />
        </div>
      </form>
    </Card>
  );
}
