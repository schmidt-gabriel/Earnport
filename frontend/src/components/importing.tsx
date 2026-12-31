import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CardIcon } from "./cardIcons";
import { TopBarButton, useInTopBar } from "./topBar";
import { Button } from "./ui";

// Opens the import of a page, with the icon its shortcut has in the menu. In the top bar of
// a phone, beside the name of the page, "Importar" says enough.
export function ImportButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { children: string }) {
  if (useInTopBar())
    return (
      <TopBarButton {...props} name={children} icon={<CardIcon name="fileUp" size={16} className="" />}>
        Importar
      </TopBarButton>
    );
  return (
    <Button className="inline-flex items-center gap-1 whitespace-nowrap pl-2" {...props}>
      <CardIcon name="fileUp" size={16} className="" />
      {children}
    </Button>
  );
}

// What file an import expects, closed until asked for or until a file is `refused`: a sample
// of a CSV, which scrolls in its own box, and a line of what it does not say by itself.
export function ImportExample({ csv, refused, children }: { csv?: string; refused: boolean; children: ReactNode }) {
  return (
    <details open={refused} className="group text-xs text-neutral-500 dark:text-neutral-400">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-lg text-sm hover:text-neutral-900 dark:hover:text-neutral-100 [&::-webkit-details-marker]:hidden">
        <CardIcon name="chevron" size={16} className="transition-transform group-open:rotate-180" />
        {csv ? "Ver exemplo do arquivo" : "Ver colunas esperadas"}
      </summary>
      <div className="space-y-1.5 pt-1">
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
    </details>
  );
}
