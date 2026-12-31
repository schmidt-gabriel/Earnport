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

// What file an import expects, closed until asked for or until a file is `refused`: a line
// about it and, of a CSV, an example to download. `example` is a file of public/exemplos,
// not one made here: the app on the home screen of an iPhone may not save those.
export function ImportExample({ example, refused, children }: { example?: string; refused: boolean; children: ReactNode }) {
  return (
    <details open={refused} className="group text-xs text-neutral-500 dark:text-neutral-400">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-lg text-sm hover:text-neutral-900 dark:hover:text-neutral-100 [&::-webkit-details-marker]:hidden">
        <CardIcon name="chevron" size={16} className="transition-transform group-open:rotate-180" />
        {example ? "Exemplo do arquivo" : "Colunas esperadas"}
      </summary>
      <div className="space-y-2 pt-1">
        <p>{children}</p>
        {example && (
          <a
            href={`/exemplos/${example}`}
            download={example}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-neutral-100 px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
          >
            <CardIcon name="arrowIn" size={16} className="" />
            Baixar exemplo
          </a>
        )}
      </div>
    </details>
  );
}
