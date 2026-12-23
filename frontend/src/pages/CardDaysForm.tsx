import { useEffect, useState } from "react";
import { Button, Card, Field, Input, SaveStatus } from "../components/ui";
import { useInvestSettings } from "../lib/useInvestSettings";

const textOf = (day?: number) => (day ? String(day) : "");

// Closing and due day of the card, which tell when an invoice should be
// imported. Empty is stored as 0, "not set".
export default function CardDaysForm() {
  const { list, record, save, saving } = useInvestSettings();
  const [closing, setClosing] = useState("");
  const [due, setDue] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setClosing(textOf(record?.card_closing_day));
    setDue(textOf(record?.card_due_day));
  }, [record?.id, record?.card_closing_day, record?.card_due_day]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    try {
      await save({ card_closing_day: Number(closing), card_due_day: Number(due) });
      setStatus({ ok: true, text: "Salvo" });
    } catch {
      setStatus({ ok: false, text: "Não foi possível salvar" });
    }
  }

  const busy = !list.data || saving;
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
    <Card className="max-w-xl p-5">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fechamento da fatura (dia)">{input(closing, setClosing)}</Field>
          <Field label="Vencimento da fatura (dia)">{input(due, setDue)}</Field>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>{saving ? "Salvando…" : "Salvar"}</Button>
          <SaveStatus status={status} />
        </div>
      </form>
    </Card>
  );
}
