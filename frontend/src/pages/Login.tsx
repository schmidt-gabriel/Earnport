import { useEffect, useState } from "react";
import { loginError } from "../lib/errors";
import { pb } from "../lib/pb";
import { clearNotice, sessionNotice } from "../lib/useSession";
import { useSubmit } from "../lib/useSubmit";
import { Button, Card, ErrorText, Field, Input } from "../components/ui";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { saving, error, run } = useSubmit();
  // The page left behind named the tab.
  useEffect(() => {
    document.title = "Earnport";
  }, []);

  // Single-user app: the PocketBase superuser (created on first run at
  // :8090/_/) is also the app login. App notices the new session.
  function submit(e: React.FormEvent) {
    e.preventDefault();
    clearNotice();
    run(() => pb.collection("_superusers").authWithPassword(email, password), loginError);
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-neutral-100 p-4 dark:bg-neutral-950">
      <Card className="w-full max-w-sm">
        <form onSubmit={submit} className="space-y-5 p-8">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
              Earnport
            </h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Finanças do CNPJ e do CPF. <br /> Entre para continuar.
            </p>
          </div>

          {sessionNotice() && (
            <p role="status" className="text-sm text-neutral-700 dark:text-neutral-300">{sessionNotice()}</p>
          )}

          <Field label="Email">
            <Input
              type="email"
              required
              autoComplete="username"
              placeholder="voce@exemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>

          <Field label="Senha">
            <Input
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <ErrorText>{error}</ErrorText>

          <Button type="submit" className="w-full py-2.5" disabled={saving}>
            {saving ? "Entrando..." : "Entrar"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
