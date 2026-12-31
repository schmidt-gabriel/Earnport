const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;

// No answer at all (0), or one of the proxy in place of the app's.
export const isUnreachable = (error: unknown) => [0, 502, 503, 504].includes(statusOf(error) ?? -1);

// The server understood the request and said no.
export const isRefused = (error: unknown) => {
  const status = statusOf(error) ?? 0;
  return status >= 400 && status < 500;
};

// "Não foi possível salvar a remessa.", and why when it was not the data.
export const failureText = (text: string, error: unknown) =>
  isUnreachable(error) ? `${text} Servidor sem resposta.` : text;

// The same for a change saved as one batch. A backend older than the app does not take
// batches (403), and the size of one has a limit.
export function batchFailure(text: string, error: unknown) {
  if (statusOf(error) === 403) return `${text} Atualize o servidor.`;
  const { requests } = (error as { response?: { data?: { requests?: { code?: unknown } } } } | null)?.response?.data ?? {};
  // The requests themselves come by position, without a code.
  return typeof requests?.code === "string" ? `${text} Registros demais no mês.` : failureText(text, error);
}

// Why the login, or the current password asked again in Config, was refused.
export function loginError(error: unknown, refused = "Credenciais inválidas.") {
  const status = statusOf(error);
  if (status === 429) return "Muitas tentativas. Espere um pouco.";
  if (status === 400 || status === 401 || status === 403) return refused;
  return failureText("Não foi possível entrar.", error);
}
