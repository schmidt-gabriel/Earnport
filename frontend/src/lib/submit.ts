import { failureText } from "./errors";

type Shown = { saving: boolean; error: string };

// The rules of useSubmit, without React: one action at a time, as a second click comes
// before the button is disabled; it is free again whatever the outcome, and a failure is said.
// `failure` says what was not possible or gets it from the error. Resolves to whether
// the action went through.
export function submitter(show: (shown: Shown) => void) {
  let running = false;
  return async (action: () => Promise<unknown>, failure: string | ((error: unknown) => string)) => {
    if (running) return false;
    running = true;
    show({ saving: true, error: "" });
    let error = "";
    try {
      await action();
      return true;
    } catch (e) {
      error = typeof failure === "string" ? failureText(failure, e) : failure(e);
      return false;
    } finally {
      running = false;
      show({ saving: false, error });
    }
  };
}

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

// An id as PocketBase makes them.
export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(15)), (n) => ID_CHARS[n % ID_CHARS.length]).join("");

type Fields = Record<string, unknown>;

// Creates a record. One that carries its own id was maybe stored before, by a save whose
// answer was lost: it then takes what is in the form now, and never a second record.
export async function createOnce<T>(
  records: { create: (data: Fields) => Promise<T>; update: (id: string, data: Fields) => Promise<T> },
  data: Fields,
) {
  try {
    return await records.create(data);
  } catch (error) {
    // It may name another field that has to be unique, and not the id.
    const refused = (error as { response?: { data?: Record<string, { code?: string }> } } | null)?.response?.data ?? {};
    const { id, ...fields } = data;
    if (typeof id !== "string" || !Object.values(refused).some((f) => f?.code === "validation_not_unique")) throw error;
    try {
      return await records.update(id, fields);
    } catch (e) {
      throw (e as { status?: number }).status === 404 ? error : e; // it was another record after all
    }
  }
}
