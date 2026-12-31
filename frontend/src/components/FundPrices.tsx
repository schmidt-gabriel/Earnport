import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { localDay } from "../lib/coverage";
import { failureText } from "../lib/errors";
import type { FiiHolding } from "../lib/fiis";
import { toMoneyValue } from "../lib/money";
import { brl, fmtDate, fromDateInput, pb } from "../lib/pb";
import { reload } from "../lib/useCollection";
import { useSubmit } from "../lib/useSubmit";
import { Field, FormActions, Input, Modal, MoneyInput } from "./ui";

// New prices of every fund, all of one day. What is left empty stays as it is.
export function FundPrices({ fiis, onClose }: { fiis: FiiHolding[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { saving, error, run } = useSubmit();
  const today = localDay(new Date());
  const [day, setDay] = useState(today);
  const [prices, setPrices] = useState<Record<string, number | null>>({}); // by fund
  const filled = fiis.filter((fii) => toMoneyValue(prices[fii.id]) !== null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // Each on its own, so that one refused does not hold the others. Saving again after a
    // failure repeats them all, with the same values.
    let failed: string[] = [];
    const done = await run(
      async () => {
        const results = await Promise.allSettled(
          filled.map((fii) =>
            pb.collection("fiis_invest").update(
              fii.id,
              { current_price: prices[fii.id], quoted_at: fromDateInput(day) },
              { requestKey: null },
            ),
          ),
        );
        await reload(qc, "fiis_invest");
        failed = filled.filter((_, i) => results[i].status === "rejected").map((fii) => fii.ticker);
        const refused = results.find((r) => r.status === "rejected");
        if (refused) throw refused.reason;
      },
      (reason) => {
        const others = failed.length < filled.length ? " O resto foi salvo." : "";
        return failureText(`Não foi possível salvar ${failed.join(", ")}.${others}`, reason);
      },
    );
    if (done) onClose();
  }

  return (
    <Modal title="Atualizar cotações" busy={saving} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Data da cotação">
          <Input required type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <div>
          <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">Cotação nova (R$)</p>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">Em branco, fica como está.</p>
          <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
            {fiis.map((fii) => (
              <li key={fii.id}>
                <label className="flex items-center justify-between gap-4 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium wrap-anywhere">{fii.ticker}</span>
                    <span className="block text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                      {fii.current_price > 0
                        ? `${brl(fii.current_price)} · ${fmtDate(fii.quoted_at) || "sem data"}`
                        : "Sem cotação"}
                    </span>
                  </span>
                  <span className="w-32 shrink-0">
                    {/* Only a required one refuses a zero, and an empty one is fine here. */}
                    <MoneyInput
                      required={prices[fii.id] === 0}
                      value={prices[fii.id]}
                      onChange={(price) => setPrices((typed) => ({ ...typed, [fii.id]: price }))}
                    />
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
        <FormActions saving={saving} error={error} disabled={!filled.length} onCancel={onClose} />
      </form>
    </Modal>
  );
}
