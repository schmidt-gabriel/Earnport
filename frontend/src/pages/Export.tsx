import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  COPY_KIND,
  backupGain,
  backupLoss,
  copyIsOld,
  megabytes,
  type BackupPreview,
  type CopyStatus,
} from "../lib/backup";
import { localDay } from "../lib/coverage";
import { decodeBackup, failureReason, unsureReason } from "../lib/importFile";
import { isUnreachable } from "../lib/errors";
import { loadOf } from "../lib/load";
import { fetchFile, fmtDate, num, pb } from "../lib/pb";
import { useSubmit } from "../lib/useSubmit";
import { counted } from "../lib/numberFormat";
import { TONE, WARN } from "../lib/tone";
import { LoadNotice } from "../components/loading";
import { Button, Card, CardTitle, ErrorText, Modal } from "../components/ui";

async function download(path: string, filename: string) {
  const url = URL.createObjectURL(await fetchFile(path));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

// The local day and time of a moment: "30/12/2026 05:00".
function moment(at: string) {
  const date = new Date(at.replace(" ", "T"));
  const time = [date.getHours(), date.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
  return `${fmtDate(localDay(date))} ${time}`;
}

// What the file holds beside what is stored, and a warning when overwriting would lose
// much or adding would repeat much.
function Preview({ preview }: { preview: BackupPreview }) {
  const rows = preview.collections.filter((r) => r.file || r.stored);
  const loss = backupLoss(rows);
  const gain = backupGain(rows);
  return (
    <div className="space-y-3 text-sm">
      {loss.muchLess && (
        <p role="alert" className={`rounded-lg bg-red-50 px-3 py-2 font-medium dark:bg-red-950/40 ${TONE.bad}`}>
          O arquivo tem bem menos do que o app. Sobrescrever apaga o que falta nele.
        </p>
      )}
      {gain.doubled.length > 0 && (
        <p role="alert" className={`rounded-lg bg-amber-50 px-3 py-2 font-medium dark:bg-amber-950/40 ${WARN}`}>
          Adicionar quase dobra: {gain.doubled.join(", ")}. Podem ser os mesmos registros.
        </p>
      )}
      {/* The numbers in columns of one width, whatever the names take. */}
      <table className="w-full table-fixed tabular-nums">
        <colgroup>
          <col />
          {(preview.append_error ? [0, 1] : [0, 1, 2]).map((i) => (
            <col key={i} className="w-17 sm:w-20" />
          ))}
        </colgroup>
        <thead className="text-xs text-neutral-500 dark:text-neutral-400">
          <tr>
            <th className="py-1 text-left font-normal">Registros</th>
            <th className="py-1 pl-2 text-right font-normal">Arquivo</th>
            <th className="py-1 pl-2 text-right font-normal">App</th>
            {!preview.append_error && <th className="py-1 pl-2 text-right font-normal">Adicionar</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {rows.map((r) => (
            <tr key={r.name}>
              <td className="py-1">{r.label}</td>
              <td className={`py-1 pl-2 text-right ${r.file < r.stored ? WARN : ""}`}>{num(r.file)}</td>
              <td className="py-1 pl-2 text-right">{num(r.stored)}</td>
              {!preview.append_error && (
                <td className={`py-1 pl-2 text-right ${gain.doubled.includes(r.label) ? WARN : ""}`}>
                  {r.adds ? `+${num(r.adds)}` : "0"}
                </td>
              )}
            </tr>
          ))}
          <tr className="font-medium">
            <td className="py-1">Total</td>
            <td className="py-1 pl-2 text-right">{num(loss.file)}</td>
            <td className="py-1 pl-2 text-right">{num(loss.stored)}</td>
            {!preview.append_error && (
              <td className="py-1 pl-2 text-right">{gain.adds ? `+${num(gain.adds)}` : "0"}</td>
            )}
          </tr>
          {(preview.file_date || preview.stored_date) && (
            <tr>
              <td className="py-1">Última alteração</td>
              <td className="whitespace-nowrap py-1 text-right text-xs">{preview.file_date ? moment(preview.file_date).slice(0, 10) : "?"}</td>
              <td className="whitespace-nowrap py-1 text-right text-xs">{preview.stored_date ? moment(preview.stored_date).slice(0, 10) : "?"}</td>
              {!preview.append_error && <td />}
            </tr>
          )}
        </tbody>
      </table>
      {preview.append_error && <p className={WARN}>Não dá para adicionar: {preview.append_error}</p>}
      {preview.ignored.length > 0 && (
        <p className={WARN}>O app não tem mais e ignora: {preview.ignored.join(", ")}.</p>
      )}
    </div>
  );
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [reading, setReading] = useState(false);
  const [picker, setPicker] = useState(0); // a new field takes the same file again
  const { saving, error, setError, run } = useSubmit();
  const busy = reading || saving;
  const [done, setDone] = useState<string[] | null>(null);

  const send = <T,>(mode: string, body: string) =>
    pb.send<T>(`/api/import/backup?mode=${mode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      requestKey: null,
    });

  async function readFile(file?: File) {
    setPreview(null);
    setError("");
    if (!file) return;
    setReading(true);
    let content: string;
    try {
      content = decodeBackup(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
      setReading(false);
      return;
    }
    try {
      setPreview(await send<BackupPreview>("preview", content));
      setText(content);
    } catch (e) {
      setError(failureReason(e, "Não foi possível ler o backup."));
    } finally {
      setReading(false);
    }
  }

  async function runImport(mode: "overwrite" | "append") {
    if (!preview) return;
    const { file, stored } = backupLoss(preview.collections);
    const { adds, doubled } = backupGain(preview.collections);
    const question =
      mode === "overwrite"
        ? `Isso apaga os ${num(stored)} registros do app e deixa só os ${num(file)} do arquivo.`
        : `Isso inclui ${num(adds)} registros nos ${num(stored)} do app.` +
          (doubled.length ? ` Quase dobra: ${doubled.join(", ")}.` : "");
    if (!window.confirm(`${question} Continuar?`)) return;
    await run(async () => {
      const result = await send<{ imported: Record<string, number>; kept: Record<string, number>; copy: string }>(mode, text);
      const kept = total(result.kept);
      setDone([
        `${counted(total(result.imported), "registro importado", "registros importados")}.`,
        ...(kept ? [`${counted(kept, "já estava no app e não mudou", "já estavam no app e não mudaram")}.`] : []),
        ...(result.copy ? [`O que havia antes está na cópia ${result.copy}.`] : []),
      ]);
      // Every collection was just replaced under the app's feet; drop the
      // cached lists so the pages behind the modal show the imported data.
      qc.invalidateQueries();
    }, (e) => {
      if (isUnreachable(e)) {
        // Maybe imported all the same: the comparison may be old, so the file is picked again.
        setPreview(null);
        setPicker((n) => n + 1);
        qc.invalidateQueries();
      }
      return unsureReason(e, "Não foi possível importar.", "A importação");
    });
  }

  if (done) {
    return (
      // Another dialog: this one has nothing typed to lose.
      <Modal key="done" title="Importar backup" onClose={onClose}>
        <div role="status" className="space-y-2 text-sm">
          {done.map((line, i) => (
            <p key={line} className={i ? "break-words" : "font-medium text-emerald-600 dark:text-emerald-400"}>
              {line}
            </p>
          ))}
          <div className="flex justify-end pt-2">
            <Button onClick={onClose}>Fechar</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Importar backup" busy={saving} onClose={onClose}>
      <div className="space-y-4">
        <input
          key={picker}
          type="file"
          aria-label="Arquivo de backup (JSON)"
          accept="application/json,.json"
          disabled={busy}
          onChange={(e) => readFile(e.target.files?.[0])}
          className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-lg file:border-0 file:bg-neutral-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-neutral-800 dark:text-neutral-400 dark:file:bg-neutral-100 dark:file:text-neutral-900"
        />
        {!preview && !error && (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {busy ? "Lendo..." : "O JSON baixado aqui. Nada muda antes de você confirmar."}
          </p>
        )}
        {preview && (
          <>
            <Preview preview={preview} />
            <ul className="space-y-1 text-xs text-neutral-500 dark:text-neutral-400">
              <li>Antes de qualquer um dos dois, o app guarda uma cópia do que há hoje.</li>
              <li>
                <strong>Adicionar:</strong> inclui o que falta. O que já está no app não muda.
              </li>
              <li>
                <strong>Sobrescrever:</strong> apaga tudo e deixa só o arquivo.
              </li>
            </ul>
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => runImport("append")} disabled={!preview || busy || !!preview.append_error || !backupGain(preview.collections).adds}>
            Adicionar
          </Button>
          <Button variant="danger" onClick={() => runImport("overwrite")} disabled={!preview || busy}>
            {saving ? "Importando..." : "Sobrescrever tudo"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// The copies the app makes by itself, and whether the latest one went well.
function Copies() {
  const qc = useQueryClient();
  const queryKey = ["copies"];
  const status = useQuery({
    queryKey,
    queryFn: () => pb.send<CopyStatus>("/api/maintenance/copy", { requestKey: null }),
  });
  const copying = useSubmit();
  const copy = () =>
    copying.run(
      async () =>
        qc.setQueryData(queryKey, await pb.send<CopyStatus>("/api/maintenance/copy", { method: "POST", requestKey: null })),
      (e) => {
        if (isUnreachable(e)) qc.invalidateQueries({ queryKey });
        return unsureReason(e, "Não foi possível copiar.", "A cópia");
      },
    );
  const { last, failures = [], count = 0, size = 0 } = status.data ?? {};
  return (
    <Card className="space-y-3 p-5">
      <CardTitle>Cópia automática</CardTitle>
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        Do banco inteiro, todo dia às 05:00 e antes de atualizar ou importar um backup. Por padrão fica no mesmo disco do app: baixe
        também o JSON e guarde em outro lugar. Restaurar uma cópia volta também a senha daquele dia.
      </p>
      {status.data && (
        <div className="space-y-1 text-sm tabular-nums">
          {failures.map((f) => (
            <p key={f.kind} role="alert" className={`font-medium ${TONE.bad}`}>
              A cópia de {moment(f.at)} ({COPY_KIND[f.kind]}) falhou: {f.reason}.
            </p>
          ))}
          {last ? (
            <p className={copyIsOld(last, new Date()) ? WARN : ""}>
              Última: {moment(last.at)} · {COPY_KIND[last.kind]} · {num(megabytes(last.size), 1)} MB
            </p>
          ) : (
            <p className={WARN}>Nenhuma cópia ainda.</p>
          )}
          {count > 0 && (
            <p className="text-neutral-500 dark:text-neutral-400">
              {counted(count, "guardada", "guardadas")} · {num(megabytes(size), 1)} MB
            </p>
          )}
        </div>
      )}
      <LoadNotice load={loadOf(status)} what="as cópias" />
      <ErrorText>{copying.error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button onClick={copy} disabled={copying.saving}>
          {copying.saving ? "Copiando..." : "Copiar agora"}
        </Button>
        <a
          href="/_/#/settings/backups"
          target="_blank"
          rel="noreferrer"
          className="rounded-lg px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 max-lg:py-2.5 dark:text-neutral-300 dark:hover:bg-neutral-800"
        >
          Baixar ou restaurar ↗
        </a>
      </div>
    </Card>
  );
}

export default function Export() {
  const { saving, error, run } = useSubmit();
  const [importOpen, setImportOpen] = useState(false);
  // What was last downloaded, to tell how it goes beside its button.
  const [key, setKey] = useState("");
  const collections = useQuery({
    queryKey: ["export-collections"],
    queryFn: () => pb.send<{ name: string; label: string }[]>("/api/export/collections", { requestKey: null }),
  });

  function save(key: string, path: string, filename: string) {
    setKey(key);
    run(() => download(path, filename), (e) => failureReason(e, "Não foi possível baixar."));
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-5">
        <CardTitle>Backup completo</CardTitle>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Todos os registros em um arquivo JSON, para guardar em outro lugar ou levar para outro
          banco de dados.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => save("backup", "/api/export/backup", "earnport-backup.json")}
            disabled={saving}
          >
            {saving && key === "backup" ? "Baixando..." : "Baixar backup (JSON)"}
          </Button>
          <Button variant="ghost" onClick={() => setImportOpen(true)}>
            Importar backup
          </Button>
        </div>
        <ErrorText>{key === "backup" && error}</ErrorText>
      </Card>

      <Copies />

      <Card className="space-y-4 p-5">
        <div>
          <CardTitle>CSV por tabela</CardTitle>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Abre no Excel ou no Numbers.
          </p>
        </div>
        <LoadNotice load={loadOf(collections)} what="as tabelas" />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {collections.data?.map((c) => (
            <div
              key={c.name}
              className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-4 py-2 dark:border-neutral-700"
            >
              <span className="min-w-0 text-sm">
                {c.label}
                {key === c.name && error && <span role="alert" className={`block text-xs ${TONE.bad}`}>{error}</span>}
              </span>
              <Button
                variant="ghost"
                onClick={() => save(c.name, `/api/export/csv/${c.name}`, `${c.name}.csv`)}
                disabled={saving}
              >
                {saving && key === c.name ? "..." : "CSV"}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle>Banco de dados</CardTitle>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              PocketBase Admin: tabelas, registros e configurações do servidor. Mesmo email e
              senha desta conta.
            </p>
          </div>
          <a
            href="/_/"
            target="_blank"
            rel="noreferrer"
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm max-lg:py-2.5 font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            Abrir PocketBase Admin ↗
          </a>
        </div>
      </Card>

      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}
