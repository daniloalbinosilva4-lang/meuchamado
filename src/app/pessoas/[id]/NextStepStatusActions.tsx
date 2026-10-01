"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CheckCircle2,
  LoaderCircle,
  PlayCircle,
  X,
  Map,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

type NextStepStatus = "pending" | "in_progress";

type NextStepStatusActionsProps = {
  nextStepId: string;
  personId: string;
  title: string;
  status: NextStepStatus;
  canManage: boolean;
  milestoneToComplete?: {
    personJourneyId: string;
    milestoneId: string;
    milestoneName: string;
  } | null;
};

type ChangeStatusResponse = {
  nextStepId: string;
  personId: string;
  previousStatus: string;
  newStatus: string;
  updated: boolean;
};

export function NextStepStatusActions({
  nextStepId,
  personId,
  title,
  status,
  canManage,
  milestoneToComplete,
}: NextStepStatusActionsProps) {
  const router = useRouter();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [cancellationReason, setCancellationReason] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function completeActionAndOptionallyJourney(advanceJourney: boolean) {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const payload: {
        nextStepId: string;
        targetStatus: string;
        cancellationReason: string | null;
        personJourneyId?: string;
        milestoneId?: string;
      } = {
        nextStepId,
        targetStatus: "completed",
        cancellationReason: null,
      };

      if (advanceJourney && milestoneToComplete) {
        payload.personJourneyId = milestoneToComplete.personJourneyId;
        payload.milestoneId = milestoneToComplete.milestoneId;
      }

      const response = await fetch("/api/next-steps/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = (await response.json()) as ChangeStatusResponse | { message?: string };

      if (!response.ok || !("updated" in result)) {
        throw new Error(
          "message" in result && result.message
            ? result.message
            : "Não foi possível concluir a ação."
        );
      }

      setIsCompleting(false);
      router.refresh();
    } catch (error: unknown) {
      console.error("Erro ao concluir ação:", error);
      setErrorMessage(error instanceof Error ? error.message : "Não foi possível atualizar a ação.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function changeStatus(targetStatus: "in_progress" | "completed" | "cancelled") {
    if (targetStatus === "in_progress" && !window.confirm(`Deseja iniciar a ação “${title}”?`)) {
      return;
    }

    if (targetStatus === "completed") {
      setErrorMessage(null);
      setIsCancelling(false);
      setIsCompleting(true);
      return;
    }

    if (targetStatus === "cancelled" && cancellationReason.trim().length < 5) {
      setErrorMessage("Informe uma justificativa para o cancelamento.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/next-steps/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nextStepId,
          targetStatus,
          cancellationReason: targetStatus === "cancelled" ? cancellationReason.trim() : null,
        }),
      });

      const result = (await response.json()) as ChangeStatusResponse | { message?: string };

      if (!response.ok || !("updated" in result)) {
        throw new Error(
          "message" in result && result.message ? result.message : "Não foi possível atualizar a ação."
        );
      }

      setIsCancelling(false);
      setCancellationReason("");
      router.refresh();
    } catch (error: unknown) {
      console.error("Erro ao atualizar próximo passo:", error);
      setErrorMessage(error instanceof Error ? error.message : "Não foi possível atualizar a ação.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!canManage) {
    return (
      <div className="mt-5 rounded-xl border border-[#122B4A]/10 bg-[#FFFCF7] px-4 py-3">
        <p className="text-xs leading-5 text-[#122B4A]/55">
          Somente proprietários, administradores e pastores podem alterar esta ação.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-5 border-t border-[#122B4A]/10 pt-5">
      {!isCancelling && !isCompleting && (
        <div className="grid gap-3">
          {status === "pending" && (
            <Button
              type="button"
              fullWidth
              disabled={isSubmitting}
              onClick={() => void changeStatus("in_progress")}
            >
              {isSubmitting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <PlayCircle className="h-5 w-5" />}
              Iniciar ação
            </Button>
          )}

          <Button
            type="button"
            fullWidth
            variant={status === "in_progress" ? "primary" : "outline"}
            disabled={isSubmitting}
            onClick={() => void changeStatus("completed")}
          >
            {isSubmitting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
            Marcar como concluída
          </Button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              setErrorMessage(null);
              setIsCompleting(false);
              setIsCancelling(true);
            }}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
          >
            <Ban className="h-4 w-4" />
            Cancelar ação
          </button>
        </div>
      )}

      {isCompleting && (
        <div className="rounded-2xl border border-[#122B4A]/20 bg-[#F6F2E9] p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-black text-[#0B1D36]">Concluir próxima ação</p>
              <p className="mt-1 text-xs leading-5 text-[#122B4A]/70">
                A ação foi realizada.{" "}
                {milestoneToComplete && (
                  <>Esta conclusão também representa o avanço da etapa <strong>{milestoneToComplete.milestoneName}</strong> na Jornada desta pessoa?</>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsCompleting(false);
                setErrorMessage(null);
              }}
              className="rounded-lg p-1 text-[#122B4A]/60 transition hover:bg-[#122B4A]/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-5 grid gap-3">
            {milestoneToComplete && (
              <Button
                type="button"
                fullWidth
                variant="primary"
                disabled={isSubmitting}
                onClick={() => void completeActionAndOptionallyJourney(true)}
              >
                {isSubmitting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <Map className="h-5 w-5" />}
                Concluir ação e avançar Jornada
              </Button>
            )}

            <Button
              type="button"
              fullWidth
              variant={milestoneToComplete ? "outline" : "primary"}
              disabled={isSubmitting}
              onClick={() => void completeActionAndOptionallyJourney(false)}
            >
              {isSubmitting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
              {milestoneToComplete ? "Concluir somente a ação" : "Confirmar conclusão"}
            </Button>
          </div>
        </div>
      )}

      {isCancelling && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-black text-red-900">Cancelar próximo passo</p>
              <p className="mt-1 text-xs leading-5 text-red-800/70">O motivo ficará registrado para auditoria.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsCancelling(false);
                setCancellationReason("");
                setErrorMessage(null);
              }}
              className="rounded-lg p-1 text-red-700 transition hover:bg-red-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <textarea
            value={cancellationReason}
            onChange={(e) => setCancellationReason(e.target.value)}
            maxLength={1000}
            rows={4}
            placeholder="Explique por que esta ação está sendo cancelada."
            className="mt-4 w-full resize-y rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-semibold leading-6 text-[#0B1D36] outline-none transition focus:border-red-400 focus:ring-2 focus:ring-red-200"
          />
          <Button
            type="button"
            fullWidth
            disabled={isSubmitting}
            onClick={() => void changeStatus("cancelled")}
            className="mt-4"
          >
            {isSubmitting ? <><LoaderCircle className="h-5 w-5 animate-spin" /> Cancelando...</> : <><Ban className="h-5 w-5" /> Confirmar cancelamento</>}
          </Button>
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {errorMessage}
        </div>
      )}
      <input type="hidden" name="personId" value={personId} />
    </div>
  );
}