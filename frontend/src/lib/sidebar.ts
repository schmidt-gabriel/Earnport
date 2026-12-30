// Whether the desktop sidebar is collapsed to its icons, remembered across reloads.
const KEY = "sidebar_collapsed";

export function readCollapsed(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    // Storage blocked: open, the default.
    return false;
  }
}

export function saveCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(KEY, collapsed ? "1" : "0");
  } catch {
    // Not persisted; still applies until the next load.
  }
}
