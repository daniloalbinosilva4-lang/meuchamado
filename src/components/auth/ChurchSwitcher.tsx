"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { EligibleChurch } from "@/lib/auth/require-current-church-context";

type ChurchSwitcherProps = {
  currentChurchId: string;
  currentChurchName: string;
  availableChurches: EligibleChurch[];
  className?: string;
};

const roleLabels: Record<string, string> = {
  owner: "Proprietário",
  administrator: "Administrador",
  pastor: "Pastor",
  leader: "Líder",
  member: "Membro",
};

export function ChurchSwitcher({
  currentChurchId,
  currentChurchName,
  availableChurches,
  className = "",
}: ChurchSwitcherProps) {
  const [selectedChurchId, setSelectedChurchId] = useState(currentChurchId);
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (availableChurches.length <= 1) {
    return (
      <div className={`inline-flex items-center gap-1.5 ${className}`}>
        <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9B7C39]">
          {currentChurchName}
        </p>
      </div>
    );
  }

  async function handleChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const nextChurchId = event.target.value;
    if (nextChurchId === currentChurchId) return;

    setSelectedChurchId(nextChurchId);
    setIsPending(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/auth/select-church", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ churchId: nextChurchId }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(
          errorData?.error || "Não foi possível selecionar esta igreja.",
        );
      }

      // Navegação com carregamento completo para /central-pastoral
      // evitando manter em memória dados ou UUIDs da igreja anterior
      window.location.href = "/central-pastoral";
    } catch (error) {
      setIsPending(false);
      setSelectedChurchId(currentChurchId);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Erro ao trocar de igreja. Tente novamente.",
      );
    }
  }

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor="church-session-switcher"
          className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#9B7C39]"
        >
          Igreja:
        </label>
        <div className="relative inline-flex items-center">
          <select
            id="church-session-switcher"
            aria-label="Selecionar igreja ativa na sessão"
            value={selectedChurchId}
            onChange={handleChange}
            disabled={isPending}
            className="rounded-lg border border-[#C4A35A]/40 bg-[#FFFCF7] py-1.5 pl-3 pr-8 text-xs font-bold text-[#0B1D36] shadow-sm transition hover:border-[#9B7C39] focus:border-[#9B7C39] focus:outline-none focus:ring-2 focus:ring-[#9B7C39]/30 disabled:opacity-50"
          >
            {availableChurches.map((church) => {
              const label = roleLabels[church.role] ?? church.role;
              return (
                <option key={church.id} value={church.id}>
                  {church.name} ({label})
                </option>
              );
            })}
          </select>
          {isPending && (
            <LoaderCircle className="absolute right-2.5 h-3.5 w-3.5 animate-spin text-[#9B7C39]" />
          )}
        </div>
      </div>
      {errorMessage && (
        <p className="text-xs font-semibold text-rose-600" role="alert">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
