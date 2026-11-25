"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  PlayCircle,
  LoaderCircle,
  Lock,
  Clock,
  Archive,
  ShieldAlert,
} from "lucide-react";
import {
  isSpiritualGiftsMilestone,
  SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE,
} from "@/lib/journey/spiritual-gifts-milestone";

type MilestoneActionButtonsProps = {
  personJourneyId: string;
  milestoneId: string;
  milestoneName: string;
  internalKey?: string;
  completionType?: string;
  status: "completed" | "current" | "pending" | "skipped" | "blocked";
  canManage: boolean;
  hasOpenNextStep?: boolean;
  isArchived?: boolean;
};

export function MilestoneActionButtons({
  personJourneyId,
  milestoneId,
  milestoneName,
  internalKey,
  completionType,
  status,
  canManage,
  hasOpenNextStep = false,
  isArchived = false,
}: MilestoneActionButtonsProps) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();
  const [optimisticStatus, setOptimisticStatus] = useState(status);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showGiftsInfo, setShowGiftsInfo] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    setOptimisticStatus(status);
  }, [status]);

  const isBusy = isSubmitting || isRefreshing;

  // REGRA CRÍTICA P0: O marco Teste de Dons / Descoberta do Chamado não possui controles manuais de início/conclusão
  const isGiftsMilestone =
    completionType === "spiritual_gifts_test" ||
    isSpiritualGiftsMilestone({
      internalKey,
      completionType,
      displayName: milestoneName,
    });

  async function handleStart() {
    if (isGiftsMilestone) {
      setErrorMessage(SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE);
      return;
    }
    if (inFlightRef.current || isBusy) return;
    const confirmed = window.confirm(`Deseja iniciar a etapa “${milestoneName}”?`);
    if (!confirmed) return;

    inFlightRef.current = true;
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/journey/milestones/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personJourneyId, milestoneId }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || "Não foi possível iniciar a etapa.");
      }

      setOptimisticStatus("current");
      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      console.error("Erro ao iniciar etapa:", err);
      setErrorMessage(err instanceof Error ? err.message : "Erro ao iniciar etapa.");
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleComplete() {
    if (isGiftsMilestone) {
      setErrorMessage(SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE);
      return;
    }
    if (inFlightRef.current || isBusy) return;
    if (hasOpenNextStep) {
      setErrorMessage(
        "Conclua ou cancele o próximo passo aberto desta etapa antes de concluí-la.",
      );
      return;
    }

    const confirmed = window.confirm(`Confirma a conclusão da etapa “${milestoneName}”?`);
    if (!confirmed) return;

    inFlightRef.current = true;
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/journey/milestones/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personJourneyId, milestoneId }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail =
          typeof data.errorDetail === "string" &&
          data.errorDetail.trim().length > 0 &&
          !(typeof data.message === "string" && data.message.includes(data.errorDetail))
            ? ` (${data.errorDetail})`
            : "";
        throw new Error(
          `${data.message || "Não foi possível concluir a etapa."}${detail}`,
        );
      }

      setOptimisticStatus("completed");
      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      console.error("Erro ao concluir etapa:", err);
      setErrorMessage(err instanceof Error ? err.message : "Erro ao concluir etapa.");
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="w-full flex flex-col items-center justify-center">
      {/* 1. Marco Arquivado (Histórico) */}
      {isArchived ? (
        <div
          className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-gray-50 border border-gray-200 text-gray-500 text-[10px] font-medium tracking-tight shadow-xs select-none"
          title="Etapa arquivada da jornada ativa (histórico mantido)"
        >
          <Archive className="h-3 w-3 mr-1 shrink-0 text-gray-400" />
          <span className="truncate">Arquivada</span>
        </div>
      ) : optimisticStatus === "completed" || status === "completed" ? (
        /* 2. Marco Concluído (manual ou automático via Teste de Dons) */
        <div
          className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold tracking-tight shadow-xs select-none"
          title={
            isGiftsMilestone
              ? "Concluída automaticamente ao finalizar o Teste de Dons Espirituais"
              : "Etapa ministerial concluída com sucesso"
          }
        >
          <CheckCircle2 className="h-3 w-3 mr-1 shrink-0 text-emerald-600" />
          <span className="truncate">Concluído</span>
        </div>
      ) : isGiftsMilestone ? (
        /* 3. Marco de Teste de Dons / Descoberta do Chamado (Regra P0) */
        <div className="w-full flex flex-col items-center">
          <button
            type="button"
            onClick={() => setShowGiftsInfo((prev) => !prev)}
            className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-purple-50 border border-purple-200 text-purple-700 hover:bg-purple-100/80 transition-colors text-[10px] font-bold tracking-tight shadow-xs select-none cursor-pointer"
            title={SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE}
          >
            <Lock className="h-3 w-3 mr-1 shrink-0 text-purple-600" />
            <span className="truncate">Via Teste Oficial</span>
          </button>
          {(showGiftsInfo || optimisticStatus === "current") && (
            <div className="mt-1.5 w-full rounded-lg border border-purple-200 bg-purple-50/90 p-2 text-center text-[10px] leading-tight text-purple-900">
              <p className="font-semibold">
                {SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE}
              </p>
              <Link
                href="/teste-de-dons"
                className="mt-1 inline-block font-extrabold text-purple-800 underline underline-offset-2 hover:text-purple-950"
              >
                Abrir Teste de Dons
              </Link>
            </div>
          )}
        </div>
      ) : optimisticStatus === "current" ? (
        /* 4. Marco Atual (Em Andamento) */
        canManage ? (
          <button
            type="button"
            onClick={handleComplete}
            disabled={isBusy}
            className="w-full h-8 px-2 flex items-center justify-center rounded-lg border border-[#C4A35A] bg-white text-[#8B7139] hover:bg-[#C4A35A] hover:text-white transition-colors text-[10px] font-bold shadow-xs disabled:opacity-50 select-none cursor-pointer"
            title="Clique para confirmar a conclusão desta etapa"
          >
            {isBusy ? (
              <LoaderCircle className="h-3 w-3 animate-spin mr-1 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3 w-3 mr-1 shrink-0" />
            )}
            <span className="truncate">{isBusy ? "Concluindo..." : "Concluir etapa"}</span>
          </button>
        ) : (
          <div
            className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold tracking-tight shadow-xs select-none"
            title="Etapa em andamento"
          >
            <span className="h-2 w-2 rounded-full bg-[#C4A35A] mr-1.5 shrink-0 animate-pulse" />
            <span className="truncate">Em andamento</span>
          </div>
        )
      ) : optimisticStatus === "pending" ? (
        /* 5. Marco Pendente */
        canManage ? (
          <button
            type="button"
            onClick={handleStart}
            disabled={isBusy}
            className="w-full h-8 px-2 flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#122B4A]/70 hover:bg-[#122B4A] hover:text-white transition-colors text-[10px] font-bold shadow-xs disabled:opacity-50 select-none cursor-pointer"
            title="Clique para iniciar o acompanhamento desta etapa"
          >
            {isBusy ? (
              <LoaderCircle className="h-3 w-3 animate-spin mr-1 shrink-0" />
            ) : (
              <PlayCircle className="h-3 w-3 mr-1 shrink-0" />
            )}
            <span className="truncate">{isBusy ? "Iniciando..." : "Iniciar etapa"}</span>
          </button>
        ) : (
          <div
            className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-gray-50 border border-gray-200 text-gray-500 text-[10px] font-medium tracking-tight shadow-xs select-none"
            title="Etapa ainda não iniciada"
          >
            <Clock className="h-3 w-3 mr-1 shrink-0 text-gray-400" />
            <span className="truncate">Ainda não iniciado</span>
          </div>
        )
      ) : optimisticStatus === "blocked" ? (
        /* 6. Marco Bloqueado */
        <div
          className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-red-50 border border-red-200 text-red-600 text-[10px] font-medium tracking-tight shadow-xs select-none"
          title="Etapa bloqueada por pré-requisitos pendentes"
        >
          <ShieldAlert className="h-3 w-3 mr-1 shrink-0 text-red-500" />
          <span className="truncate">Bloqueado</span>
        </div>
      ) : (
        /* 7. Marco Dispensado / Outros */
        <div className="w-full h-8 px-2 flex items-center justify-center rounded-lg bg-gray-50 border border-gray-200 text-gray-400 text-[10px] font-medium tracking-tight shadow-xs select-none">
          <span className="truncate">Dispensado</span>
        </div>
      )}

      {errorMessage && (
        <p
          title={errorMessage}
          className="mt-1 text-[9px] font-medium text-red-600 max-w-[130px] text-center leading-tight break-words"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
