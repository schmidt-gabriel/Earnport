import { useEffect, useState } from "react";
import { LoadCard } from "../components/loading";
import { Button, Card, ErrorText, Field, Input, SaveStatus } from "../components/ui";
import { loadOf } from "../lib/load";
import { useInvestSettings } from "../lib/useInvestSettings";
import { useSubmit } from "../lib/useSubmit";

const textOf = (day?: number) => (day ? String(day) : "");

// Closing and due day of the card, which tell when an invoice should be
// imported. Empty is stored as 0, "not set".
export default function CardDaysForm() {
  const { list, record, save } = useInvestSettings();
  const { saving, error, run } = useSubmit();
  const [closing, setClosing] = useState("");
  const [due, setDue] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setClosing(textOf(record?.card_closing_day));
    setDue(textOf(record?.card_due_day));
  }, [record?.id, record?.card_closing_day, record?.card_due_day]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaved(false);
    const days = { card_closing_day: Number(closing), card_due_day: Number(due) };
    setSaved(await run(() => save(days), "Não foi possível salvar."));
  }

  const busy = saving;
  const load = loadOf(list);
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
        setSaved(false);
      }}
    />
  );

  if (load.status !== "ready") return <LoadCard load={load} what="os dias do cartão" />;

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <Field label="Fechamento da fatura (dia)" optional>{input(closing, setClosing)}</Field>
          <Field label="Vencimento da fatura (dia)" optional>{input(due, setDue)}</Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>{saving ? "Salvando..." : "Salvar"}</Button>
          <SaveStatus status={saved ? { ok: true, text: "Salvo" } : null} />
        </div>
      </form>
    </Card>
  );
}
