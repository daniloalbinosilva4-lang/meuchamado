"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { X, LoaderCircle, CircleAlert, UserPlus, CheckSquare, Lock, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { isSpiritualGiftsMilestone } from "@/lib/journey/spiritual-gifts-milestone";
import { createPerson } from "./actions";

export type CreatePersonMilestoneOption = {
  id: string;
  name: string;
  internalKey: string;
  completionType?: string | null;
};

type CreatePersonModalProps = {
  journeyMilestones?: CreatePersonMilestoneOption[];
};

function isLockedSpiritualGiftsMilestone(milestone: CreatePersonMilestoneOption): boolean {
  return isSpiritualGiftsMilestone({
    internalKey: milestone.internalKey,
    completionType: milestone.completionType,
    displayName: milestone.name,
  });
}

export function CreatePersonModal({ journeyMilestones = [] }: CreatePersonModalProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startJourney, setStartJourney] = useState(false);
  const [selectedMilestoneIds, setSelectedMilestoneIds] = useState<string[]>([]);

  const eligibleIds = journeyMilestones
    .filter((m) => !isLockedSpiritualGiftsMilestone(m))
    .map((m) => m.id);

  function toggleMilestone(id: string) {
    setSelectedMilestoneIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const form = e.currentTarget;
    const formData = new FormData(form);
    if (startJourney) {
      formData.set("start_journey", "true");
      formData.delete("completed_milestone_ids");
      for (const id of selectedMilestoneIds) {
        formData.append("completed_milestone_ids", id);
      }
    }

    try {
      const result = await createPerson(formData);
      if (result?.error) {
        setError(result.error);
      } else {
        setIsOpen(false);
        form.reset();
        setStartJourney(false);
        setSelectedMilestoneIds([]);
        router.refresh();
      }
    } catch {
      setError("Erro ao cadastrar pessoa.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button onClick={() => setIsOpen(true)} className="flex items-center gap-2">
        <UserPlus className="h-4 w-4" />
        Nova Pessoa
      </Button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-person-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h2 id="create-person-title" className="text-lg font-black text-[#0B1D36]">
                Cadastrar Nova Pessoa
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

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Nome Completo *
                </label>
                <input
                  name="full_name"
                  type="text"
                  required
                  maxLength={150}
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  placeholder="Ex: Maria da Silva"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Nome Preferido / Como prefere ser chamado
                </label>
                <input
                  name="preferred_name"
                  type="text"
                  maxLength={100}
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  placeholder="Ex: Maria"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    E-mail
                  </label>
                  <input
                    name="email"
                    type="email"
                    maxLength={255}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    placeholder="exemplo@email.com"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    name="phone"
                    type="tel"
                    maxLength={30}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    placeholder="(11) 99999-9999"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Situação Cadastral
                </label>
                <select
                  name="situation"
                  defaultValue="active"
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                >
                  <option value="active">Ativa</option>
                  <option value="visitor">Visitante</option>
                  <option value="member">Membro</option>
                  <option value="inactive">Inativa</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Cidade
                  </label>
                  <input
                    name="city"
                    type="text"
                    maxLength={100}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    placeholder="Ex: São Paulo"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Estado (UF)
                  </label>
                  <input
                    name="state"
                    type="text"
                    maxLength={2}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm uppercase text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    placeholder="SP"
                  />
                </div>
              </div>

              {journeyMilestones.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={startJourney}
                      disabled={isSubmitting}
                      onChange={(e) => {
                        setStartJourney(e.target.checked);
                        if (!e.target.checked) {
                          setSelectedMilestoneIds([]);
                        }
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B1D36] focus:ring-[#0B1D36]"
                    />
                    <div>
                      <span className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1D36]">
                        <CheckSquare className="h-3.5 w-3.5 text-[#9B7C39]" />
                        Já iniciar Jornada Ministerial (ideal para membros antigos)
                      </span>
                      <p className="mt-0.5 text-[11px] leading-4 text-[#122B4A]/65">
                        Permite marcar múltiplas etapas que a pessoa já concluiu na igreja em vez de avançar uma a uma.
                      </p>
                    </div>
                  </label>

                  {startJourney && (
                    <div className="mt-3 border-t border-slate-200 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <span className="text-[11px] font-bold text-[#0B1D36]">
                          Etapas já concluídas ({selectedMilestoneIds.length})
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedMilestoneIds(eligibleIds)}
                            className="text-[11px] font-bold text-[#0B1D36] hover:underline"
                          >
                            Selecionar todas elegíveis
                          </button>
                          {selectedMilestoneIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedMilestoneIds([])}
                              className="text-[11px] font-semibold text-[#122B4A]/60 hover:text-[#122B4A]"
                            >
                              Limpar
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                        {journeyMilestones.map((milestone) => {
                          const locked = isLockedSpiritualGiftsMilestone(milestone);
                          const checked = selectedMilestoneIds.includes(milestone.id);

                          return (
                            <label
                              key={milestone.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                locked
                                  ? "cursor-not-allowed border-purple-200 bg-purple-50/70 text-purple-900/75"
                                  : checked
                                    ? "cursor-pointer border-emerald-300 bg-emerald-50 text-[#0B1D36]"
                                    : "cursor-pointer border-slate-200 bg-white text-[#0B1D36]"
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  disabled={locked || isSubmitting}
                                  checked={!locked && checked}
                                  onChange={() => {
                                    if (!locked) toggleMilestone(milestone.id);
                                  }}
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:cursor-not-allowed"
                                />
                                <span className="font-semibold truncate">{milestone.name}</span>
                              </div>
                              {locked && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">
                                  <Lock className="h-2.5 w-2.5" />
                                  Via Teste Oficial
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>

                      <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-2 text-[10px] leading-4 text-purple-900">
                        <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-purple-700" />
                        <span>
                          A etapa de <strong>Teste de Dons</strong> não pode ser marcada manualmente e só é concluída ao realizar o teste oficial.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#122B4A]/10 mt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsOpen(false)}
                  disabled={isSubmitting}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    "Cadastrar Pessoa"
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
