import PocketBase from "pocketbase";
import { currency, num } from "./numberFormat";
import { answerTimeout } from "./session";

// "/" → root-relative to the current origin. Using "" would make the SDK
// resolve API paths relative to the current route (e.g. "/lucros/api/..."),
// which breaks on nested routes. In dev, Vite proxies /api and /_ to the
// backend; in production PocketBase serves the SPA, so same origin works too.
export const pb = new PocketBase("/");

// A request that is never answered fails, instead of holding a form or a page forever.
const giveUp = (url: string) => AbortSignal.timeout(answerTimeout(new URL(url, window.location.origin).pathname));

// It takes the place of the SDK's own signal, which cancels a request when the same
// one is made again. Every call to the backend goes through the SDK, but a download.
pb.beforeSend = (url, options) => ({ url, options: { ...options, signal: giveUp(url) } });

// A file of the backend, failing as the SDK does.
export async function fetchFile(path: string) {
  try {
    const res = await fetch(path, { headers: { Authorization: pb.authStore.token }, signal: giveUp(path) });
    if (res.ok) return await res.blob();
    throw { status: res.status, response: await res.json().catch(() => null) };
  } catch (error) {
    throw (error as { status?: number }).status ? error : { status: 0 };
  }
}

export type Quote = { rate: number; date: string; stale?: boolean };
// USD to BRL, of a day or the latest.
export const usdQuote = (date = "") => pb.send<Quote>("/api/fx/usd-brl", { query: { date }, requestKey: null });

// Display formatters. Separators follow the app-wide number format preference
// (lib/numberFormat.ts); symbols stay per currency. Never use them for values
// sent to the backend or written to exports.
export { num } from "./numberFormat";
export { fmtDate } from "./period";

export const brl = (v: number) => currency(v, "R$", true);

export const usd = (v: number) => currency(v, "$", false);

// Percentual com uma casa: 88.3 -> "88,3" (or "88.3" in the "dot" format).
export const pct = (v: number) => num(v, 1);

// FX quotes and effective rates: four decimals ("5,4321").
export const quote = (v: number) => num(v, 4);

// PocketBase stores datetimes; we work with calendar dates in the UI.
// "2026-06-26 12:00:00.000Z" -> "2026-06-26" for <input type="date">.
export const toDateInput = (pbDate?: string) => (pbDate ? pbDate.slice(0, 10) : "");

// "2026-06-26" -> ISO string PocketBase accepts (noon UTC avoids TZ drift).
export const fromDateInput = (value: string) =>
  value ? `${value} 12:00:00.000Z` : "";
