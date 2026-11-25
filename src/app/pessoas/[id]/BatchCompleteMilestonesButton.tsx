"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckSquare,
  LoaderCircle,
  Lock,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  isSpiritualGiftsMilestone,
  SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE,
} from "@/lib/journey/spiritual-gifts-milestone";

export type BatchMilestoneItem = {
  id: string;
  name: string;
  internalKey: string;
  completionType?: string;
  status: string;
  isArchived?: boolean;
};

type BatchCompleteMilestonesButtonProps = {
  personJourneyId: string;
  personName: string;
  stages: BatchMilestoneItem[];
};

function isLockedSpiritualGifts(stage: BatchMilestoneItem): boolean {
  return isSpiritualGiftsMilestone({
    internalKey: stage.internalKey,
    completionType: stage.completionType,
    displayName: stage.name,
  });
}

export function BatchCompleteMilestonesButton({
  personJourneyId,
  personName,
  stages,
}: BatchCompleteMilestonesButtonProps) {
  const router = useRouter();
  const [isMounted, setIsMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isSubmitting]);

  const uncompletedActiveStages = stages.filter(
    (stage) => !stage.isArchived && stage.status !== "completed",
  );
  const eligibleStages = uncompletedActiveStages.filter(
    (stage) => !isLockedSpiritualGifts(stage),
  );

  if (eligibleStages.length === 0) {
    return null;
  }

  function toggleStage(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleConfirm() {
    if (selectedIds.length === 0) {
      setErrorMessage("Selecione ao menos uma etapa para registrar como concluída.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/journey/milestones/complete-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personJourneyId,
          milestoneIds: selectedIds,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Não foi possível registrar as etapas concluídas.",
        );
      }

      setIsOpen(false);
      setSelectedIds([]);
      router.refresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Erro ao registrar etapas concluídas.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErrorMessage(null);
          setSelectedIds([]);
          setIsOpen(true);
        }}
        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B1D36] transition hover:border-[#C4A35A] hover:bg-slate-50"
      >
        <CheckSquare className="h-3.5 w-3.5 text-[#9B7C39]" />
        Marcar etapas concluídas
      </button>

      {isMounted &&
        isOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-milestones-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmitting) {
                setIsOpen(false);
              }
            }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
          >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl max-h-[90vh] overflow-y-auto text-left">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                  Membro Antigo · Registro em Lote
                </p>
                <h2
                  id="batch-milestones-title"
                  className="mt-1 text-lg font-black text-[#0B1D36]"
                >
                  Marcar etapas já concluídas de {personName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar modal"
                onClick={() => setIsOpen(false)}
                className="rounded-full p-1.5 text-[#122B4A]/45 hover:bg-slate-100 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-4 text-xs leading-5 text-[#122B4A]/70">
              Selecione todas as etapas que esta pessoa já cumpriu anteriormente na igreja para atualizar a trilha sem precisar avançar uma por uma.
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <span className="text-xs font-extrabold text-[#0B1D36]">
                Etapas pendentes ({selectedIds.length} selecionadas)
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedIds(eligibleStages.map((s) => s.id))}
                  className="text-[11px] font-bold text-[#0B1D36] hover:underline"
                >
                  Selecionar todas elegíveis
                </button>
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="text-[11px] font-semibold text-[#122B4A]/60 hover:text-[#122B4A]"
                  >
                    Limpar
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-1">
              {uncompletedActiveStages.map((stage) => {
                const locked = isLockedSpiritualGifts(stage);
                const checked = selectedIds.includes(stage.id);

                return (
                  <label
                    key={stage.id}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
                      locked
                        ? "cursor-not-allowed border-purple-200 bg-purple-50/70 text-purple-900/75"
                        : checked
                          ? "cursor-pointer border-emerald-300 bg-emerald-50 text-[#0B1D36]"
                          : "cursor-pointer border-slate-200 bg-white text-[#0B1D36] hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        disabled={locked || isSubmitting}
                        checked={!locked && checked}
                        onChange={() => {
                          if (!locked) toggleStage(stage.id);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:cursor-not-allowed"
                      />
                      <span className="font-bold truncate">{stage.name}</span>
                    </div>

                    {locked && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                        <Lock className="h-3 w-3" />
                        Via Teste Oficial
                      </span>
                    )}
                  </label>
                );
              })}
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-[11px] leading-4 text-purple-900">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-700" />
              <span>
                <strong>Regra do Teste de Dons:</strong>{" "}
                {SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE}{" "}
                <Link
                  href="/teste-de-dons"
                  className="font-extrabold text-purple-800 underline underline-offset-2 hover:text-purple-950"
                >
                  Abrir Teste de Dons
                </Link>
              </span>
            </div>

            {errorMessage && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                {errorMessage}
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setIsOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={isSubmitting || selectedIds.length === 0}
                onClick={() => void handleConfirm()}
              >
                {isSubmitting ? (
                  <>
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  `Concluir ${selectedIds.length} etapa(s)`
                )}
              </Button>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
