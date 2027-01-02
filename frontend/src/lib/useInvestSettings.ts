import type { CardDays } from "./coverage";
import type { StoredRates } from "./invest";
import type { Mode } from "./mode";
import { useCollection } from "./useCollection";

export type InvestSettings = { id: string } & StoredRates &
  CardDays & {
    notification_webhook_url?: string;
    pending_notice?: "on" | "off" | ""; // weekly; "" counts as on
    pending_notice_side?: "both" | Mode | ""; // "" counts as both
    bills_notice?: "on" | "off" | ""; // of the bills about to fall due; "" counts as on
    app_url?: string; // for the link in the notices
  };

// The `settings_invest` singleton, shared by several forms: each one saves only
// the fields it owns. The first save creates the record.
export function useInvestSettings(staleTime?: number) {
  // No `created` field in this collection, so the default sort would fail.
  const { list, create, update } = useCollection<InvestSettings>("settings_invest", { sort: "-updated", staleTime });

  async function save(data: Partial<InvestSettings>) {
    // Look again before creating: another tab may have done it meanwhile.
    const current = list.data?.[0] ?? (await list.refetch({ throwOnError: true })).data?.[0];
    if (current) await update.mutateAsync({ id: current.id, data });
    else await create.mutateAsync(data);
  }

  return { list, record: list.data?.[0], save };
}
