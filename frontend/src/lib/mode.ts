// Two apps in one: the CNPJ side (everything under "/") and the CPF
// side (everything under "/pf"), swapped by the switch at the top of the
// sidebar. They share the database; the PF collections carry the `_invest`
// suffix.
//
// Config (everything under "/config") is a third module that belongs to
// neither side.
//
// The module is derived from the route, never held in state, so the two can
// never disagree. localStorage only remembers which side to land on after a
// reload, and Config never changes it.

export type Mode = "pj" | "pf";
export type Module = Mode | "config";

export const MODULE_NAME: Record<Module, string> = { pj: "CNPJ", pf: "CPF", config: "Config" };

const KEY = "app_mode";

const under = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

export const moduleOf = (pathname: string): Module =>
  under(pathname, "/config") ? "config" : under(pathname, "/pf") ? "pf" : "pj";

// The side that could not be stored, which then lasts until the next load.
let unsaved: Mode | null = null;

export function savedMode(): Mode {
  if (unsaved) return unsaved;
  try {
    return localStorage.getItem(KEY) === "pf" ? "pf" : "pj";
  } catch {
    return "pj";
  }
}

export function saveMode(mode: Mode) {
  try {
    localStorage.setItem(KEY, mode);
    unsaved = null;
  } catch {
    unsaved = mode;
  }
}

export const pendingRoute = (mode: Mode) => (mode === "pf" ? "/pf/pendencias" : "/pendencias");

export const modeHome = (mode: Mode) => (mode === "pf" ? "/pf/geral" : "/");
