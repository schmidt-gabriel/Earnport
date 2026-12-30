import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CardIcon } from "./cardIcons";
import { Button } from "./ui";

// Opens the import of a page, with the icon its shortcut has in the menu.
export function ImportButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button className="inline-flex items-center gap-1 whitespace-nowrap pl-2" {...props}>
      <CardIcon name="fileUp" size={16} className="" />
      {children}
    </Button>
  );
}

// What file an import expects: a sample of a CSV, which scrolls in its own box, and a line
// of what it does not say by itself.
export function ImportExample({ csv, children }: { csv?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5 text-xs text-neutral-500 dark:text-neutral-400">
      {csv && (
        <pre
          tabIndex={0}
          role="region"
          aria-label="Exemplo do arquivo"
          className="overflow-x-auto overscroll-x-contain rounded-lg bg-neutral-100 px-3 py-2 font-mono text-[11px]/5 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
        >
          {csv}
        </pre>
      )}
      <p>{children}</p>
    </div>
  );
}
