import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { confirmDelete } from "../lib/confirm";
import { loadOf } from "../lib/load";
import { useSubmit } from "../lib/useSubmit";
import { brl, fmtDate, fromDateInput, num, pct, toDateInput } from "../lib/pb";
import type { BrokerTransaction } from "../lib/account";
import type { Investment } from "../lib/invest";
import {
  dividendNotice,
  fiiTotals,
  holdingChange,
  holdingChangePct,
  holdingCost,
  holdingValue,
  oldPrices,
  priceDay,
  receivedDividends,
  sortFiis,
  tickerKey,
  type FiiDividend,
  type FiiHolding,
} from "../lib/fiis";
import { localDay } from "../lib/coverage";
import { anchor } from "../lib/pending";
import { ROUTES } from "../lib/routes";
import { WARN, resultTone } from "../lib/tone";
import { useArrival } from "../lib/useArrival";
import { FundPrices } from "../components/FundPrices";
import { StatCards } from "../components/spending";
import { ImportButton } from "../components/importing";
import { LoadCard } from "../components/loading";
import {
  AddButton,
  Badge,
  Button,
  Card,
  EmptyCard,
  EmptyRow,
  ErrorText,
  Field,
  FormActions,
  Input,
  Modal,
  MoneyInput,
  PageHeader,
  Select,
  SortSelect,
  TableCard,
} from "../components/ui";
import { useSortPref } from "../lib/useSortPref";

const emptyFii = {
  ticker: "",
  name: "",
  broker: "",
  quantity: "",
  average_price: "",
  current_price: "",
  quoted_at: "",
  notes: "",
};

export default function Fiis() {
  const holdings = useCollection<FiiHolding>("fiis_invest", { sort: "ticker" });
  const investments = useCollection<Investment>("investments_invest", { sort: "name" });
  const payments = useCollection<FiiDividend>("fii_dividends_invest", { sort: "-payment_date" });
  const broker = useCollection<BrokerTransaction>("broker_transactions_invest", { sort: "date,position" });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [fiiOpen, setFiiOpen] = useState(false);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [editingFii, setEditingFii] = useState<FiiHolding | null>(null);
  const [editingDividend, setEditingDividend] = useState<FiiDividend | null>(null);
  const [fiiForm, setFiiForm] = useState<Record<string, string>>(emptyFii);
  const [dayPicked, setDayPicked] = useState(false); // the date of the price, by the user
  const [dividendForm, setDividendForm] = useState<Record<string, string>>({});
  // Saving either form, and deleting a row.
  const saving = useSubmit();
  const deleting = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      openNewFii();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const [sort, setSort] = useSortPref("fiis");
  const fiis = sortFiis(holdings.list.data ?? [], sort);
  const brokers = [...new Set(
    [...fiis, ...(investments.list.data ?? [])]
      .map((item) => item.broker?.trim())
      .filter((broker): broker is string => !!broker),
  )].sort();
  const typed = payments.list.data ?? [];
  const statement = broker.list.data ?? [];
  const dividends = receivedDividends(statement, fiis, typed);
  const today = localDay(new Date());
  const notice = dividendNotice(statement, today);
  const old = new Set(oldPrices(fiis, today).map((fii) => fii.id));
  // Only a typed record can be changed, and most lists have none.
  const editable = dividends.some((d) => d.typed);
  const columns = editable ? 4 : 3;
  const totals = fiiTotals(fiis, dividends);
  const registered = new Set(fiis.map((fii) => tickerKey(fii.ticker)));
  const paidByFii = new Map<string, number>();
  for (const { ticker, amount } of dividends) paidByFii.set(ticker, (paidByFii.get(ticker) ?? 0) + amount);

  function openNewFii() {
    setEditingFii(null);
    setFiiForm({ ...emptyFii, quoted_at: today });
    setDayPicked(false);
    saving.reset();
    setFiiOpen(true);
  }

  function openEditFii(fii: FiiHolding) {
    setEditingFii(fii);
    setFiiForm({
      ticker: fii.ticker,
      name: fii.name ?? "",
      broker: fii.broker ?? "",
      quantity: String(fii.quantity),
      average_price: String(fii.average_price),
      current_price: String(fii.current_price),
      quoted_at: toDateInput(fii.quoted_at),
      notes: fii.notes ?? "",
    });
    setDayPicked(false);
    saving.reset();
    setFiiOpen(true);
  }

  async function saveFii(e: React.FormEvent) {
    e.preventDefault();
    const ticker = fiiForm.ticker.trim().toUpperCase();
    if (fiis.some((fii) => fii.ticker === ticker && fii.id !== (editingFii?.id ?? saving.recordId))) {
      saving.setError("Ticker já cadastrado.");
      return;
    }
    const data = {
      ticker,
      name: fiiForm.name.trim(),
      broker: fiiForm.broker.trim(),
      quantity: Number(fiiForm.quantity),
      average_price: Number(fiiForm.average_price),
      current_price: Number(fiiForm.current_price),
      quoted_at: fromDateInput(fiiForm.quoted_at),
      notes: fiiForm.notes.trim(),
    };
    const done = await saving.run(
      () =>
        editingFii ? holdings.update.mutateAsync({ id: editingFii.id, data }) : holdings.create.mutateAsync({ id: saving.recordId, ...data }),
      "Não foi possível salvar o FII.",
    );
    if (done) setFiiOpen(false);
  }

  function openEditDividend(dividend: FiiDividend) {
    setEditingDividend(dividend);
    setDividendForm({
      fii: dividend.fii,
      payment_date: toDateInput(dividend.payment_date),
      amount: String(dividend.amount),
      notes: dividend.notes ?? "",
    });
    saving.reset();
  }

  async function saveDividend(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDividend) return;
    const data = {
      fii: dividendForm.fii,
      payment_date: fromDateInput(dividendForm.payment_date),
      amount: Number(dividendForm.amount),
      notes: dividendForm.notes.trim(),
    };
    // It would be ignored from then on, out of sight.
    if (!receivedDividends(statement, fiis, [{ ...editingDividend, ...data }]).some((d) => d.typed)) {
      saving.setError("O extrato já cobre esse pagamento. Exclua este.");
      return;
    }
    const done = await saving.run(
      () => payments.update.mutateAsync({ id: editingDividend.id, data }),
      "Não foi possível salvar o provento.",
    );
    if (done) setEditingDividend(null);
  }

  async function deleteFii(fii: FiiHolding) {
    if (!confirmDelete(typed.some((d) => d.fii === fii.id) ? `${fii.ticker} e seus proventos digitados` : fii.ticker)) return;
    const done = await deleting.run(() => holdings.remove.mutateAsync(fii.id), "Não foi possível excluir o FII.");
    if (done) qc.invalidateQueries({ queryKey: ["fii_dividends_invest"] });
  }

  function deleteDividend(dividend: FiiDividend, ticker: string) {
    if (!confirmDelete(`provento de ${ticker}, ${fmtDate(dividend.payment_date)}`)) return;
    deleting.run(() => payments.remove.mutateAsync(dividend.id), "Não foi possível excluir o provento.");
  }

  const load = loadOf(holdings.list, payments.list, broker.list);
  useArrival(load.status === "ready", () => false);
  const importButton = (
    <ImportButton onClick={() => navigate(`${ROUTES.pf.investmentAccount}?new=1`)}>Importar extrato</ImportButton>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fundos Imobiliários"
        subtitle="Cotações manuais, proventos do extrato"
        tools={load.status === "ready" && fiis.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:max-lg:-mt-1">
            {fiis.length > 1 && <SortSelect value={sort} onChange={setSort} dateLabel="Data de cadastro" />}
            <div data-item={anchor.prices()} className="rounded-lg max-sm:-ml-3">
              <Button type="button" variant="ghost" onClick={() => setPricesOpen(true)}>Atualizar cotações</Button>
            </div>
          </div>
        )}
      >
        <AddButton disabled={load.status !== "ready"} onClick={openNewFii} />
      </PageHeader>

      <ErrorText>{deleting.error}</ErrorText>
      {load.status !== "ready" ? (
        <LoadCard load={load} what="os FIIs" />
      ) : (
        <>
          <StatCards
            items={[
              { label: "Valor atual", value: totals.value, icon: "wallet" },
              { label: "Valor aplicado", value: totals.cost, icon: "arrowIn" },
              {
                label: `Variação (${pct(totals.changePct)}%)`,
                value: totals.change,
                icon: "trend",
                tone: resultTone(totals.change),
              },
              { label: "Proventos recebidos", value: totals.dividends, icon: "cash" },
            ]}
          />

          {fiis.length === 0 ? (
            <EmptyCard message="Nenhum FII cadastrado.">
              <AddButton onClick={openNewFii} />
            </EmptyCard>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {fiis.map((fii) => (
                <Card key={fii.id} className="flex flex-col p-4">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-semibold">{fii.ticker}</h2>
                      {old.has(fii.id) && <Badge tone="warn">Cotação antiga</Badge>}
                    </div>
                    {(fii.name || fii.broker) && (
                      <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        {[fii.name, fii.broker].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                  <p className="mt-4 text-2xl font-semibold tabular-nums">{brl(holdingValue(fii))}</p>
                  <p className="mt-1 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                    {num(fii.quantity)} cotas · {brl(fii.current_price)} por cota
                    {` · ${fmtDate(fii.quoted_at) || "sem data"}`}
                  </p>
                  <div className="mt-3 space-y-1 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                    <p>{brl(holdingCost(fii))} aplicados · PM {brl(fii.average_price)}</p>
                    <p className={resultTone(holdingChange(fii))}>
                      Variação {brl(holdingChange(fii))} ({pct(holdingChangePct(fii))}%)
                    </p>
                    <p>Proventos recebidos {brl(paidByFii.get(tickerKey(fii.ticker)) ?? 0)}</p>
                  </div>
                  <div className="mt-4 flex flex-wrap justify-end gap-1 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                    <Button variant="ghost" onClick={() => openEditFii(fii)}>Editar</Button>
                    <Button variant="danger" onClick={() => deleteFii(fii)}>Excluir</Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          <div>
            <h2 className="text-lg font-semibold">Proventos</h2>
            {notice && dividends.length > 0 && (
              <p className="mt-1 text-sm tabular-nums text-neutral-500 dark:text-neutral-400">{notice}</p>
            )}
            <div className="mt-3">
              <TableCard>
                <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-800/50 dark:text-neutral-400">
                  <tr>
                    <th className="px-4 py-3 text-left">Pagamento</th>
                    <th className="px-4 py-3 text-left">FII</th>
                    <th className="px-4 py-3 text-right">Recebido</th>
                    {editable && <th className="px-4 py-3" />}
                  </tr>
                </thead>
                <tbody>
                  {dividends.map(({ id, ticker, date, amount, typed: record }) => (
                    <tr key={id} className="border-t border-neutral-100 dark:border-neutral-800">
                      <td className="px-4 py-2 tabular-nums">{fmtDate(date)}</td>
                      <td data-cell="main" className="px-4 py-2 font-medium">
                        {ticker}
                        {record && <span className="block text-xs font-normal text-neutral-500 dark:text-neutral-400">Digitado</span>}
                        {!registered.has(ticker) && <span className={`block text-xs font-normal ${WARN}`}>FII não cadastrado</span>}
                      </td>
                      <td data-cell="value" className="px-4 py-2 text-right tabular-nums">{brl(amount)}</td>
                      {editable && (
                        <td data-cell={record && "actions"} className="whitespace-nowrap px-4 py-2 text-right">
                          {record && (
                            <>
                              <Button variant="ghost" onClick={() => openEditDividend(record)}>Editar</Button>
                              <Button variant="danger" onClick={() => deleteDividend(record, ticker)}>Excluir</Button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {dividends.length === 0 && (
                    <EmptyRow columns={columns} message={notice || "Nenhum provento no extrato."}>
                      {importButton}
                    </EmptyRow>
                  )}
                </tbody>
              </TableCard>
            </div>
          </div>
        </>
      )}

      {pricesOpen && <FundPrices fiis={fiis} onClose={() => setPricesOpen(false)} />}

      {fiiOpen && (
        <Modal title={editingFii ? "Editar FII" : "Novo FII"} busy={saving.saving} onClose={() => setFiiOpen(false)}>
          <form onSubmit={saveFii} className="space-y-4">
            <Field label="Ticker">
              <Input required maxLength={12} placeholder="Ex.: ABCD11" value={fiiForm.ticker}
                onChange={(e) => setFiiForm({ ...fiiForm, ticker: e.target.value.toUpperCase() })} />
            </Field>
            <Field label="Nome" optional>
              <Input maxLength={100} value={fiiForm.name}
                onChange={(e) => setFiiForm({ ...fiiForm, name: e.target.value })} />
            </Field>
            <Field label="Corretora" optional>
              <Input list="fii-brokers" maxLength={100} value={fiiForm.broker}
                onChange={(e) => setFiiForm({ ...fiiForm, broker: e.target.value })} />
            </Field>
            <datalist id="fii-brokers">
              {brokers.map((broker) => <option key={broker} value={broker} />)}
            </datalist>
            <Field label="Quantidade de cotas">
              <Input required type="number" min={1} step={1} value={fiiForm.quantity}
                onChange={(e) => setFiiForm({ ...fiiForm, quantity: e.target.value })} />
            </Field>
            <Field label="Preço médio (R$)">
              <MoneyInput required value={fiiForm.average_price}
                onChange={(n) => setFiiForm({ ...fiiForm, average_price: n === null ? "" : String(n) })} />
            </Field>
            <Field label="Cotação atual (R$)">
              <MoneyInput required value={fiiForm.current_price}
                onChange={(n) => setFiiForm({
                  ...fiiForm,
                  current_price: n === null ? "" : String(n),
                  ...(editingFii && !dayPicked && { quoted_at: priceDay(editingFii, n, today) }),
                })} />
            </Field>
            <Field label="Data da cotação" optional>
              <Input type="date" value={fiiForm.quoted_at}
                onChange={(e) => {
                  setDayPicked(true);
                  setFiiForm({ ...fiiForm, quoted_at: e.target.value });
                }} />
            </Field>
            <Field label="Observação" optional>
              <Input maxLength={500} value={fiiForm.notes}
                onChange={(e) => setFiiForm({ ...fiiForm, notes: e.target.value })} />
            </Field>
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setFiiOpen(false)} />
          </form>
        </Modal>
      )}

      {editingDividend && (
        <Modal title="Editar provento" busy={saving.saving} onClose={() => setEditingDividend(null)}>
          <form onSubmit={saveDividend} className="space-y-4">
            <Field label="FII">
              <Select required value={dividendForm.fii}
                onChange={(e) => setDividendForm({ ...dividendForm, fii: e.target.value })}>
                {fiis.map((fii) => <option key={fii.id} value={fii.id}>{fii.ticker}</option>)}
              </Select>
            </Field>
            <Field label="Data do pagamento">
              <Input required type="date" value={dividendForm.payment_date}
                onChange={(e) => setDividendForm({ ...dividendForm, payment_date: e.target.value })} />
            </Field>
            <Field label="Valor recebido (R$)">
              <MoneyInput required value={dividendForm.amount}
                onChange={(n) => setDividendForm({ ...dividendForm, amount: n === null ? "" : String(n) })} />
            </Field>
            <Field label="Observação" optional>
              <Input maxLength={500} value={dividendForm.notes}
                onChange={(e) => setDividendForm({ ...dividendForm, notes: e.target.value })} />
            </Field>
            <FormActions saving={saving.saving} error={saving.error} onCancel={() => setEditingDividend(null)} />
          </form>
        </Modal>
      )}
    </div>
  );
}
