import { failureText } from "./errors";

// Asked before every delete, naming what goes: "Excluir Internet de 05/10/2026?"
export const confirmDelete = (item: string) => window.confirm(`Excluir ${item}?`);

// The backend answers 400 when another record requires the one being deleted.
export const deleteError = (error: unknown) =>
  (error as { status?: number }).status === 400
    ? "Em uso. Desative em vez de excluir."
    : failureText("Não foi possível excluir.", error);
