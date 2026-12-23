import { useEffect, useState } from "react";
import { Button, Card, Field, Input } from "../components/ui";
import type { CardDays } from "../lib/coverage";
import { DEFAULT_CDI } from "../lib/invest";
import { useCollection } from "../lib/useCollection";

const textOf = (day?: number) => (day ? String(day) : "");

// Closing and due day of the card, which tell when an invoice should be
// imported. Empty is stored as 0, "not set".
export default function CardDaysForm() {
  const settings = useCollection<{ id: string } & CardDays>("settings_invest", { sort: "-updated" });
  const record = settings.list.data?.[0];
  const [closing, setClosing] = useState("");
  const [due, setDue] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setClosing(textOf(record?.card_closing_day));
    setDue(textOf(record?.card_due_day));
  }, [record?.id, record?.card_closing_day, record?.card_due_day]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    const data = { card_closing_day: Number(closing), card_due_day: Number(due) };
    try {
      if (record) await settings.update.mutateAsync({ id: record.id, data });
      // The first record of the singleton also carries the CDI the other pages read.
      else await settings.create.mutateAsync({ ...data, cdi_rate: DEFAULT_CDI });
      setStatus({ ok: true, text: "Salvo" });
    } catch {
      setStatus({ ok: false, text: "Não foi possível salvar" });
    }
  }

  const saving = settings.update.isPending || settings.create.isPending;
  const busy = !settings.list.data || saving;
  const input = (value: string, onChange: (value: string) => void) => (
    <Input
      type="number"
      min={1}
      max={31}
      step={1}
      value={value}
      disabled={busy}
      onChange={(event) => {
        onChange(event.target.value);
        setStatus(null);
      }}
    />
  );

  return (
    <Card className="p-5">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fechamento da fatura (dia)">{input(closing, setClosing)}</Field>
          <Field label="Vencimento da fatura (dia)">{input(due, setDue)}</Field>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>{saving ? "Salvando…" : "Salvar"}</Button>
          {status && (
            <span
              className={`text-sm ${status.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
            >
              {status.text}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}
