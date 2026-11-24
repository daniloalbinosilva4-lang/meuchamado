import React from "react";
import { Calendar, Clock, MapPin, Users, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { calculateEventCapacity, type ChurchEvent, type EventRegistration } from "@/types/event";

interface EventCardProps {
  event: ChurchEvent;
  registrations?: EventRegistration[];
  isPersisted?: boolean;
}

export function EventCard({ event, registrations = [], isPersisted = false }: EventCardProps) {
  const capacity = calculateEventCapacity(event, registrations);

  return (
    <Card className="flex flex-col justify-between p-6 border-[#122B4A]/10 transition-all hover:shadow-md bg-white">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#9B7C39]">
              {event.is_published ? "Evento Publicado" : "Rascunho"}
            </span>
            <h3 className="text-xl font-black text-[#0B1D36] mt-1">{event.title}</h3>
          </div>
          {capacity.isFull && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
              Esgotado
            </span>
          )}
        </div>

        {event.description && (
          <p className="mt-3 text-sm text-[#122B4A]/70 leading-6 line-clamp-2">
            {event.description}
          </p>
        )}

        <div className="mt-4 space-y-2 text-xs font-semibold text-[#122B4A]/65">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[#9B7C39]" />
            <span>{event.event_date}</span>
          </div>

          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#9B7C39]" />
            <span>
              {event.start_time} {event.end_time ? `às ${event.end_time}` : ""}
            </span>
          </div>

          {event.location && (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#9B7C39]" />
              <span className="truncate">{event.location}</span>
            </div>
          )}
        </div>

        {event.requires_registration && (
          <div className="mt-5 border-t border-[#122B4A]/10 pt-4">
            <div className="flex items-center justify-between text-xs font-bold text-[#122B4A]/70 mb-1.5">
              <span className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" />
                Inscrições ({capacity.confirmedCount}
                {capacity.maxCapacity !== null ? `/${capacity.maxCapacity}` : ""})
              </span>
              <span>{capacity.occupancyPercent}%</span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-[#122B4A]/10">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  capacity.isFull ? "bg-red-500" : "bg-[#9B7C39]"
                }`}
                style={{ width: `${capacity.occupancyPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {!isPersisted ? (
        <div className="mt-6 pt-4 border-t border-[#122B4A]/10 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
            <AlertTriangle className="h-3.5 w-3.5" />
            Módulo em preparação
          </span>
          <span className="text-[#122B4A]/50 font-semibold">
            Aguardando migração DBA
          </span>
        </div>
      ) : (
        <div className="mt-6 pt-4 border-t border-[#122B4A]/10 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
            <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" />
            {event.requires_registration ? (capacity.isFull ? "Inscrições Encerradas" : "Inscrições Ativas") : "Entrada Livre"}
          </span>
          <span className="text-[#122B4A]/50 font-semibold">
            {capacity.totalRegistrations} {capacity.totalRegistrations === 1 ? "inscrito" : "inscritos"}
          </span>
        </div>
      )}
    </Card>
  );
}
