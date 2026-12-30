import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pb } from "./pb";
import { endsSession, refreshDue } from "./session";

let lastRefresh = 0;
let changing = 0;

// A dead token answers any request for records with 401 (backend/internal/api/session.go).
pb.afterSend = (response: Response, data: unknown, options?: { headers?: Record<string, string> }) => {
  if (!changing && endsSession(response.status, options?.headers?.Authorization, pb.authStore.token)) pb.authStore.clear();
  return data;
};

// Changing the login kills the old token a moment before the new one arrives, and what
// is refused in between says nothing.
export async function whileChangingLogin<T>(change: () => Promise<T>) {
  changing += 1;
  try {
    return await change();
  } finally {
    changing -= 1;
  }
}

let notice = "";

// Goes to Login, which says why.
export function endSession(why: string) {
  notice = why;
  pb.authStore.clear();
}

export const sessionNotice = () => notice;
export const clearNotice = () => (notice = "");

async function refresh() {
  const { token } = pb.authStore;
  lastRefresh = Date.now();
  try {
    const next = await pb.send("/api/collections/_superusers/auth-refresh", { method: "POST", requestKey: null });
    // Not through authRefresh(), which would sign in again who left meanwhile.
    // An answer cut short, as by leaving the page, comes as an empty one.
    if (next.token && pb.authStore.token === token) pb.authStore.save(next.token, next.record);
  } catch {
    // Refused, `afterSend` has ended the session; without an answer it goes on.
    lastRefresh = 0;
  }
}

// Whether there is a session, kept alive while the app is open. The SDK tells the other
// tabs of a login or a logout, through localStorage.
export function useSession() {
  const client = useQueryClient();
  const [valid, setValid] = useState(pb.authStore.isValid);

  useEffect(() => {
    const check = (returned: boolean) => {
      setValid(pb.authStore.isValid);
      if (pb.authStore.isValid && !document.hidden && refreshDue(lastRefresh, Date.now(), returned)) refresh();
    };
    const onReturn = () => check(true);
    onReturn();
    const unsubscribe = pb.authStore.onChange(() => setValid(pb.authStore.isValid));
    const timer = window.setInterval(() => check(false), 60_000);
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  // Nothing loaded outlives the session.
  useEffect(() => {
    if (!valid) client.clear();
  }, [valid, client]);

  return valid;
}
