// The period picked on the CPF page on screen, or last seen before Config. Each page
// opens on its own default, except when coming back from Config: any other page in
// between forgets it. In memory, so a load does too. No React.
let kept = { page: "", period: "" };

export const pickedOn = (page: string) => (kept.page === page ? kept.period : "");

export function keepPicked(page: string, period: string) {
  kept = { page, period };
}

// A page outside Config is on screen.
export function visitPage(page: string) {
  if (kept.page !== page) kept = { page, period: "" };
}
