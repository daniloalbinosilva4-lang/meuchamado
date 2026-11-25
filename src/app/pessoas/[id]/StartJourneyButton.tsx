"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  CheckSquare,
  LoaderCircle,
  Lock,
  Route,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";
import { isSpiritualGiftsMilestone } from "@/lib/journey/spiritual-gifts-milestone";

export type StartJourneyMilestoneOption = {
  id: string;
  name: string;
  internalKey: string;
  completionType?: string | null;
};

type StartJourneyButtonProps = {
  personId: string;
  personName?: string;
  variant?: "primary" | "outline" | "compact";
  fullWidth?: boolean;
  className?: string;
  milestones?: StartJourneyMilestoneOption[];
  smallGroupTerm?: string | null;
};

function isLockedSpiritualGiftsOption(m: StartJourneyMilestoneOption): boolean {
  return isSpiritualGiftsMilestone({
    internalKey: m.internalKey,
    completionType: m.completionType,
    displayName: m.name,
  });
}

export function StartJourneyButton({
  personId,
  personName,
  variant = "primary",
  fullWidth = false,
  className = "",
  milestones = [],
  smallGroupTerm,
}: StartJourneyButtonProps) {
  const router = useRouter();
  const [isMounted, setIsMounted] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mode, setMode] = useState<"beginner" | "veteran">("beginner");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        setIsModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isModalOpen, isSubmitting]);

  const groupTerm = normalizeSmallGroupTerm(smallGroupTerm);
  const eligibleIds = milestones
    .filter((m) => !isLockedSpiritualGiftsOption(m))
    .map((m) => m.id);

  function toggleMilestone(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function handleOpen() {
    setErrorMessage(null);
    setMode("beginner");
    setSelectedIds([]);
    setIsModalOpen(true);
  }

  async function handleConfirmStart() {
    setErrorMessage(null);
    setIsSubmitting(true);

    const completedMilestoneIds = mode === "veteran" ? selectedIds : [];

    try {
      const response = await fetch("/api/journey/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personId,
          completedMilestoneIds,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Não foi possível iniciar a jornada neste momento.",
        );
      }

      setIsModalOpen(false);
      router.refresh();
    } catch (err) {
      console.error("[StartJourneyButton] Erro ao iniciar jornada:", err);
      setErrorMessage(
        err instanceof Error ? err.message : "Falha ao iniciar jornada.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      {variant === "compact" ? (
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg bg-[#C4A35A] px-3 py-1.5 text-xs font-bold text-[#0B1D36] transition hover:bg-[#D5BC82] disabled:opacity-50 ${className}`}
          >
            {isSubmitting ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Route className="h-3.5 w-3.5" />
            )}
            Iniciar Jornada
          </button>
          {errorMessage && (
            <p className="text-[10px] text-red-600 font-medium">{errorMessage}</p>
          )}
        </div>
      ) : (
        <div className={`flex flex-col gap-2 ${fullWidth ? "w-full" : ""}`}>
          <Button
            type="button"
            variant={variant === "outline" ? "outline" : "primary"}
            fullWidth={fullWidth}
            disabled={isSubmitting}
            onClick={handleOpen}
            className={`!gap-2 font-black shadow-sm ${className}`}
          >
            {isSubmitting ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Route className="h-4 w-4 text-[#C4A35A]" />
            )}
            Iniciar Jornada Ministerial
          </Button>

          {errorMessage && !isModalOpen && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
              {errorMessage}
            </div>
          )}
        </div>
      )}

      {isMounted &&
        isModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="start-journey-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSubmitting) {
                setIsModalOpen(false);
              }
            }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
          >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl max-h-[90vh] overflow-y-auto text-left">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
                  Trilha Ministerial
                </p>
                <h2
                  id="start-journey-modal-title"
                  className="mt-1 text-lg font-black text-[#0B1D36]"
                >
                  Iniciar Jornada {personName ? `de ${personName}` : "da Pessoa"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar modal"
                onClick={() => setIsModalOpen(false)}
                className="rounded-full p-1.5 text-[#122B4A]/45 hover:bg-slate-100 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-4 text-xs leading-5 text-[#122B4A]/70">
              Escolha se a pessoa está começando agora (ex.: Integração, {groupTerm}, Batismo) ou se já caminha na igreja e possui etapas anteriores concluídas.
            </p>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode("beginner")}
                className={`rounded-xl border p-3.5 text-left transition ${
                  mode === "beginner"
                    ? "border-[#0B1D36] bg-slate-50 ring-2 ring-[#0B1D36]/10"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <p className="text-xs font-black text-[#0B1D36]">
                  Iniciar do começo
                </p>
                <p className="mt-1 text-[11px] leading-4 text-[#122B4A]/65">
                  Ideal para visitantes, novas decisões ou quem inicia a caminhada agora.
                </p>
              </button>

              <button
                type="button"
                disabled={milestones.length === 0}
                onClick={() => setMode("veteran")}
                className={`rounded-xl border p-3.5 text-left transition disabled:opacity-50 ${
                  mode === "veteran"
                    ? "border-[#0B1D36] bg-slate-50 ring-2 ring-[#0B1D36]/10"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <p className="flex items-center gap-1.5 text-xs font-black text-[#0B1D36]">
                  <CheckSquare className="h-3.5 w-3.5 text-[#9B7C39]" />
                  Membro antigo
                </p>
                <p className="mt-1 text-[11px] leading-4 text-[#122B4A]/65">
                  Selecione várias etapas já concluídas de uma só vez.
                </p>
              </button>
            </div>

            {mode === "veteran" && milestones.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                  <span className="text-xs font-extrabold text-[#0B1D36]">
                    Etapas já concluídas ({selectedIds.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(eligibleIds)}
                      className="text-[11px] font-bold text-[#0B1D36] underline-offset-2 hover:underline"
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

                <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                  {milestones.map((milestone) => {
                    const isLockedGifts = isLockedSpiritualGiftsOption(milestone);
                    const checked = selectedIds.includes(milestone.id);

                    return (
                      <label
                        key={milestone.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${
                          isLockedGifts
                            ? "cursor-not-allowed border-purple-200 bg-purple-50/70 text-purple-900/75"
                            : checked
                              ? "cursor-pointer border-emerald-300 bg-emerald-50 text-[#0B1D36]"
                              : "cursor-pointer border-slate-200 bg-white text-[#0B1D36] hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={isLockedGifts || isSubmitting}
                            checked={!isLockedGifts && checked}
                            onChange={() => {
                              if (!isLockedGifts) toggleMilestone(milestone.id);
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:cursor-not-allowed"
                          />
                          <span className="font-bold truncate">{milestone.name}</span>
                        </div>

                        {isLockedGifts && (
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
                    <strong>Regra do Teste de Dons:</strong> a etapa de Teste de Dons só pode ser concluída automaticamente quando o membro responder ao questionário oficial.
                  </span>
                </div>
              </div>
            )}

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
                onClick={() => setIsModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={isSubmitting}
                onClick={() => void handleConfirmStart()}
              >
                {isSubmitting ? (
                  <>
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                    Iniciando...
                  </>
                ) : mode === "veteran" && selectedIds.length > 0 ? (
                  `Iniciar com ${selectedIds.length} concluída(s)`
                ) : (
                  "Confirmar início"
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
