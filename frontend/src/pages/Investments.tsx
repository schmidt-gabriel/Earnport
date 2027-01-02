import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useArrival } from "../lib/useArrival";
import { useCollection } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import type { BrokerTransaction } from "../lib/account";
import { localDay } from "../lib/coverage";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { brl } from "../lib/pb";
import { isTesouro, portfolioTotals, positions, type Investment } from "../lib/invest";
import { heldTitles, redemptions, titleStates } from "../lib/titles";
import { PositionCard, useRates } from "../components/invest";
import { InvestmentForm } from "../components/InvestmentForm";
import { RedeemedTable } from "../components/titles";
import { LoadCard } from "../components/loading";
import { AddButton, Button, EmptyCard, ErrorText, PageHeader, SortSelect } from "../components/ui";
import { useSortPref } from "../lib/useSortPref";

// Renda Fixa and Tesouro are the same collection and form, one page each: Tesouro
// has a single kind, with its own indexers and daily liquidity by default.
// Purchased fixed-income positions lead with invested principal.
export default function Investments({ tesouro = false }: { tesouro?: boolean }) {
  const { list, update, remove } = useCollection<Investment>(
    "investments_invest",
    { sort: "name" },
  );
  // What was redeemed, and when, comes from the broker's statement (lib/titles.ts).
  const { list: broker } = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const { list: settings, rates } = useRates();
  // Changing a row.
  const deleting = useSubmit();
  const [opened, setOpened] = useState<{ editing?: Investment } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [sort, setSort] = useSortPref(tesouro ? "tesouro" : "renda-fixa");

  // The sidebar "+" links here with ?new=1, so react to the query string.
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setOpened({});
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const today = localDay(new Date());
  const titles = (list.data ?? []).filter((i) => isTesouro(i) === tesouro);
  const states = titleStates(titles, broker.data ?? [], today);

  useArrival(!!list.data && !!broker.data, (_, id) => {
    const found = states.find((s) => s.investment.id === id);
    // Nothing in the form settles a title waiting for the statement: its card says what does.
    if (!found || found.state === "waiting") return false;
    setOpened({ editing: found.investment });
    return true;
  });

  function removeOne(inv: Investment) {
    if (!confirmDelete(inv.name)) return;
    deleting.run(() => remove.mutateAsync(inv.id), "Não foi possível excluir o investimento.");
  }

  const findCredit = (inv: Investment) =>
    deleting.run(() => update.mutateAsync({ id: inv.id, data: { credit_elsewhere: false } }), "Não foi possível salvar.");

  // The estimates need the reference rates.
  const load = loadOf(list, broker, settings);
  const carteira = positions(
    heldTitles(states),
    rates,
    undefined,
    sort,
  );
  const redeemed = redemptions(states);
  const total = portfolioTotals(carteira);

  return (
    <div className="space-y-6">
      <PageHeader
        title={tesouro ? "Tesouro Direto" : "Renda Fixa"}
        subtitle={load.status === "ready" && `${brl(total.amount)} aplicados`}
        tools={carteira.length > 1 && <SortSelect value={sort} onChange={setSort} dateLabel="Data de aplicação" />}
      >
        <AddButton disabled={load.status !== "ready"} onClick={() => setOpened({})} />
      </PageHeader>

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="os investimentos" />
      ) : carteira.length === 0 ? (
        <EmptyCard message={redeemed.length ? "Nenhum investimento na carteira." : "Nenhum investimento cadastrado."}>
          <AddButton onClick={() => setOpened({})} />
        </EmptyCard>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {carteira.map((p) => (
            <PositionCard
              key={p.investment.id}
              position={p}
              actions={
                <>
                  <Button variant="ghost" onClick={() => setOpened({ editing: p.investment })}>
                    Editar
                  </Button>
                  <Button variant="danger" onClick={() => removeOne(p.investment)}>
                    Excluir
                  </Button>
                </>
              }
            />
          ))}
        </div>
      )}
      {load.status === "ready" && redeemed.length > 0 && (
        <RedeemedTable rows={redeemed} onEdit={(editing) => setOpened({ editing })} onRemove={removeOne} onFind={findCredit} />
      )}

      {opened && <InvestmentForm tesouro={tesouro} editing={opened.editing} onClose={() => setOpened(null)} />}
    </div>
  );
}
