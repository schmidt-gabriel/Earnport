import type { Load } from "../lib/load";
import { Button, Card } from "./ui";

// In place of what a page has not loaded. `what` completes "Não foi possível
// carregar ...": "as remessas".
export function LoadNotice({ load, what }: { load: Load; what: string }) {
  if (load.status === "ready") return null;
  if (load.status === "loading")
    return <p role="status" className="text-sm text-neutral-500 dark:text-neutral-400">Carregando...</p>;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
      <p role="alert" className="text-red-600 dark:text-red-400">Não foi possível carregar {what}.</p>
      <Button type="button" variant="ghost" aria-label={`Tentar de novo: ${what}`} onClick={load.retry}>Tentar de novo</Button>
    </div>
  );
}

// The same as the only card of a page or of a part of it.
export function LoadCard(props: { load: Load; what: string }) {
  return (
    <Card className="p-10 text-center">
      <LoadNotice {...props} />
    </Card>
  );
}
