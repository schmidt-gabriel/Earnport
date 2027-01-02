import { useCallback, useState } from "react";
import { newId, submitter } from "./submit";

// Every write goes through this: a save, a delete, an import (the rules are in
// submit.ts). `saving` is for the button and `error` for an ErrorText beside it.
// `recordId` is the id a form creates its record with, so that saving again after an
// answer that never came does not make a second one. `reset`, when a form opens, picks another.
export function useSubmit() {
  const [{ saving, error }, show] = useState({ saving: false, error: "" });
  const [run] = useState(() => submitter(show));
  const [recordId, setRecordId] = useState(newId);

  const setError = useCallback((text: string) => show((shown) => ({ ...shown, error: text })), []);
  function reset() {
    setError("");
    setRecordId(newId());
  }

  return { saving, error, setError, run, recordId, reset };
}
