"use client";

import { useState } from "react";
import Link from "next/link";
import { HeartHandshake, LoaderCircle, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { assignCaregiverAction } from "@/app/cuidados/actions";

export interface ApprovedCaregiverOption {
  profileId: string;
  personId: string;
  fullName: string;
  supervisorName: string | null;
}

interface CaregiverAssignmentManagerProps {
  personId: string;
  currentCaregiverProfileId: string | null;
  currentCaregiverName: string | null;
  currentSupervisorName: string | null;
  approvedCaregivers: ApprovedCaregiverOption[];
  canManage: boolean;
}

export function CaregiverAssignmentManager({
  personId,
  currentCaregiverProfileId,
  currentCaregiverName,
  currentSupervisorName,
  approvedCaregivers,
  canManage,
}: CaregiverAssignmentManagerProps) {
  const [selectedProfileId, setSelectedProfileId] = useState(currentCaregiverProfileId ?? "");
  const [handoffNotes, setHandoffNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    setSuccessMsg(null);

    const fd = new FormData();
    fd.set("person_id", personId);
    fd.set("caregiver_profile_id", selectedProfileId);
    fd.set("handoff_notes", handoffNotes);

    try {
      const res = await assignCaregiverAction(fd);
      if (res?.error) {
        setError(res.error);
      } else {
        setSuccessMsg(
          res.cleared
            ? "Vínculo de cuidador encerrado."
            : "Cuidador de referência designado com sucesso.",
        );
        setHandoffNotes("");
      }
    } catch {
      setError("Erro ao atualizar cuidador de referência.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <details className="group rounded-xl bg-slate-50 p-4 border border-slate-200/80">
      <summary className="list-none cursor-pointer">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[9px] font-black uppercase tracking-[0.15em] text-[#122B4A]/45 flex items-center gap-1">
            <HeartHandshake className="h-3 w-3 text-[#9B7C39]" />
            Cuidador de Referência
          </p>
          {canManage && (
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#9B7C39] group-open:hidden">
              {currentCaregiverName ? "Substituir" : "Designar"}
            </span>
          )}
        </div>

        <div className="mt-2">
          <p className="font-black text-sm text-[#0B1D36] truncate">
            {currentCaregiverName ?? "Sem cuidador designado"}
          </p>
          <p className="text-[9px] uppercase font-bold text-[#122B4A]/45 truncate mt-0.5">
            {currentSupervisorName
              ? `Supervisor: ${currentSupervisorName}`
              : "Acompanhamento de acolhimento próximo"}
          </p>
        </div>
      </summary>

      {canManage && (
        <form onSubmit={handleSave} className="mt-3 pt-3 border-t border-[#122B4A]/10 space-y-2.5">
          {error && (
            <div className="flex items-start gap-1.5 rounded-lg bg-red-50 p-2 text-[11px] text-red-800 border border-red-200">
              <CircleAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="rounded-lg bg-emerald-50 p-2 text-[11px] font-bold text-emerald-800 border border-emerald-200">
              {successMsg}
            </div>
          )}

          {approvedCaregivers.length === 0 ? (
            <p className="text-[11px] text-[#122B4A]/65">
              Nenhum cuidador aprovado encontrado.{" "}
              <Link href="/cuidados" className="font-bold text-[#9B7C39] underline">
                Aprovar cuidador em Cuidados
              </Link>
              .
            </p>
          ) : (
            <>
              <select
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-[#122B4A]/20 bg-white text-[#0B1D36]"
              >
                <option value="">Sem cuidador (encerrar vínculo)</option>
                {approvedCaregivers
                  .filter((c) => c.personId !== personId)
                  .map((c) => (
                    <option key={c.profileId} value={c.profileId}>
                      {c.fullName}
                      {c.supervisorName ? ` (Sup: ${c.supervisorName})` : ""}
                    </option>
                  ))}
              </select>

              <input
                type="text"
                maxLength={500}
                value={handoffNotes}
                onChange={(e) => setHandoffNotes(e.target.value)}
                placeholder="Orientações operacionais (opcional)"
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-[#122B4A]/20 bg-white text-[#0B1D36]"
              />

              <div className="flex items-center justify-between gap-2">
                <Link href="/cuidados" className="text-[11px] font-bold text-[#9B7C39] hover:underline">
                  Gerir Cuidadores
                </Link>
                <Button type="submit" size="sm" disabled={isSaving}>
                  {isSaving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : "Salvar Cuidador"}
                </Button>
              </div>
            </>
          )}
        </form>
      )}
    </details>
  );
}
