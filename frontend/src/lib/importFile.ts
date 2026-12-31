// What every import has in common: reading the text of a file, checking what the
// database would refuse and telling why an import failed. Pure, no React/IO.
import { failureText, isUnreachable } from "./errors";

// A spreadsheet saves its CSV in UTF-8, in UTF-16 with a mark at the start or, as
// Excel in Portuguese does, in Windows-1252 (Latin-1 is a part of it).
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// The rows of a CSV, blank ones too, with quoted cells that may span lines. `line` is where
// the row starts in the file.
export function readCsv(file: string, separator: "," | ";"): { line: number; cells: string[] }[] {
  const text = file.replace(/^\uFEFF/, "");
  const rows: { line: number; cells: string[] }[] = [{ line: 1, cells: [] }];
  let line = 1;
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") line++;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === separator || ch === "\n") {
      rows.at(-1)!.cells.push(cell.trim());
      cell = "";
      if (ch === "\n") rows.push({ line, cells: [] });
    } else cell += ch;
  }
  if (cell || rows.at(-1)!.cells.length) rows.at(-1)!.cells.push(cell.trim());
  return rows;
}

// The app writes its backup in UTF-8 and nothing else opens it to edit: any other
// encoding is a damaged file, and guessing would store wrong names.
export function decodeBackup(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("O arquivo não está em UTF-8. Envie o JSON como foi baixado.");
  }
}

// The limits of the collections (backend/migrations).
export const MAX_DESCRIPTION = 300;
export const MAX_MERCHANT = 200;
export const MAX_HOLDER = 100;

// Refuses a text the database would. `where` is as the file is read: "Linha 3".
export function checkLength(where: string, field: string, text: string, max: number) {
  if ([...text].length > max) throw new Error(`${where}: ${field} com mais de ${max} caracteres.`);
}

// "31", "02", "2026" -> "2026-02-31" is refused, as the calendar has no such day.
export function calendarDay(where: string, day: string, month: string, year: string) {
  const text = `${year}-${month}-${day}`;
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new Error(`${where}: a data ${day}/${month}/${year} não existe.`);
  }
  return text;
}

// Why a request failed, from the error of the PocketBase client. The backend answers
// 400 and 422 with the reason in Portuguese; any other message is not for the user.
export function failureReason(error: unknown, fallback: string) {
  const { status, response } = (error ?? {}) as { status?: number; response?: { message?: string } };
  if (isUnreachable(error)) return failureText(fallback, error);
  if (status === 401 || status === 403) return `${fallback} Entre de novo.`;
  if (status === 413) return `${fallback} Arquivo grande demais: o limite é 32 MB.`;
  if ((status === 400 || status === 422) && response?.message) return `${fallback} ${response.message}`;
  return fallback;
}

// The same for what writes much and may go on after the app gave up waiting: it may
// have been done, which is to be seen before trying again.
export const unsureReason = (error: unknown, fallback: string, what: string) =>
  isUnreachable(error)
    ? `Servidor sem resposta. ${what} pode ter sido feita: confira antes de repetir.`
    : failureReason(error, fallback);
