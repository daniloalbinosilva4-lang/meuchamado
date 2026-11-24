import React from "react";
import { Calendar, Clock, AlertTriangle, CheckCircle, XCircle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { ScaleWithAssignments } from "@/types/scale";

interface ScaleCardProps {
  scale: ScaleWithAssignments;
}

const statusBadge: Record<string, { label: string; className: string }> = {
  draft: { label: "Rascunho", className: "bg-gray-100 text-gray-700" },
  published: { label: "Publicada", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "Cancelada", className: "bg-red-100 text-red-800" },
};

export function ScaleCard({ scale }: ScaleCardProps) {
  const badge = statusBadge[scale.status] ?? statusBadge.draft;

  return (
    <Card className="flex flex-col justify-between p-5 border-[#122B4A]/10 transition-all hover:shadow-md">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#8B7139]">
              {scale.ministry_name ?? "Ministério"}
            </span>
            <h3 className="text-lg font-black text-[#0B1D36] mt-0.5">{scale.title}</h3>
          </div>
          <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${badge.className}`}>
            {badge.label}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#122B4A]/60">
          <span className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            {scale.date}
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            {scale.start_time} {scale.end_time ? `às ${scale.end_time}` : ""}
          </span>
        </div>

        {/* LISTA DE VOLUNTÁRIOS */}
        <div className="mt-4 pt-3 border-t border-[#122B4A]/10">
          <p className="text-xs font-bold uppercase tracking-wider text-[#122B4A]/50 mb-2">
            Voluntários Escalados ({scale.assignments.length})
          </p>
          <div className="space-y-1.5">
            {scale.assignments.map((assignment) => (
              <div
                key={assignment.id}
                className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-[#FFFCF7] border border-[#122B4A]/5"
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#0B1D36]">
                    {assignment.person_name ?? "Voluntário"}
                  </span>
                  <span className="text-[#122B4A]/50">({assignment.role})</span>
                </div>
                <div>
                  {assignment.status === "confirmed" && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                      <CheckCircle className="h-3 w-3" /> Confirmado
                    </span>
                  )}
                  {assignment.status === "declined" && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700">
                      <XCircle className="h-3 w-3" /> Recusou
                    </span>
                  )}
                  {assignment.status === "pending" && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                      <Clock className="h-3 w-3" /> Pendente
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-5 pt-3 border-t border-[#122B4A]/10 flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
          <AlertTriangle className="h-3.5 w-3.5" />
          Módulo em preparação
        </span>
        <span className="text-[#122B4A]/50 font-semibold">
          Sem persistência remota
        </span>
      </div>
    </Card>
  );
}
