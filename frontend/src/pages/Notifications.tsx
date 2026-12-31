import { useEffect, useState } from "react";
import type { ClientResponseError } from "pocketbase";
import { failureText } from "../lib/errors";
import { loadOf } from "../lib/load";
import { MODULE_NAME, type Mode } from "../lib/mode";
import { pb } from "../lib/pb";
import { appOrigin } from "../lib/routes";
import { useInvestSettings } from "../lib/useInvestSettings";
import { useSubmit } from "../lib/useSubmit";
import { LoadCard } from "../components/loading";
import { Button, Card, Field, Input, SaveStatus, Select } from "../components/ui";

type Side = "both" | Mode;

const BAD_ADDRESS = { ok: false, text: "Endereço do app inválido: comece com http:// ou https://" };

// Where the webhook is and what it is told: the notices of both sides.
export default function Notifications() {
  const { list, record, save: saveSettings } = useInvestSettings();
  const { saving, run } = useSubmit();
  const [url, setUrl] = useState("");
  const [weekly, setWeekly] = useState(true);
  const [side, setSide] = useState<Side>("both");
  const [bills, setBills] = useState(true);
  const [address, setAddress] = useState("");
  const [testing, setTesting] = useState(false);
  // Outcome of the last save or test, shown beside the buttons.
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setUrl(record?.notification_webhook_url ?? "");
  }, [record?.id, record?.notification_webhook_url]);
  useEffect(() => {
    setWeekly(record?.pending_notice !== "off");
    setSide(record?.pending_notice_side || "both");
  }, [record?.id, record?.pending_notice, record?.pending_notice_side]);
  useEffect(() => {
    setBills(record?.bills_notice !== "off");
  }, [record?.id, record?.bills_notice]);
  // The address in use is a good guess, only stored once saved.
  useEffect(() => {
    setAddress(record?.app_url || location.origin);
  }, [record?.id, record?.app_url]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const app_url = appOrigin(address);
    if (app_url === null) return setStatus(BAD_ADDRESS);
    setStatus(null);
    const settings = {
      notification_webhook_url: url.trim(),
      pending_notice: weekly ? ("on" as const) : ("off" as const),
      pending_notice_side: side,
      bills_notice: bills ? ("on" as const) : ("off" as const),
      app_url,
    };
    let failure = "";
    const done = await run(
      () => saveSettings(settings),
      (error) => {
        // PocketBase puts what it refused of each field under response.data.
        const refused = !!(error as ClientResponseError).response?.data?.notification_webhook_url;
        return (failure = refused ? "URL do webhook inválida." : failureText("Não foi possível salvar.", error));
      },
    );
    if (done) setAddress(app_url);
    setStatus(done ? { ok: true, text: "Salvo" } : { ok: false, text: failure });
  };

  // Tests both addresses as typed, so they can be checked before saving.
  const test = async () => {
    const app_url = appOrigin(address);
    if (app_url === null) return setStatus(BAD_ADDRESS);
    setTesting(true);
    setStatus(null);
    try {
      await pb.send("/api/invest/notifications/test", { method: "POST", body: { url: url.trim(), app_url }, requestKey: null });
      setStatus({ ok: true, text: "Teste enviado" });
    } catch (e) {
      const { message } = (e as { response?: { message?: string } }).response ?? {};
      setStatus({ ok: false, text: message ? `Teste não enviado: ${message}` : "Servidor sem resposta." });
    } finally {
      setTesting(false);
    }
  };

  const busy = saving;
  const load = loadOf(list);
  const configured = Boolean(record?.notification_webhook_url);

  if (load.status !== "ready") return <LoadCard load={load} what="a configuração" />;

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <form onSubmit={save} onChange={() => setStatus(null)} className="space-y-4">
          <Field label="URL do webhook" optional>
            <Input
              type="url"
              inputMode="url"
              placeholder="https://exemplo.com/webhook"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              disabled={busy}
            />
          </Field>

          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {configured
              ? "Webhook configurado. Apague a URL e salve para desativar."
              : "Nenhum webhook configurado."}
          </p>

          <Field label="Endereço do app" optional>
            <Input
              type="url"
              inputMode="url"
              placeholder="https://exemplo.com"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              disabled={busy}
            />
          </Field>
          {record && !record.app_url && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Salve o endereço para o aviso levar um link.</p>
          )}

          <Check label="Avisar pendências toda semana" checked={weekly} onChange={setWeekly} disabled={busy} />
          <Field label="Pendências de">
            <Select value={side} onChange={(event) => setSide(event.target.value as Side)} disabled={busy || !weekly}>
              <option value="both">{`${MODULE_NAME.pj} e ${MODULE_NAME.pf}`}</option>
              <option value="pj">{MODULE_NAME.pj}</option>
              <option value="pf">{MODULE_NAME.pf}</option>
            </Select>
          </Field>
          <Check label="Avisar contas a vencer" checked={bills} onChange={setBills} disabled={busy} />

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy}>
              {saving ? "Salvando..." : "Salvar"}
            </Button>
            <Button type="button" variant="ghost" onClick={test} disabled={busy || testing || !url.trim()}>
              {testing ? "Testando..." : "Testar"}
            </Button>
            <SaveStatus status={status} />
          </div>
        </form>
      </Card>

      <ul className="space-y-1 text-sm text-neutral-500 dark:text-neutral-400">
        <li>Pendências: segundas às 06:00, só o total de cada página.</li>
        <li>Contas: 3 dias antes do vencimento e no dia, às 06:00, só a quantidade.</li>
        <li>Títulos: 7, 3 e 1 dia antes do vencimento e no dia, às 06:00.</li>
      </ul>
    </div>
  );
}

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled: boolean }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700 dark:text-neutral-300">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled}
        className="cursor-pointer"
      />
      {label}
    </label>
  );
}
