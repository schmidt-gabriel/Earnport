import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pb } from "../lib/pb";
import { counted } from "../lib/numberFormat";
import { isUnreachable } from "../lib/errors";
import { RATES_FAILED } from "../lib/invest";
import { unsureReason } from "../lib/importFile";
import { useSubmit } from "../lib/useSubmit";
import { Button, Card, CardTitle, ErrorText } from "../components/ui";

interface RoutineResult {
  created: number;
  skipped: string[]; // automatic services without an amount
  paid: number;
  notified: number;
  checking: boolean; // what is pending
  bills: boolean; // the bills about to fall due are being checked
  failed: string[]; // steps
}

const FAILED: Record<string, string> = {
  register: "Não foi possível lançar todas as despesas dos serviços automáticos.",
  pay: "Não foi possível quitar todos os pagamentos automáticos.",
  maturity: "O webhook não recebeu os avisos de vencimento. Eles serão enviados de novo na próxima rotina.",
  bills: "Não foi possível iniciar a conferência das contas a vencer.",
  pending: "Não foi possível iniciar a conferência das pendências.",
};

interface RatesResult {
  off: boolean;
  updated: string[];
  failed: string[];
}

// Manual trigger for the background routines that also run on the daily cron
// (06:00) and at startup. Handy to post auto-debited service expenses right
// away instead of waiting for the schedule.
export default function Maintenance() {
  const qc = useQueryClient();
  const { saving: running, error, run } = useSubmit();
  const [msg, setMsg] = useState("");
  // What the routine itself could not do.
  const [problems, setProblems] = useState<string[]>([]);

  function runAutoRegister() {
    setMsg("");
    setProblems([]);
    run(async () => {
      const answer = await pb.send<RoutineResult>("/api/maintenance/auto-register", { method: "POST" });
      // A backend from before the steps were told apart sends neither list.
      const data: RoutineResult = { ...answer, skipped: answer.skipped ?? [], failed: answer.failed ?? [] };
      // Refresh expenses so any newly posted/paid ones show up immediately.
      qc.invalidateQueries({ queryKey: ["expenses"] });
      const parts: string[] = [];
      if (data.created > 0) parts.push(counted(data.created, "despesa lançada", "despesas lançadas"));
      if (data.paid > 0) parts.push(counted(data.paid, "pagamento automático quitado", "pagamentos automáticos quitados"));
      if (data.notified > 0) parts.push(counted(data.notified, "aviso de vencimento enviado", "avisos de vencimento enviados"));
      // These take a while, so they go on after the answer.
      if (data.bills) parts.push("conferência das contas a vencer iniciada");
      if (data.checking) parts.push("conferência das pendências iniciada");
      const problems = [
        ...data.skipped.map((name) => `${name}: serviço automático sem valor, nada foi lançado. Informe o valor em Vencimentos.`),
        ...data.failed.map((step) => FAILED[step]),
      ];
      setProblems(problems);
      if (parts.length > 0) setMsg(`${parts.join(" · ")}.`);
      else if (!problems.length) setMsg("Nada a fazer: nenhum pagamento automático vencido em aberto nem aviso pendente.");
    }, (e) => {
      if (isUnreachable(e)) qc.invalidateQueries({ queryKey: ["expenses"] });
      return unsureReason(e, "Não foi possível rodar a rotina.", "A rotina");
    });
  }

  function runRates() {
    setMsg("");
    setProblems([]);
    run(async () => {
      const { off, updated, failed } = await pb.send<RatesResult>("/api/invest/rates/update", { method: "POST" });
      qc.invalidateQueries({ queryKey: ["settings_invest"] });
      if (failed.length) setProblems([RATES_FAILED]);
      if (updated.length) setMsg(`${counted(updated.length, "taxa atualizada", "taxas atualizadas")}.`);
      else if (off) setMsg("Nada a fazer: as taxas são informadas em Config → Taxas.");
      else if (!failed.length) setMsg("Nada a fazer: as taxas já foram atualizadas hoje.");
    }, "Não foi possível atualizar as taxas.");
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        Rotinas automáticas rodam na inicialização e diariamente às 06:00. O botão
        roda na hora.
      </p>

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Pagamentos automáticos</CardTitle>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            Lança as despesas dos serviços marcados como automáticos, quita as despesas a
            pagar automáticas cujo vencimento já chegou e envia os avisos ao webhook:
            vencimentos dos investimentos, contas a vencer e, uma vez por semana, o total
            de pendências.
          </p>
        </div>
        <Button className="shrink-0" onClick={runAutoRegister} disabled={running}>
          {running ? "Rodando..." : "Rodar agora"}
        </Button>
      </Card>

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Taxas do Banco Central</CardTitle>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            Busca CDI, IPCA e Selic uma vez por dia. Dá para desligar em Config → Taxas.
          </p>
        </div>
        <Button className="shrink-0" onClick={runRates} disabled={running}>
          {running ? "Rodando..." : "Rodar agora"}
        </Button>
      </Card>

      {msg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{msg}</p>}
      {[...new Set([error, ...problems])].map((text) => (
        <ErrorText key={text}>{text}</ErrorText>
      ))}
    </div>
  );
}
