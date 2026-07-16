"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  LoaderCircle,
  ShieldCheck,
  UserRoundCheck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

type LeaderOption = {
  membershipId: string;
  personId: string;
  name: string;
  role: string;
};

type ResponsibleLeaderManagerProps = {
  personJourneyId: string;
  currentResponsiblePersonId:
    | string
    | null;
  currentResponsibleMembershipId:
    | string
    | null;
  currentResponsibleName: string;
  leaders: LeaderOption[];
  canManage: boolean;
};

type AssignResponsibleResponse = {
  personJourneyId: string;
  personId: string;
  previousResponsiblePersonId:
    | string
    | null;
  responsiblePersonId:
    | string
    | null;
  responsibleName: string | null;
  assignmentCleared: boolean;
  assigned: boolean;
};

function getRoleLabel(role: string): string {
  const labels: Record<string, string> = {
    owner: "Proprietário",
    administrator: "Administrador",
    pastor: "Pastor",
    leader: "Líder",
    discipler: "Discipulador",
    cell_leader: "Líder de Life",
  };

  return labels[role] ?? role;
}

export function ResponsibleLeaderManager({
  personJourneyId,
  currentResponsiblePersonId,
  currentResponsibleMembershipId,
  currentResponsibleName,
  leaders,
  canManage,
}: ResponsibleLeaderManagerProps) {
  const router = useRouter();

  const [selectedMembershipId, setSelectedMembershipId] =
    useState(
      currentResponsibleMembershipId ?? "",
    );

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);

  const [successMessage, setSuccessMessage] =
    useState<string | null>(null);

  const selectedLeader = useMemo(
    () =>
      leaders.find(
        (leader) =>
          leader.membershipId ===
          selectedMembershipId,
      ) ?? null,
    [leaders, selectedMembershipId],
  );

  const selectedPersonId =
    selectedLeader?.personId ?? null;

  const hasChanged =
    selectedPersonId !==
    currentResponsiblePersonId;

  async function handleSave() {
    if (!hasChanged) {
      return;
    }

    const confirmationMessage =
      selectedLeader
        ? `Definir ${selectedLeader.name} como responsável por esta jornada?`
        : "Remover o responsável atual desta jornada?";

    if (
      !window.confirm(
        confirmationMessage,
      )
    ) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch(
        "/api/journey/responsible",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            personJourneyId,
            membershipId:
              selectedMembershipId ||
              null,
          }),
        },
      );

      const result =
        (await response.json()) as
          | AssignResponsibleResponse
          | { message?: string };

      if (
        !response.ok ||
        !("assigned" in result)
      ) {
        throw new Error(
          "message" in result &&
            result.message
            ? result.message
            : "Não foi possível definir o responsável.",
        );
      }

      setSuccessMessage(
        result.assignmentCleared
          ? "O responsável foi removido."
          : `${result.responsibleName} foi definido como responsável.`,
      );

      router.refresh();
    } catch (error: unknown) {
      console.error(
        "Erro ao definir responsável:",
        error,
      );

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível definir o responsável.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!canManage) {
    return (
      <div className="rounded-2xl border border-[#122B4A]/10 bg-[#F6F2E9] p-5">
        <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45">
          Líder responsável
        </p>

        <p className="mt-2 font-black text-[#0B1D36]">
          {currentResponsibleName}
        </p>

        <p className="mt-2 text-xs leading-5 text-[#122B4A]/55">
          Somente proprietários,
          administradores e pastores podem
          alterar esta atribuição.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#122B4A]/10 bg-[#F6F2E9] p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#122B4A] text-white">
          <UserRoundCheck className="h-5 w-5" />
        </div>

        <div>
          <p className="font-black text-[#0B1D36]">
            Líder responsável
          </p>

          <p className="mt-1 text-sm leading-6 text-[#122B4A]/60">
            Escolha quem acompanhará esta
            pessoa durante a Jornada.
          </p>
        </div>
      </div>

      <label
        htmlFor="responsibleLeader"
        className="mt-5 block text-xs font-extrabold uppercase tracking-[0.13em] text-[#122B4A]/45"
      >
        Responsável
      </label>

      <select
        id="responsibleLeader"
        value={selectedMembershipId}
        onChange={(event) => {
          setSelectedMembershipId(
            event.target.value,
          );
          setErrorMessage(null);
          setSuccessMessage(null);
        }}
        className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
      >
        <option value="">
          Não definido
        </option>

        {leaders.map((leader) => (
          <option
            key={leader.membershipId}
            value={leader.membershipId}
          >
            {leader.name} —{" "}
            {getRoleLabel(leader.role)}
          </option>
        ))}
      </select>

      {leaders.length === 0 && (
        <p className="mt-3 text-xs leading-5 text-amber-800">
          Nenhum usuário interno está
          vinculado a um cadastro de pessoa.
        </p>
      )}

      <Button
        type="button"
        fullWidth
        disabled={
          isSubmitting ||
          !hasChanged
        }
        onClick={() =>
          void handleSave()
        }
        className="mt-4"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="h-5 w-5 animate-spin" />
            Salvando responsável...
          </>
        ) : (
          <>
            <UserRoundCheck className="h-5 w-5" />
            Salvar responsável
          </>
        )}
      </Button>

      <div className="mt-4 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#FFFCF7] px-4 py-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

        <p className="text-xs leading-5 text-[#122B4A]/60">
          Toda troca ficará registrada na
          linha do tempo da Jornada.
        </p>
      </div>

      {successMessage && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {successMessage}
        </div>
      )}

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
