import { useRef, useState } from "react";
import { failureText } from "./errors";

// Every write goes through this: a save, a delete, an import. One at a time, as a
// second click comes before React has disabled the button; `saving` is for that button
// and `error` for an ErrorText beside it. `failure` says what was not possible
// ("Não foi possível salvar a remessa.") or gets it from the error.
// It resolves to whether the action went through.
export function useSubmit() {
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>, failure: string | ((error: unknown) => string)) {
    if (running.current) return false;
    running.current = true;
    setSaving(true);
    setError("");
    try {
      await action();
      return true;
    } catch (e) {
      setError(typeof failure === "string" ? failureText(failure, e) : failure(e));
      return false;
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  return { saving, error, setError, run };
}
