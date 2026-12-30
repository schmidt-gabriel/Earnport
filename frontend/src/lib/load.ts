// What a query says about its list. `data` stays when a later reload fails.
export interface Loadable {
  data?: unknown;
  isError: boolean;
  refetch: () => unknown;
}

export interface Load {
  status: "loading" | "failed" | "ready";
  retry: () => void;
}

// The lists a page needs, taken as one. Until it is "ready" a page shows a LoadCard, never
// "Nenhuma ..." or a zero. A reload that fails keeps what was there, which still counts.
export function loadOf(...lists: Loadable[]): Load {
  const failed = lists.filter((l) => l.isError && !l.data);
  return {
    status: failed.length ? "failed" : lists.every((l) => l.data) ? "ready" : "loading",
    retry: () => failed.forEach((l) => l.refetch()),
  };
}
