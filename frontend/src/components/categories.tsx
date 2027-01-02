import {
  BILLS,
  POWER,
  WATER,
  accountCategoryOf,
  accountCategoryOptions,
  accountRuleMap,
  directionOf,
  partyKey,
  partyOf,
  type AccountRule,
  type AccountTransaction,
} from "../lib/account";
import { categoryOf, categoryOptions, merchantKey, samePurchase, type CardRule, type CardTransaction } from "../lib/card";
import type { ProfitDistribution } from "../lib/types";
import { RECENT, useCollection } from "../lib/useCollection";
import { CategoryModal } from "./spending";

// "Corrigir categoria" as Conta and Cartão open it, and Pendências too.

/** Of an entry of the personal account. */
export function AccountCategory({ transaction: t, onClose }: { transaction: AccountTransaction; onClose: () => void }) {
  const transactions = useCollection<AccountTransaction>("account_transactions_invest", { sort: "date,position", staleTime: RECENT });
  const ruleRecords = useCollection<AccountRule>("account_rules_invest", { sort: "party", staleTime: RECENT });
  const profits = useCollection<ProfitDistribution>("profit_distributions", { sort: "month", staleTime: RECENT });
  const all = transactions.list.data ?? [];
  const allRules = ruleRecords.list.data ?? [];
  const rules = accountRuleMap(all, allRules, profits.list.data ?? []);

  const ruleOf = (t: AccountTransaction) => allRules.find((r) => r.party === partyKey(t));
  const usedCategories = (direction: "in" | "out") => [
    ...allRules.filter((r) => r.party.startsWith(`${direction}:`)).map((r) => r.category),
    ...all.filter((t) => directionOf(t) === direction).map((t) => t.category),
  ];

  async function setOwnCategory(t: AccountTransaction, category: string) {
    if ((t.category ?? "") !== category) await transactions.update.mutateAsync({ id: t.id, data: { category } });
  }

  async function saveCategory(t: AccountTransaction, category: string, onlyThis: boolean) {
    if (onlyThis) return setOwnCategory(t, category);
    const rule = ruleOf(t);
    if (rule) await ruleRecords.update.mutateAsync({ id: rule.id, data: { category } });
    else await ruleRecords.create.mutateAsync({ party: partyKey(t), category });
    // Its own correction would keep hiding the rule.
    await setOwnCategory(t, "");
  }

  async function resetCategory(t: AccountTransaction) {
    if (t.category) return setOwnCategory(t, "");
    const rule = ruleOf(t);
    if (rule) await ruleRecords.remove.mutateAsync(rule.id);
  }

  const direction = directionOf(t);
  return (
    <CategoryModal
      name={partyOf(t.description)}
      amount={t.amount}
      own={!!t.category}
      ownLabel="Só este lançamento"
      current={accountCategoryOf(t, rules)}
      categories={accountCategoryOptions(direction, usedCategories(direction))}
      corrected={!!t.category || !!ruleOf(t)}
      onSave={(category, onlyThis) => saveCategory(t, category, onlyThis)}
      onReset={() => resetCategory(t)}
      onClose={onClose}
    />
  );
}

/** Of a card purchase. */
export function PurchaseCategory({ purchase, onClose }: { purchase: CardTransaction; onClose: () => void }) {
  const transactions = useCollection<CardTransaction>("card_transactions_invest", { sort: "date,merchant", staleTime: RECENT });
  const ruleRecords = useCollection<CardRule>("card_rules_invest", { sort: "merchant", staleTime: RECENT });
  const allTransactions = transactions.list.data ?? [];
  const allRules = ruleRecords.list.data ?? [];
  const rules = new Map(allRules.map((r) => [r.merchant, r.category]));
  const ruleOf = (t: CardTransaction) => allRules.find((r) => r.merchant === merchantKey(t.merchant));

  // Writes the purchase's own category on every installment already imported.
  async function setOwnCategory(target: CardTransaction, category: string) {
    for (const t of allTransactions) {
      if (samePurchase(t, target) && (t.category ?? "") !== category) {
        await transactions.update.mutateAsync({ id: t.id, data: { category } });
      }
    }
  }

  async function saveCategory(t: CardTransaction, category: string, onlyThis: boolean) {
    if (onlyThis) return setOwnCategory(t, category);
    const rule = ruleOf(t);
    if (rule) await ruleRecords.update.mutateAsync({ id: rule.id, data: { category } });
    else await ruleRecords.create.mutateAsync({ merchant: merchantKey(t.merchant), category });
    // Its own correction would keep hiding the merchant's.
    await setOwnCategory(t, "");
  }

  // Undoes what is in effect: the purchase's own correction first, else the merchant's.
  async function resetCategory(t: CardTransaction) {
    if (t.category) return setOwnCategory(t, "");
    const rule = ruleOf(t);
    if (rule) await ruleRecords.remove.mutateAsync(rule.id);
  }

  return (
    <CategoryModal
      name={purchase.merchant}
      amount={purchase.amount}
      own={!!purchase.category}
      ownLabel="Só esta compra"
      current={categoryOf(purchase, rules)}
      categories={categoryOptions([WATER, POWER, BILLS, ...[...allRules, ...allTransactions].map((r) => r.category)])}
      corrected={!!purchase.category || !!ruleOf(purchase)}
      onSave={(category, onlyThis) => saveCategory(purchase, category, onlyThis)}
      onReset={() => resetCategory(purchase)}
      onClose={onClose}
    />
  );
}
