import type { ButtonHTMLAttributes } from "react";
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
