import type { CardDays } from "./coverage";
import type { StoredRates } from "./invest";
import { useCollection } from "./useCollection";

export type InvestSettings = { id: string } & StoredRates &
  CardDays & {
    account_balance?: number;
    account_balance_at?: string; // empty = not set
    notification_webhook_url?: string;
  };

// The `settings_invest` singleton, shared by several forms: each one saves only
// the fields it owns. The first save creates the record.
export function useInvestSettings() {
  // No `created` field in this collection, so the default sort would fail.
  const { list, create, update } = useCollection<InvestSettings>("settings_invest", { sort: "-updated" });

  async function save(data: Partial<InvestSettings>) {
    // Look again before creating: another tab may have done it meanwhile.
    const current = list.data?.[0] ?? (await list.refetch({ throwOnError: true })).data?.[0];
    if (current) await update.mutateAsync({ id: current.id, data });
    else await create.mutateAsync(data);
  }

  return { list, record: list.data?.[0], save, saving: create.isPending || update.isPending };
}
