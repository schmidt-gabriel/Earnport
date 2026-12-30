// How long to wait for an answer: enough for a record on a bad connection, and more for
// what goes through a whole statement or database, or sends notices. PocketBase itself
// gives up an answer after 5 minutes.
export const answerTimeout = (path: string) =>
  /^\/api\/(import|export|account|card|maintenance)\//.test(path) ? 5 * 60_000 : 30_000;

// When to renew the login, which lasts 24 hours from the last time: now and then while in
// use, and when the app comes back to the front, not on every switch of window.
const EVERY = 10 * 60_000;
const ON_RETURN = 60_000;

export const refreshDue = (last: number, now: number, returned: boolean) => now - last >= (returned ? ON_RETURN : EVERY);

// Whether an answer 401 ends the session: only for the token in use, as an older request
// may be answered after a new login.
export const endsSession = (status: number, sent: string | undefined, current: string) =>
  status === 401 && !!current && sent === current;
