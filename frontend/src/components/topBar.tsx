import { createContext, useContext, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";

// Below lg the main button of a page, "+ Adicionar" or an import, stands in the top bar of
// the Layout: PageHeader sends it to the place the bar keeps for it.

/** The place in the bar, null until it is on the screen. */
export const TopBarPlace = createContext<HTMLElement | null>(null);

const InTopBar = createContext(false);
export const useInTopBar = () => useContext(InTopBar);

const wide = window.matchMedia("(width >= 64rem)"); // lg, where there is no bar
const subscribe = (changed: () => void) => {
  wide.addEventListener("change", changed);
  return () => wide.removeEventListener("change", changed);
};

/** Where the button of a page header goes: `inPage` beside the title, or `inBar`. */
export function useMainButton(button: ReactNode, section: boolean): { inPage?: ReactNode; inBar?: ReactNode } {
  const place = useContext(TopBarPlace);
  const isWide = useSyncExternalStore(subscribe, () => wide.matches);
  if (isWide || section) return { inPage: button };
  return { inBar: place && button && createPortal(<InTopBar value={true}>{button}</InTopBar>, place) };
}

// How such a button looks in the bar. With the pending count beside it, a narrow phone has
// room for the icon alone; `name` says the whole of it to a screen reader.
export function TopBarButton({
  icon,
  name,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: ReactNode; name: string }) {
  return (
    <Button
      type="button"
      {...props}
      aria-label={name}
      className="flex min-w-10 items-center justify-center gap-1 whitespace-nowrap pl-2.5 pr-2.5"
    >
      {icon}
      <span className="max-[24rem]:group-has-[[data-pending]]/bar:hidden">{children}</span>
    </Button>
  );
}
