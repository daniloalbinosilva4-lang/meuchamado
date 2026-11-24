import React from "react";
import { AlertCircle } from "lucide-react";
import type { ScheduleConflict } from "@/types/scale";

interface ScaleConflictAlertProps {
  conflicts: ScheduleConflict[];
}

export function ScaleConflictAlert({ conflicts }: ScaleConflictAlertProps) {
  if (conflicts.length === 0) return null;

  return (
    <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900 mb-6">
      <div className="flex items-start gap-3">
        <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-600" />
        <div>
          <h4 className="font-black text-sm">Conflitos de Escala Detectados ({conflicts.length})</h4>
          <p className="mt-0.5 text-xs text-red-800">
            Alguns voluntários foram escalados para múltiplos ministérios na mesma data ou horário:
          </p>

          <div className="mt-3 space-y-2">
            {conflicts.map((conflict, idx) => (
              <div key={idx} className="rounded-xl bg-white/80 p-2.5 text-xs border border-red-200">
                <span className="font-bold text-red-950">{conflict.person_name}</span> — data {conflict.date}:
                <ul className="mt-1 list-disc list-inside space-y-0.5 text-red-900">
                  {conflict.scales.map((s, sIdx) => (
                    <li key={sIdx}>
                      {s.ministry_name} ({s.start_time}{s.end_time ? ` - ${s.end_time}` : ""})
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
