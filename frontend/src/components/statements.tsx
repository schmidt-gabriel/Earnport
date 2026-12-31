import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BROKER_COLUMNS,
  TRANSFER_STATUS,
  parseBrokerCsv,
  parseBrokerRows,
  parseStatementCsv,
  statementGaps,
  type StatementRow,
  type TransferMatch,
} from "../lib/account";
import { parseCompanyCsv } from "../lib/companyAccount";
import { isUnreachable } from "../lib/errors";
import { decodeText, failureReason, unsureReason } from "../lib/importFile";
import { reload } from "../lib/useCollection";
import { brl, fmtDate, num, pb } from "../lib/pb";
import { anchor } from "../lib/pending";
import { useSubmit } from "../lib/useSubmit";
import { refuseExample } from "../lib/examples";
import { isZip, readXlsx } from "../lib/xlsx";
import { ImportExample } from "./importing";
import { newestFirst } from "../lib/period";
import { WARN } from "../lib/tone";
import { counted } from "../lib/numberFormat";
import { Button, Card, CardTitle, Field, FormActions, Input, Modal } from "./ui";

// Pieces shared by the pages that import a statement.

export const same = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);
// "2026-12-22 ..." -> "22/12"
export const dayMonth = (date: string) => fmtDate(date).slice(0, 5);

export function Figure({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">{label}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

export type Account = "bank" | "broker" | "company";

const ACCOUNTS = {
  bank: {
    collection: "account_transactions_invest",
    file: "Arquivo CSV",
    accept: ".csv,text/csv",
    example: "exemplo-conta.csv" as const,
    hint: "Saídas com sinal de menos.",
  },
  company: {
    collection: "account_transactions",
    file: "Arquivo CSV",
    accept: ".csv,text/csv",
    example: "exemplo-conta-cnpj.csv" as const,
    hint: "Saldo do dia: entradas menos saídas do dia.",
  },
  broker: {
    collection: "broker_transactions_invest",
    file: "Arquivo Excel ou CSV",
    accept: ".xlsx,.csv,text/csv",
    example: "exemplo-conta-investimento.csv" as const,
    hint: `Excel ou CSV, com as colunas ${new Intl.ListFormat("pt-BR").format(BROKER_COLUMNS)}.`,
  },
};

// The broker exports a spreadsheet, and a CSV of the same columns does as well: which one
// it is comes from the content. Each page takes only its own statement.
async function readStatement(account: Account, file: File): Promise<StatementRow[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (account === "company") return parseCompanyCsv(decodeText(bytes));
  if (account === "bank") {
    if (isZip(bytes)) throw new Error("Importe a planilha em Conta investimento.");
    return parseStatementCsv(decodeText(bytes));
  }
  if (!isZip(bytes)) return parseBrokerCsv(decodeText(bytes));
  let sheet;
  try {
    sheet = await readXlsx(bytes);
  } catch {
    throw new Error("Não foi possível ler a planilha.");
  }
  return parseBrokerRows(sheet);
}

// What the backend says the import does (statementChange in api/account.go).
interface StatementChange {
  added: number;
  updated: number;
  corrected: ChangedRow[];
  kept: ChangedRow[];
  removed: ChangedRow[];
}
type ChangedRow = { date: string; description: string; to?: string; amount: number; marked: boolean };

const send = (account: Account, transactions: StatementRow[], preview: boolean) =>
  pb.send<StatementChange>(`/api/account/import${preview ? "/preview" : ""}`, {
    method: "POST",
    body: { account, transactions },
    requestKey: null,
  });

// Stored rows that need a look, behind the line that counts them.
function ChangedRows({ label, note, rows }: { label: string; note: [one: string, many: string]; rows: ChangedRow[] }) {
  if (!rows.length) return null;
  const marked = rows.filter((r) => r.marked).length;
  return (
    <details className={WARN}>
      <summary className="cursor-pointer max-lg:py-2">
        {label} {counted(rows.length, ...note)}
        {marked > 0 && `, ${num(marked)} com marcação sua`}
      </summary>
      <ul className="mt-1 max-h-40 overflow-y-auto overscroll-contain text-xs text-neutral-500 dark:text-neutral-400">
        {rows.map((r, i) => (
          <li key={i} className="flex justify-between gap-3 py-1">
            <span className="shrink-0">{fmtDate(r.date)}</span>
            <span className="min-w-0 flex-1 break-words">{r.to ? `${r.description} → ${r.to}` : r.description}</span>
            <span className="shrink-0">{brl(r.amount)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ChangeLines({ change }: { change: StatementChange }) {
  return (
    <>
      <p>
        {counted(change.added, "novo", "novos")} · {counted(change.updated, "já importado", "já importados")}
      </p>
      <ChangedRows label="Descrição corrigida em" note={["lançamento já no app", "lançamentos já no app"]} rows={change.corrected} />
      <ChangedRows label="Mantém" note={["fora do arquivo, no primeiro ou último dia", "fora do arquivo, no primeiro ou último dia"]} rows={change.kept} />
      <ChangedRows label="Remove" note={["que não está mais no extrato", "que não estão mais no extrato"]} rows={change.removed} />
    </>
  );
}

export function ImportModal({
  account,
  onClose,
  onImported,
}: {
  account: Account;
  onClose: () => void;
  onImported: (month: string) => void;
}) {
  const qc = useQueryClient();
  const [parsed, setParsed] = useState<StatementRow[] | null>(null);
  const [change, setChange] = useState<StatementChange | null>(null);
  const picked = useRef<File>(undefined);
  // What the import did, when it was not what the dialog had told.
  const [other, setOther] = useState<StatementChange | null>(null);
  const { saving, error, setError, run } = useSubmit();
  const first = parsed?.[0];
  const last = parsed?.at(-1);

  async function readFile(file?: File) {
    picked.current = file;
    setParsed(null);
    setChange(null);
    setError("");
    if (!file) return;
    let rows: StatementRow[];
    try {
      rows = await readStatement(account, file);
      refuseExample(ACCOUNTS[account].example, rows);
    } catch (e) {
      if (picked.current === file) setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
      return;
    }
    // Another file may have been picked in the meantime.
    if (picked.current !== file) return;
    setParsed(rows);
    try {
      const told = await send(account, rows, true);
      if (picked.current === file) setChange(told);
    } catch (e) {
      if (picked.current === file) setError(failureReason(e, "Não foi possível conferir o extrato."));
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed || !last) return;
    await run(async () => {
      const did = await send(account, parsed, false);
      await reload(qc, ACCOUNTS[account].collection);
      if (JSON.stringify(did) !== JSON.stringify(change)) setOther(did);
      else onImported(last.date.slice(0, 7));
    }, (e) => {
      if (isUnreachable(e)) reload(qc, ACCOUNTS[account].collection);
      return unsureReason(e, "Não foi possível importar o extrato.", "A importação");
    });
  }

  if (other && last) {
    const close = () => onImported(last.date.slice(0, 7));
    return (
      // Another dialog: this one has nothing typed to lose.
      <Modal key="done" title="Importar extrato" onClose={close}>
        <div className="space-y-4">
          <p role="alert" className={`text-sm font-medium ${WARN}`}>
            Importado, mas o que havia no app mudou depois da conferência. O que foi feito:
          </p>
          <div className="space-y-1 text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
            <ChangeLines change={other} />
          </div>
          <div className="flex justify-end pt-2">
            <Button onClick={close}>Fechar</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Importar extrato" busy={saving} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label={ACCOUNTS[account].file}>
          <Input type="file" accept={ACCOUNTS[account].accept} disabled={saving} onChange={(e) => readFile(e.target.files?.[0])} />
        </Field>
        {!parsed && <ImportExample example={ACCOUNTS[account].example} refused={!!error}>{ACCOUNTS[account].hint}</ImportExample>}
        {parsed && first && last && (
          <div className="space-y-1 text-sm tabular-nums text-neutral-500 dark:text-neutral-400">
            <p>
              {counted(parsed.length, "lançamento", "lançamentos")} · {fmtDate(first.date)} a {fmtDate(last.date)}
            </p>
            {/* The company's bank does not give a balance. */}
            {account !== "company" && <p>Saldo final: {brl(last.balance)}</p>}
            {change && <ChangeLines change={change} />}
          </div>
        )}
        <FormActions
          saving={saving}
          error={error}
          submit="Importar"
          submitting="Importando..."
          disabled={!change}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}

export function InvestmentTransfers({
  title,
  totals,
  transfers,
}: {
  title: string;
  totals: { sent: number; redeemed: number; net: number };
  transfers: TransferMatch[];
}) {
  return (
    <Card className="p-4">
      <CardTitle note="Conta x corretora">{title}</CardTitle>
      {!transfers.length ? (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">Nenhuma transferência no período.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Figure label="Enviado" value={brl(totals.sent)} />
            <Figure label="Resgatado" value={brl(totals.redeemed)} />
            <Figure label="Líquido" value={brl(totals.net)} />
          </div>
          <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
            {newestFirst(transfers, (t) => t.date).map((t, i) => (
              <li key={`${t.date}-${i}`} data-item={anchor.transfer(t)} className="flex items-center justify-between gap-4 py-2 text-sm tabular-nums max-sm:flex-wrap max-sm:gap-y-0">
                <span className="text-neutral-500 dark:text-neutral-400">{fmtDate(t.date)}</span>
                <span className="w-20">{t.amount < 0 ? "Enviado" : "Resgatado"}</span>
                <span
                  className={`flex-1 max-sm:order-last max-sm:basis-full ${
                    t.status === "unknown" ? "text-neutral-500 dark:text-neutral-400" : WARN
                  }`}
                >
                  {TRANSFER_STATUS[t.status]}
                </span>
                <span className="font-medium">{brl(Math.abs(t.amount))}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

// Days with no statement, told by a jump in the balance.
export function GapWarnings({ transactions }: { transactions: StatementRow[] }) {
  return statementGaps(transactions).map((g) => (
    <p key={g.to} data-item={anchor.gap(g)} role="status" className={`text-sm tabular-nums ${WARN}`}>
      Faltam lançamentos entre {fmtDate(g.from)} e {fmtDate(g.to)} ({brl(g.amount)}).
    </p>
  ));
}
