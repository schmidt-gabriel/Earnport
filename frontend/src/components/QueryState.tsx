// While what a page reads is on its way, or could not be loaded, instead of zeros.

interface Loaded {
  data: unknown;
  isError: boolean;
}

// A reload that fails keeps what it had.
export const queryState = (queries: Loaded[]) =>
  queries.every((q) => q.data) ? "ready" : queries.some((q) => q.isError && !q.data) ? "failed" : "loading";

export function QueryState({ state, what }: { state: ReturnType<typeof queryState>; what: string }) {
  if (state === "ready") return null;
  return state === "failed" ? (
    <p role="alert" className="text-sm text-red-600 dark:text-red-400">Não foi possível carregar {what}.</p>
  ) : (
    <p role="status" className="text-sm text-neutral-500 dark:text-neutral-400">Carregando...</p>
  );
}
