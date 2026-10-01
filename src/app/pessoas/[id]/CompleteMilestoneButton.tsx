"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, LoaderCircle, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/Button";

type CompleteMilestoneButtonProps = {
  personJourneyId: string;
  milestoneId: string;
  milestoneName: string;
  hasOpenNextStep: boolean;
  canManage: boolean;
};

type CompleteMilestoneResponse = {
  personJourneyId: string;
  personId: string;
  completedMilestoneId: string;
  completedMilestoneName: string;
  nextMilestoneId: string | null;
  nextMilestoneName: string | null;
  progressPercent: number;
  journeyCompleted: boolean;
  completed: boolean;
};

export function CompleteMilestoneButton({
  personJourneyId,
  milestoneId,
  milestoneName,
  hasOpenNextStep,
  canManage,
}: CompleteMilestoneButtonProps) {
  const router = useRouter();

  const [isSubmitting, setIsSubmitting] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleComplete() {
    const confirmed = window.confirm(
      `Confirma a conclusão da etapa “${milestoneName}”?`,
    );

    if (!confirmed) {
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/journey/milestones/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personJourneyId,
          milestoneId,
        }),
      });

      const contentType = response.headers.get("content-type") || "";
      const isJson = contentType.includes("application/json");

      if (!response.ok) {
        if (isJson) {
          const errorResult = (await response.json()) as { message?: string };
          throw new Error(
            errorResult.message || "Não foi possível concluir a etapa. Tente novamente."
          );
        }

        if (response.status === 404) {
          throw new Error("Não foi possível localizar o serviço de conclusão da etapa. Tente novamente.");
        }

        if (response.status === 401 || response.status === 403) {
          throw new Error("Sua sessão não permite concluir esta etapa.");
        }

        if (response.status >= 500) {
          throw new Error("Não foi possível concluir a etapa neste momento.");
        }

        throw new Error("Não foi possível concluir a etapa. Tente novamente.");
      }

      if (!isJson) {
        throw new Error("Não foi possível concluir a etapa. Tente novamente.");
      }

      const result = (await response.json()) as CompleteMilestoneResponse;

      if (!("completed" in result)) {
        throw new Error("Não foi possível concluir a etapa.");
      }

      if (result.journeyCompleted) {
        window.alert(
          `A etapa “${result.completedMilestoneName}” foi concluída e a jornada foi finalizada.`,
        );
      } else {
        window.alert(
          `A etapa “${result.completedMilestoneName}” foi concluída. A próxima etapa é “${result.nextMilestoneName ?? "não definida"}”.`,
        );
      }

      router.refresh();
    } catch (error: unknown) {
      console.error("Erro ao concluir etapa da jornada:", error);

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível concluir a etapa.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!canManage) {
    return (
      <div className="rounded-2xl border border-[#122B4A]/10 bg-[#F6F2E9] p-5">
        <div className="flex items-start gap-3">
          <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

          <div>
            <p className="font-black text-[#0B1D36]">Conclusão protegida</p>

            <p className="mt-1 text-sm leading-6 text-[#122B4A]/60">
              Somente proprietários, administradores e pastores podem concluir
              uma etapa.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (hasOpenNextStep) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <p className="font-black text-amber-950">
          Existe um próximo passo aberto
        </p>

        <p className="mt-2 text-sm leading-6 text-amber-900/75">
          Conclua ou cancele a ação atual antes de finalizar esta etapa da
          jornada.
        </p>
      </div>
    );
  }

  return (
    <div>
      <Button
        type="button"
        fullWidth
        size="lg"
        disabled={isSubmitting}
        onClick={() => void handleComplete()}
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="h-5 w-5 animate-spin" />
            Concluindo etapa...
          </>
        ) : (
          <>
            <CircleCheck className="h-5 w-5" />
            Concluir etapa atual
          </>
        )}
      </Button>

      <p className="mt-3 text-xs leading-5 text-[#122B4A]/50">
        A próxima etapa será iniciada automaticamente e a mudança ficará
        registrada na linha do tempo.
      </p>

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
}
