// How a total stands against a limit, in the same words on every page that shows it. Pure.
import { brlTick } from "./labels";
import { currency } from "./numberFormat";

export const isOver = (total: number, limit: number) => Math.round(total * 100) > Math.round(limit * 100);

export const limitNote = (total: number, limit: number) => {
  const left = `${currency(Math.abs(limit - total), "R$", true)}`;
  return isOver(total, limit) ? `${left} acima de ${brlTick(limit)}` : `faltam ${left} para ${brlTick(limit)}`;
};
