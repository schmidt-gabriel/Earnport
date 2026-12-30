import { useState } from "react";
import { failureText, loginError } from "../lib/errors";
import { pb } from "../lib/pb";
import { useSubmit } from "../lib/useSubmit";
import { endSession, whileChangingLogin } from "../lib/useSession";
import { Button, Card, ErrorText, Field, Input, SaveStatus } from "../components/ui";

// Edits the single account (the PocketBase superuser, also the app login).
export default function Account() {
  const record = pb.authStore.record;
  const currentEmail = record?.email ?? "";

  const [email, setEmail] = useState(currentEmail);
  const [emailPassword, setEmailPassword] = useState("");
  const emailForm = useSubmit();
  const [emailSaved, setEmailSaved] = useState(false);

  const [oldPassword, setOldPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const passwordForm = useSubmit();
  const [passwordSaved, setPasswordSaved] = useState(false);

  // Asks for the current password, applies the change and signs in again, as both an
  // email and a password changed kill the token. Each step says what went wrong.
  async function change(form: ReturnType<typeof useSubmit>, current: string, data: Record<string, string>, failure: string, changed: string) {
    if (!record) return false;
    const users = pb.collection("_superusers");
    let checked = false;
    return form.run(
      () =>
        whileChangingLogin(async () => {
          await users.authWithPassword(record.email, current);
          checked = true;
          let lost: unknown;
          await users.update(record.id, data).catch((e) => {
            if (e.status === 400) throw e;
            // Maybe done all the same, which the new login tells: the answer was lost, or
            // the browser asked again by itself and the token was dead by then.
            lost = e;
          });
          try {
            await users.authWithPassword(data.email ?? record.email, data.password ?? current);
          } catch (e) {
            if (lost) throw lost;
            endSession(changed);
          }
        }),
      (e) => (checked ? failureText(failure, e) : loginError(e, "Senha atual incorreta.")),
    );
  }

  async function saveEmail(e: React.FormEvent) {
    e.preventDefault();
    setEmailSaved(false);
    if (!(await change(emailForm, emailPassword, { email }, "Não foi possível atualizar o email.", "Email alterado. Entre de novo com o novo email."))) return;
    setEmailPassword("");
    setEmailSaved(true);
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordSaved(false);
    if (password !== confirm) return passwordForm.setError("As senhas não conferem.");
    const data = { password, passwordConfirm: confirm };
    if (!(await change(passwordForm, oldPassword, data, "Não foi possível alterar a senha.", "Senha alterada. Entre de novo com a nova senha."))) return;
    setOldPassword("");
    setPassword("");
    setConfirm("");
    setPasswordSaved(true);
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="p-6">
        <form onSubmit={saveEmail} className="space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Email</h2>
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              Conta única (superusuário): vale para o app e para o admin do PocketBase.
            </p>
          </div>
          <Field label="Email">
            <Input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Senha atual">
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
            />
          </Field>
          <ErrorText>{emailForm.error}</ErrorText>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={email === currentEmail || emailForm.saving}>
              {emailForm.saving ? "Salvando..." : "Salvar email"}
            </Button>
            <SaveStatus status={emailSaved ? { ok: true, text: "Email atualizado." } : null} />
          </div>
        </form>
      </Card>

      <Card className="p-6">
        <form onSubmit={savePassword} className="space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">Senha</h2>
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              Mínimo de 10 caracteres. Você continua logado após a troca.
            </p>
          </div>
          <Field label="Senha atual">
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
            />
          </Field>
          <Field label="Nova senha">
            <Input
              type="password"
              required
              minLength={10}
              maxLength={71}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Confirmar nova senha">
            <Input
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          <ErrorText>{passwordForm.error}</ErrorText>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={passwordForm.saving}>
              {passwordForm.saving ? "Salvando..." : "Alterar senha"}
            </Button>
            <SaveStatus status={passwordSaved ? { ok: true, text: "Senha alterada." } : null} />
          </div>
        </form>
      </Card>

    </div>
  );
}
