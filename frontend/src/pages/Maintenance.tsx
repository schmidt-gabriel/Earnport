import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pb } from "../lib/pb";
import { useSubmit } from "../lib/useSubmit";
import { Button, Card, ErrorText } from "../components/ui";

// Manual trigger for the background routines that also run on the daily cron
// (06:00) and at startup. Handy to post auto-debited service expenses right
// away instead of waiting for the schedule.
export default function Maintenance() {
  const qc = useQueryClient();
  const { saving: running, error, run } = useSubmit();
  const [msg, setMsg] = useState("");

  function runAutoRegister() {
    setMsg("");
    run(async () => {
      const data = await pb.send<{ created: number; paid: number; notified: number; checking: boolean }>(
        "/api/maintenance/auto-register",
        { method: "POST" },
      );
      // Refresh expenses so any newly posted/paid ones show up immediately.
      qc.invalidateQueries({ queryKey: ["expenses"] });
      const parts: string[] = [];
      if (data.created > 0) parts.push(`${data.created} despesa(s) lançada(s)`);
      if (data.paid > 0) parts.push(`${data.paid} pagamento(s) automático(s) quitado(s)`);
      if (data.notified > 0) parts.push(`${data.notified} aviso(s) de vencimento enviado(s)`);
      // It takes a while, so it goes on after the answer.
      if (data.checking) parts.push("conferência das pendências iniciada");
      setMsg(
        parts.length > 0
          ? `${parts.join(" · ")}.`
          : "Nada a fazer: nenhum pagamento automático vencido em aberto nem aviso pendente.",
      );
    }, "Não foi possível rodar a rotina.");
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        Rotinas automáticas rodam na inicialização e diariamente às 06:00. Use os
        botões abaixo para disparar manualmente quando quiser.
      </p>

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium text-neutral-900 dark:text-neutral-100">
            Pagamentos automáticos
          </p>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            Lança as despesas dos serviços marcados como automáticos, quita as despesas a
            pagar automáticas cujo vencimento já chegou e envia os avisos ao webhook:
            vencimentos dos investimentos e, uma vez por semana, o total de pendências.
          </p>
        </div>
        <Button onClick={runAutoRegister} disabled={running}>
          {running ? "Rodando…" : "Rodar agora"}
        </Button>
      </Card>

      {msg && <p className="text-sm text-emerald-600 dark:text-emerald-400">{msg}</p>}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
