// Config > Dados: a backup file against what is stored, and the automatic copies.
// Pure, no React/IO.

export interface BackupRow {
  name: string;
  label: string;
  file: number;
  stored: number;
  adds: number; // records that appending would add
}

export interface BackupPreview {
  collections: BackupRow[];
  ignored: string[]; // in the file, unknown to this version of the app
  append_error: string; // why appending would fail, "" when it would not
  file_date: string; // latest change to a record, "" when unknown
  stored_date: string;
}

const MANY = 5; // below this, half of the records is nothing to warn about

// What an overwrite would take away. `muchLess` when the file has less than half of
// the records, in all or of a kind there are many of.
export function backupLoss(rows: Pick<BackupRow, "file" | "stored">[]) {
  const file = rows.reduce((s, r) => s + r.file, 0);
  const stored = rows.reduce((s, r) => s + r.stored, 0);
  const half = (r: { file: number; stored: number }) => r.stored >= MANY && r.file * 2 < r.stored;
  return { file, stored, muchLess: half({ file, stored }) || rows.some(half) };
}

// What appending adds. `doubled` names the kinds that would nearly double: most likely
// the same records under other ids.
export function backupGain(rows: Pick<BackupRow, "label" | "stored" | "adds">[]) {
  const adds = rows.reduce((s, r) => s + r.adds, 0);
  const doubled = rows.filter((r) => r.stored >= MANY && r.adds >= r.stored * 0.8).map((r) => r.label);
  return { adds, doubled };
}

export interface CopyStatus {
  last: { name: string; kind: CopyKind; at: string; size: number } | null;
  failures: { at: string; kind: CopyKind; reason: string }[]; // one of each kind at most
  count: number;
  size: number;
}

export type CopyKind = "daily" | "migration" | "import";

export const COPY_KIND: Record<CopyKind, string> = {
  daily: "diária",
  migration: "antes de atualizar",
  import: "antes de importar",
};

// The daily copy may be a few hours late, never two days.
export const copyIsOld = (last: { at: string } | null, now: Date) =>
  !last || now.getTime() - new Date(last.at).getTime() > 48 * 3_600_000;

// 1536000 -> 1.5, in MB, never less than 0.1.
export const megabytes = (bytes: number) => Math.max(0.1, Math.round(bytes / 100_000) / 10);
