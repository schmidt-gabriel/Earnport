import { useEffect, useLayoutEffect, useRef } from "react";

const DISCARD = "Descartar o que foi preenchido?";

// Safari does not focus a button that is clicked or tapped, so what opened a dialog is
// the last thing pressed.
let pressed: HTMLElement | null = null;
document.addEventListener(
  "click",
  (e) => (pressed = e.target instanceof Element ? e.target.closest<HTMLElement>("button, a") : null),
  true,
);

// The focus goes back to what opened the dialog. Safari outlines it even after a tap,
// which only the keyboard should see.
function giveBack(opener: HTMLElement | null) {
  if (!opener?.isConnected || document.activeElement === opener) return;
  opener.style.outline = "none";
  opener.addEventListener("blur", () => (opener.style.outline = ""), { once: true });
  opener.focus({ preventScroll: true });
}

let guards = 0;

// A native modal dialog around a form: the browser keeps the focus and the reader inside.
// `requestClose` is every way out that is not a button of the form (Escape, a tap outside,
// the back button, the ✕), and asks first once something was typed. While `busy`, saving,
// there is no way out. Spread `props` on the <dialog>, which has to fill the screen.
export function useDialog(onClose: () => void, busy: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  const typed = useRef(false);
  const pressedOutside = useRef(false);
  // Mark of the history entry added for the back button once something was typed.
  const guard = useRef(0);

  const mayClose = () => !busy && (!typed.current || window.confirm(DISCARD));
  const requestClose = () => {
    if (mayClose()) onClose();
  };

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const focused = document.activeElement;
    const opener = focused instanceof HTMLElement && focused !== document.body ? null : pressed;
    // The page stays still behind (index.css), and as wide as it was with its scrollbar.
    const root = document.documentElement;
    root.style.scrollbarGutter = window.innerWidth > root.clientWidth ? "stable" : "";
    dialog.showModal();
    // Not the first button, nor a field, which would bring up the keyboard of a phone.
    dialog.focus();
    return () => {
      dialog.close(); // returns the focus, when something had it
      root.style.scrollbarGutter = "";
      giveBack(opener);
    };
  }, []);

  useEffect(
    () => () => {
      if (guard.current && window.history.state?.dialog === guard.current) window.history.back();
    },
    [],
  );

  // The back button would leave the page, and the form with it. An entry for the same
  // address takes it instead, and is taken out when the form closes by other means.
  function onTyped() {
    typed.current = true;
    if (guard.current) return;
    guard.current = ++guards;
    window.history.pushState({ ...window.history.state, dialog: guard.current }, "");
  }
  useEffect(() => {
    const href = window.location.href;
    const onPop = () => {
      if (!guard.current || window.history.state?.dialog === guard.current) return;
      if (window.location.href !== href) return; // further back: the page goes
      if (mayClose()) {
        guard.current = 0;
        onClose();
      } else window.history.forward();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  });

  const props = {
    ref,
    tabIndex: -1,
    onInput: onTyped,
    onChange: onTyped,
    onPaste: onTyped, // MoneyInput takes a paste by itself
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing) return;
      e.preventDefault();
      requestClose();
    },
    // The back button of Android, which the browser takes for the dialog. A file field
    // sends its own when nothing is chosen.
    onCancel: (e: React.SyntheticEvent) => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      requestClose();
    },
    // The browser may close it without asking when pressed twice in a row.
    onClose: (e: React.SyntheticEvent) => {
      if (e.target !== e.currentTarget || ref.current?.open) return;
      if (mayClose()) onClose();
      else ref.current?.showModal();
    },
    // Only a press that starts and ends outside: selecting the text of a field may end there.
    onPointerDown: (e: React.PointerEvent) => (pressedOutside.current = e.target === e.currentTarget),
    onClick: (e: React.MouseEvent) => {
      if (e.target === e.currentTarget && pressedOutside.current) requestClose();
    },
  };
  return { props, requestClose };
}
