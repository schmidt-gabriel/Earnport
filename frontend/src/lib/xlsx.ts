// Just enough of the .xlsx format to read the cells of a statement: a zip of
// XML files, opened with what the browser already has (no library).

export type Cell = string | number | null;

export const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

async function unzip(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The directory at the end of the file says where each entry is.
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const entries = new Map<string, () => Promise<string>>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const stored = new Blob([bytes.subarray(start, start + size)]);
      return method === 0
        ? stored.text()
        : new Response(stored.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

const parseXml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const all = (node: Document | Element, tag: string) => [...node.getElementsByTagNameNS("*", tag)];
const textOf = (node: Element) => all(node, "t").map((t) => t.textContent ?? "").join("");

// "AB12" -> 27
const columnOf = (ref: string) =>
  [...ref.replace(/\d/g, "")].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;

// The rows of the first sheet. Dates come as Excel serial numbers.
export async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<Cell[][]> {
  const files = await unzip(bytes);
  const sheet = [...files.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
  if (!sheet) throw new Error("no worksheet");
  const strings = files.has("xl/sharedStrings.xml")
    ? all(parseXml(await files.get("xl/sharedStrings.xml")!()), "si").map(textOf)
    : [];
  return all(parseXml(await files.get(sheet)!()), "row").map((row) => {
    const cells: Cell[] = [];
    for (const c of all(row, "c")) {
      const type = c.getAttribute("t");
      const value = all(c, "v")[0]?.textContent ?? "";
      const cell =
        type === "s" ? strings[Number(value)] : type === "inlineStr" ? textOf(c) : type === "str" ? value : value && Number(value);
      cells[columnOf(c.getAttribute("r") ?? "A")] = cell === "" || cell === undefined ? null : cell;
    }
    return Array.from(cells, (c) => c ?? null);
  });
}

// 46370 -> "2026-12-14"
export const serialToDate = (serial: number) =>
  new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);

// And back.
export const dateToSerial = (day: string) => (Date.parse(day) - Date.UTC(1899, 11, 30)) / 86_400_000;
