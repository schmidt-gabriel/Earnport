import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { pb } from "./pb";
import type { PlatformRecord } from "./types";

type Options = { sort?: string; expand?: string };

// Every record of a collection, as a query: the same options share one cache.
export const collectionQuery = <T>(name: string, options: Options = {}) =>
  queryOptions({
    queryKey: [name, options.sort, options.expand],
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

// Generic CRUD bound to a PocketBase collection, wired to TanStack Query so
// the list refreshes automatically after any mutation.
export function useCollection<T extends { id: string }>(
  name: string,
  options: Options = {},
) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: [name] });

  const list = useQuery(collectionQuery<T>(name, options));

  const create = useMutation({
    mutationFn: (data: Record<string, unknown>) => pb.collection(name).create<T>(data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      pb.collection(name).update<T>(id, data),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => pb.collection(name).delete(id),
    onSuccess: invalidate,
  });

  return { list, create, update, remove };
}

// Platforms as records reference them (by id). `options` feeds the platform
// dropdowns: the active ones, plus the one already selected so editing a record
// whose platform was deactivated still shows it. `name` resolves an id for
// display, inactive platforms included.
export function usePlatforms() {
  const { list } = useCollection<PlatformRecord>("platforms", { sort: "name" });
  const all = list.data ?? [];
  const names = new Map(all.map((p) => [p.id, p.name]));
  return {
    list,
    options: (selected?: string) => all.filter((p) => p.active !== false || p.id === selected),
    name: (id?: string) => (id ? (names.get(id) ?? "") : ""),
  };
}
