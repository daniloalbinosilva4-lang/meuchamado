"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  CheckSquare,
  CircleAlert,
  LoaderCircle,
  Lock,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { isSpiritualGiftsMilestone } from "@/lib/journey/spiritual-gifts-milestone";
import { createPerson } from "../actions";
import type { CreatePersonMilestoneOption } from "../CreatePersonModal";

type NewPersonFormClientProps = {
  churchName: string;
  smallGroupTerm: string;
  journeyMilestones: CreatePersonMilestoneOption[];
};

function isLockedSpiritualGiftsMilestone(
  milestone: CreatePersonMilestoneOption,
): boolean {
  return isSpiritualGiftsMilestone({
    internalKey: milestone.internalKey,
    completionType: milestone.completionType,
    displayName: milestone.name,
  });
}

export function NewPersonFormClient({
  churchName,
  smallGroupTerm,
  journeyMilestones,
}: NewPersonFormClientProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const [startJourney, setStartJourney] = useState(false);
  const [selectedMilestoneIds, setSelectedMilestoneIds] = useState<string[]>([]);
  const [submitMode, setSubmitMode] = useState<"profile" | "another">(
    "profile",
  );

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
    setErrorMessage(null);
    setCreatedBanner(null);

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
      if (result?.error || !result?.person) {
        setErrorMessage(result?.error || "Não foi possível cadastrar a pessoa.");
        return;
      }

      if (submitMode === "another") {
        form.reset();
        setStartJourney(false);
        setSelectedMilestoneIds([]);
        setCreatedBanner({
          id: result.person.id,
          name: result.person.full_name,
        });
        router.refresh();
      } else {
        router.push(`/pessoas/${result.person.id}`);
        router.refresh();
      }
    } catch {
      setErrorMessage("Erro ao cadastrar pessoa. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
          {churchName}
        </p>
        <h2 className="mt-1 text-2xl font-black text-[#0B1D36]">
          Novo cadastro de membro, visitante ou participante
        </h2>
        <p className="mt-1.5 text-sm text-[#122B4A]/70">
          Registre os dados iniciais para começar o cuidado próximo, vínculos em{" "}
          {smallGroupTerm} e trilha ministerial.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-800"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {createdBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              <strong>{createdBanner.name}</strong> cadastrado(a) com sucesso!
            </span>
          </div>
          <Link
            href={`/pessoas/${createdBanner.id}`}
            className="text-xs font-extrabold text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
          >
            Abrir Perfil 360°
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            htmlFor="full_name"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            Nome Completo *
          </label>
          <input
            id="full_name"
            name="full_name"
            type="text"
            required
            maxLength={150}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="Ex: Maria da Silva"
          />
        </div>

        <div>
          <label
            htmlFor="preferred_name"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            Nome Preferido
          </label>
          <input
            id="preferred_name"
            name="preferred_name"
            type="text"
            maxLength={100}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="Como prefere ser chamada"
          />
        </div>

        <div>
          <label
            htmlFor="situation"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            Situação Cadastral
          </label>
          <select
            id="situation"
            name="situation"
            defaultValue="active"
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
          >
            <option value="active">Ativa</option>
            <option value="visitor">Visitante</option>
            <option value="member">Membro</option>
            <option value="inactive">Inativa</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            E-mail
          </label>
          <input
            id="email"
            name="email"
            type="email"
            maxLength={255}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="exemplo@email.com"
          />
        </div>

        <div>
          <label
            htmlFor="phone"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            Telefone / WhatsApp
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            maxLength={30}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="(11) 99999-9999"
          />
        </div>

        <div>
          <label
            htmlFor="city"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            Cidade
          </label>
          <input
            id="city"
            name="city"
            type="text"
            maxLength={100}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="Ex: Mogi das Cruzes"
          />
        </div>

        <div>
          <label
            htmlFor="state"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70"
          >
            Estado (UF)
          </label>
          <input
            id="state"
            name="state"
            type="text"
            maxLength={2}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm uppercase text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="SP"
          />
        </div>
      </div>

      {/* Inicialização da Jornada Ministerial no Cadastro (inclusive para membros antigos) */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <label className="flex cursor-pointer items-start gap-3">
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
            <span className="flex items-center gap-1.5 text-sm font-extrabold text-[#0B1D36]">
              <CheckSquare className="h-4 w-4 text-[#9B7C39]" />
              Já iniciar Jornada Ministerial no cadastro
            </span>
            <p className="mt-0.5 text-xs text-[#122B4A]/70">
              Para membros antigos, você já pode marcar abaixo múltiplas etapas concluídas de uma só vez. Caso a igreja ainda esteja com a trilha zerada, a jornada padrão será inicializada automaticamente.
            </p>
          </div>
        </label>

        {startJourney && journeyMilestones.length > 0 && (
          <div className="mt-4 border-t border-slate-200 pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0B1D36]">
                Etapas já concluídas ({selectedMilestoneIds.length})
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedMilestoneIds(eligibleIds)}
                  className="text-xs font-bold text-[#0B1D36] hover:underline"
                >
                  Selecionar todas elegíveis
                </button>
                {selectedMilestoneIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedMilestoneIds([])}
                    className="text-xs font-semibold text-[#122B4A]/60 hover:text-[#122B4A]"
                  >
                    Limpar
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {journeyMilestones.map((milestone) => {
                const locked = isLockedSpiritualGiftsMilestone(milestone);
                const checked = selectedMilestoneIds.includes(milestone.id);

                return (
                  <label
                    key={milestone.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      locked
                        ? "cursor-not-allowed border-purple-200 bg-purple-50/70 text-purple-900/75"
                        : checked
                          ? "cursor-pointer border-emerald-300 bg-emerald-50 text-[#0B1D36]"
                          : "cursor-pointer border-slate-200 bg-white text-[#0B1D36]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={locked || isSubmitting}
                        checked={!locked && checked}
                        onChange={() => {
                          if (!locked) toggleMilestone(milestone.id);
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:cursor-not-allowed"
                      />
                      <span className="truncate font-bold">{milestone.name}</span>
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

            <div className="mt-3 flex items-start gap-2 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2 text-[11px] leading-4 text-purple-900">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-700" />
              <span>
                <strong>Regra do Teste de Dons:</strong> o Teste de Dons não pode ser concluído manualmente e é atualizado apenas quando a pessoa finaliza o questionário oficial.
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/painel"
          className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-[#0B1D36] transition hover:bg-slate-50"
        >
          Cancelar
        </Link>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Button
            type="submit"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => setSubmitMode("another")}
          >
            Salvar e cadastrar outra
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isSubmitting}
            onClick={() => setSubmitMode("profile")}
            className="gap-2"
          >
            {isSubmitting ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            Salvar e abrir Perfil 360°
          </Button>
        </div>
      </div>
    </form>
  );
}
