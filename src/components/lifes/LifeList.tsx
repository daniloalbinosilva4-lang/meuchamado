"use client";

import React, { useState } from "react";
import { Search, AlertCircle, HeartHandshake } from "lucide-react";
import { LifeCard } from "./LifeCard";
import { getEmptyStateSmallGroupGender } from "@/lib/small-group-term";
import type { LifeWithSummary } from "@/types/life";

interface SmallGroupTerms {
  singular: string;
  plural: string;
}

interface LifeListProps {
  lifes: LifeWithSummary[];
  /** Nomenclatura configurada pela igreja para pequenos grupos (Fase 3 — 75.24). */
  smallGroupTerm?: SmallGroupTerms;
  /** Indica se os dados foram persistidos e lidos do banco. */
  isPersisted?: boolean;
}

export function LifeList({ lifes, smallGroupTerm, isPersisted = false }: LifeListProps) {
  const termSingular = smallGroupTerm?.singular ?? "Pequeno Grupo";
  const termPlural = smallGroupTerm?.plural ?? "Pequenos Grupos";

  const [query, setQuery] = useState("");
  const [selectedDay, setSelectedDay] = useState<string>("todos");

  const filtered = lifes.filter((life) => {
    const matchesQuery =
      query === "" ||
      life.name.toLowerCase().includes(query.toLowerCase()) ||
      life.leader_name.toLowerCase().includes(query.toLowerCase()) ||
      (life.neighborhood && life.neighborhood.toLowerCase().includes(query.toLowerCase()));

    const matchesDay = selectedDay === "todos" || life.weekday === selectedDay;

    return matchesQuery && matchesDay;
  });

  return (
    <div className="space-y-6">
      {/* BANNER INFORMATIVO SE NÃO PERSISTIDO */}
      {!isPersisted && lifes.length === 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/80 p-4 text-amber-900">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
            <div className="text-sm">
              <p className="font-black">Módulo de {termPlural} em Preparação</p>
              <p className="mt-1 leading-5 text-amber-800">
                A persistência integrada deste módulo depende da criação e sincronização da tabela de {termPlural.toLowerCase()}.
                Os contratos, modelos e componentes foram especificados e validados localmente.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* FILTROS */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#122B4A]/40" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Buscar por nome, líder ou bairro...`}
            className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
          />
        </div>

        <select
          value={selectedDay}
          onChange={(e) => setSelectedDay(e.target.value)}
          className="min-h-12 rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#122B4A] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
        >
          <option value="todos">Todos os dias</option>
          <option value="terca">Terça-feira</option>
          <option value="quarta">Quarta-feira</option>
          <option value="quinta">Quinta-feira</option>
          <option value="sexta">Sexta-feira</option>
          <option value="sabado">Sábado</option>
          <option value="domingo">Domingo</option>
        </select>
      </div>

      {/* GRADE */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#FFFCF7] border border-[#122B4A]/10 py-14 text-center">
          <HeartHandshake className="mx-auto h-10 w-10 text-[#122B4A]/25" />
          <h3 className="mt-4 text-lg font-black text-[#0B1D36]">
            {getEmptyStateSmallGroupGender(termSingular).prefix} {termSingular} {getEmptyStateSmallGroupGender(termSingular).suffix}
          </h3>
          <p className="mt-1 text-sm text-[#122B4A]/60 max-w-sm mx-auto">
            Não foram encontrados {termPlural.toLowerCase()} que correspondam aos filtros selecionados.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((life) => (
            <LifeCard key={life.id} life={life} />
          ))}
        </div>
      )}
    </div>
  );
}
