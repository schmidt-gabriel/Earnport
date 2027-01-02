import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { pb } from "./pb";
import { createOnce } from "./submit";
import { isUnreachable } from "./errors";
import type { PlatformRecord } from "./types";

type Options = { sort?: string; expand?: string; staleTime?: number };

// `staleTime` of what opens over a page, or stays in use on every one: a list loaded less than
// a minute ago is not asked for again. A change made in the app still reloads it. It is no proof
// that the list is current: whoever opens a form over another page asks first (`useFreshItems`).
export const RECENT = 60_000;

// Every record of a collection, as a query: the same options share one cache.
export const collectionQuery = <T>(name: string, options: Options = {}) =>
  queryOptions({
    queryKey: [name, options.sort, options.expand],
    staleTime: options.staleTime,
    queryFn: () =>
      pb.collection(name).getFullList<T>({
        sort: options.sort ?? "-created",
        expand: options.expand,
        // Disable the SDK's auto-cancellation: React StrictMode fires the
        // query twice in dev, which would otherwise cancel the first request
        // and intermittently yield an empty list.
        requestKey: null,
      }),
  });

// Loads the lists again after a change. Waited for so that a form closes over the new
// list, but only for a moment: what was saved is saved, however long the lists take.
export const reload = (qc: QueryClient, ...names: string[]) =>
  Promise.race([
    Promise.all(names.map((name) => qc.invalidateQueries({ queryKey: [name] }))),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);

// Generic CRUD bound to a PocketBase collection, wired to TanStack Query so
// the list refreshes automatically after any mutation.
export function useCollection<T extends { id: string }>(
  name: string,
  options: Options = {},
) {
  const qc = useQueryClient();
  const settled = {
    onSuccess: () => reload(qc, name),
    // Without an answer, what was asked may have been done all the same.
    onError: (error: unknown) => {
      if (isUnreachable(error)) reload(qc, name);
    },
  };

  const list = useQuery(collectionQuery<T>(name, options));

  const create = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      createOnce<T>(
        {
          create: (fields) => pb.collection(name).create<T>(fields),
          update: (id, fields) => pb.collection(name).update<T>(id, fields),
        },
        data,
      ),
    ...settled,
  });

  const update = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      pb.collection(name).update<T>(id, data),
    ...settled,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      try {
        await pb.collection(name).delete(id);
      } catch (error) {
        // Gone already, as when the answer to the first try was lost.
        if ((error as { status?: number }).status !== 404) throw error;
      }
    },
    ...settled,
  });

  return { list, create, update, remove };
}

// Platforms as records reference them (by id). `options` feeds the platform
// dropdowns: the active ones, plus the one already selected so editing a record
// whose platform was deactivated still shows it. `name` resolves an id for
// display, inactive platforms included.
export function usePlatforms(staleTime?: number) {
  const { list } = useCollection<PlatformRecord>("platforms", { sort: "name", staleTime });
  const all = list.data ?? [];
  const names = new Map(all.map((p) => [p.id, p.name]));
  return {
    list,
    options: (selected?: string) => all.filter((p) => p.active !== false || p.id === selected),
    name: (id?: string) => (id ? (names.get(id) ?? "") : ""),
  };
}
