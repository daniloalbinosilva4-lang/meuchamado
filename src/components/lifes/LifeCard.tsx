import React from "react";
import Link from "next/link";
import { Users, Clock, MapPin, Calendar, ArrowRight } from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { LifeWithSummary } from "@/types/life";

interface LifeCardProps {
  life: LifeWithSummary;
}

const weekdayLabels: Record<string, string> = {
  domingo: "Domingo",
  segunda: "Segunda-feira",
  terca: "Terça-feira",
  quarta: "Quarta-feira",
  quinta: "Quinta-feira",
  sexta: "Sexta-feira",
  sabado: "Sábado",
};

export function LifeCard({ life }: LifeCardProps) {
  return (
    <Card className="flex flex-col justify-between p-5 transition-all hover:shadow-md border-[#122B4A]/10 bg-white">
      <div>
        <div className="flex items-start justify-between gap-3">
          <Link
            href={`/lifes/${life.id}`}
            className="text-lg font-black text-[#0B1D36] truncate hover:text-[#8B7139] transition-colors"
          >
            {life.name}
          </Link>
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
              life.is_active
                ? "bg-emerald-100 text-emerald-800"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            {life.is_active ? "Ativa" : "Inativa"}
          </span>
        </div>

        <p className="mt-1 text-sm font-semibold text-[#8B7139]">
          {life.secondary_leader_name
            ? `Líderes: ${life.leader_name} & ${life.secondary_leader_name}`
            : `Líder: ${life.leader_name}`}
        </p>

        <div className="mt-4 space-y-1.5 text-xs text-[#122B4A]/60">
          <div className="flex items-center gap-2">
            <Calendar className="h-3.5 w-3.5" />
            <span>{weekdayLabels[life.weekday] || life.weekday}</span>
            {life.meeting_time && (
              <>
                <span>•</span>
                <Clock className="h-3.5 w-3.5" />
                <span>{life.meeting_time}</span>
              </>
            )}
          </div>

          {life.neighborhood && (
            <div className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5" />
              <span>{life.neighborhood}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Users className="h-3.5 w-3.5" />
            <span>
              {life.participants_count}{" "}
              {life.participants_count === 1 ? "participante" : "participantes"}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 pt-3 border-t border-[#122B4A]/10 flex items-center justify-between">
        <Link
          href={`/lifes/${life.id}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8B7139] hover:text-[#0B1D36] transition-colors group"
        >
          <span>Gerenciar participantes</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
    </Card>
  );
}
