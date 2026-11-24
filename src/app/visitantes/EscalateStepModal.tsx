"use client";

import { useState } from "react";
import { UserCheck, X, LoaderCircle, CircleAlert, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { getResponsibleRoleLabel } from "@/lib/caregivers/eligible-responsibles";
import { escalateWelcomeStepAction } from "./actions";
import type { ResponsibleCandidate } from "@/types/visitor";

interface EscalateStepModalProps {
  personId: string;
  personName: string;
  nextStepId: string;
  currentResponsibleId: string | null;
  isOverdue: boolean;
  candidates: ResponsibleCandidate[];
}

export function EscalateStepModal({
  personId,
  personName,
  nextStepId,
  currentResponsibleId,
  isOverdue,
  candidates,
}: EscalateStepModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedResponsible, setSelectedResponsible] = useState<string>(
    currentResponsibleId || candidates[0]?.personId || "",
  );

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedResponsible) {
      setError("Selecione um líder responsável válido.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    formData.set("next_step_id", nextStepId);
    formData.set("person_id", personId);
    formData.set("responsible_person_id", selectedResponsible);

    try {
      const res = await escalateWelcomeStepAction(formData);
      if (res?.error) {
        setError(res.error);
      } else {
        setIsOpen(false);
      }
    } catch {
      setError("Erro ao atribuir/escalar responsável.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          setSelectedResponsible(currentResponsibleId || candidates[0]?.personId || "");
          setIsOpen(true);
        }}
        className={`flex items-center gap-1 text-xs ${
          !currentResponsibleId || isOverdue
            ? "border-amber-300 bg-amber-50/70 text-amber-900 hover:bg-amber-100"
            : ""
        }`}
      >
        {isOverdue ? (
          <ArrowUpRight className="h-3.5 w-3.5 text-red-600" />
        ) : (
          <UserCheck className="h-3.5 w-3.5" />
        )}
        {!currentResponsibleId
          ? "Atribuir Responsável"
          : isOverdue
            ? "Escalar SLA"
            : "Trocar Responsável"}
      </Button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`escalate-modal-title-${nextStepId}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h2
                id={`escalate-modal-title-${nextStepId}`}
                className="text-base font-black text-[#0B1D36]"
              >
                {isOverdue ? "Escalar Tarefa Vencida (SLA 24h)" : "Atribuir / Reatribuir Responsável"}
              </h2>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-2 text-xs text-[#122B4A]/65">
              Visitante: <strong>{personName}</strong>. O histórico de escalonamento ficará auditável nos metadados da tarefa.
            </p>

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Líder / Cuidador Responsável *
                </label>
                {candidates.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-3 border border-amber-200">
                    Nenhum líder interno ou cuidador aprovado vinculado encontrado nesta igreja.
                  </p>
                ) : (
                  <select
                    name="responsible_person_id"
                    value={selectedResponsible}
                    onChange={(e) => setSelectedResponsible(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                  >
                    {candidates.map((c) => (
                      <option key={c.personId} value={c.personId}>
                        {c.fullName} ({getResponsibleRoleLabel(c.role)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Motivo / Orientação (Opcional)
                </label>
                <textarea
                  name="reason"
                  rows={2}
                  maxLength={500}
                  defaultValue={isOverdue ? "SLA de 24h excedido; escalonado para liderança." : ""}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:outline-none resize-none"
                  placeholder="Ex: Redirecionado para o líder do Life mais próximo."
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsOpen(false)}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || candidates.length === 0}
                  className="w-full sm:w-auto"
                >
                  {isSubmitting ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    "Confirmar Atribuição"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
