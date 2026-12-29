import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

const PERIOD = /^\d{4}(-(0[1-9]|1[0-2]))?$/;

// What a line of Pendências asks of the page it leads to: a period (?p=) and an item
// (?t=), read once the data is there and taken off the address, so going back returns
// to the list. `arrive` gets both ("" without a period), sets the period and says
// whether it opened the item. When it did not, its row (`data-item`) is brought into
// sight; with none there, as after a reimport, the period is all there is.
export function useArrival(ready: boolean, arrive: (period: string, item: string) => boolean) {
  const [params, setParams] = useSearchParams();
  const [target, setTarget] = useState<{ opened: boolean; item: string } | null>(null);
  const period = params.get("p") ?? "";
  const item = params.get("t") ?? "";

  useEffect(() => {
    if (!ready || (!period && !item)) return;
    window.scrollTo(0, 0);
    setTarget({ opened: arrive(PERIOD.test(period) ? period : "", item), item });
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, period, item]);

  // By now the page shows the period, or the form, whose first field (or title, with
  // none) gets the focus.
  useEffect(() => {
    if (!target) return;
    const find = (selector: string) => document.querySelector<HTMLElement>(selector);
    const field = target.opened ? find("[data-overlay] :is(input, select, textarea):enabled") : null;
    const el = field ?? find(target.opened ? "[data-overlay] h2" : `[data-item="${CSS.escape(target.item)}"]`);
    if (!el) return;
    if (!field) el.tabIndex = -1;
    if (!target.opened) el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  }, [target]);
}
