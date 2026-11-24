"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarCheck2,
  GitFork,
  Plus,
  Users,
  CheckCircle2,
  XCircle,
  Loader2,
  X,
  CircleAlert,
  UserPlus,
} from "lucide-react";
import {
  recordLifeMeetingAction,
  multiplyLifeGroupAction,
} from "@/app/lifes/actions";
import type {
  LifeMemberItem,
  AvailablePersonItem,
} from "@/components/lifes/LifeMembersManagement";
import type { LifeMeetingRecord } from "@/types/life";

interface LifeMeetingsAndMultiplicationProps {
  lifeId: string;
  lifeName: string;
  defaultNeighborhood?: string | null;
  defaultMeetingDay?: string | null;
  defaultMeetingTime?: string | null;
  members: LifeMemberItem[];
  availablePeople: AvailablePersonItem[];
  initialMeetings: LifeMeetingRecord[];
  derivedLifes?: Array<{ id: string; name: string; multiplied_at?: string | null }>;
  canManage: boolean;
  smallGroupSingular: string;
}

export function LifeMeetingsAndMultiplication({
  lifeId,
  lifeName,
  defaultNeighborhood,
  defaultMeetingDay,
  defaultMeetingTime,
  members,
  availablePeople,
  initialMeetings,
  derivedLifes = [],
  canManage,
  smallGroupSingular,
}: LifeMeetingsAndMultiplicationProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Estado Encontro & Presença
  const [showMeetingForm, setShowMeetingForm] = useState(false);
  const [meetingDate, setMeetingDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [topic, setTopic] = useState("");
  const [notes, setNotes] = useState("");
  const [visitorsCount, setVisitorsCount] = useState("0");
  const [attendanceMap, setAttendanceMap] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const m of members) {
      initial[m.person_id] = true;
    }
    return initial;
  });
  const [meetingFeedback, setMeetingFeedback] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);

  // Estado Multiplicação
  const [showMultiplyModal, setShowMultiplyModal] = useState(false);
  const [newName, setNewName] = useState(`${lifeName} 2`);
  const [newLeaderId, setNewLeaderId] = useState("");
  const [neighborhood, setNeighborhood] = useState(defaultNeighborhood ?? "");
  const [meetingDay, setMeetingDay] = useState(defaultMeetingDay ?? "quarta");
  const [meetingTime, setMeetingTime] = useState(defaultMeetingTime ?? "20:00");
  const [selectedTransferIds, setSelectedTransferIds] = useState<string[]>([]);
  const [multiplyFeedback, setMultiplyFeedback] = useState<{
    type: "error" | "success";
    text: string;
    newLifeId?: string;
  } | null>(null);

  function toggleAttendance(personId: string) {
    setAttendanceMap((prev) => ({
      ...prev,
      [personId]: !prev[personId],
    }));
  }

  function toggleTransferMember(personId: string) {
    setSelectedTransferIds((prev) =>
      prev.includes(personId)
        ? prev.filter((id) => id !== personId)
        : [...prev, personId],
    );
  }

  function handleMeetingSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMeetingFeedback(null);

    startTransition(async () => {
      const attendances = members.map((m) => ({
        person_id: m.person_id,
        present: Boolean(attendanceMap[m.person_id]),
      }));

      const res = await recordLifeMeetingAction({
        lifeId,
        meetingDate,
        topic,
        notes,
        visitorsCount: Number(visitorsCount) || 0,
        attendances,
      });

      if (res?.error) {
        setMeetingFeedback({ type: "error", text: res.error });
        return;
      }

      setMeetingFeedback({
        type: "success",
        text: `Encontro registrado: ${res.presentCount ?? 0} presentes e ${res.visitorsCount ?? 0} visitantes.`,
      });
      setTopic("");
      setNotes("");
      setVisitorsCount("0");
      setShowMeetingForm(false);
      router.refresh();
    });
  }

  function handleMultiplySubmit(e: React.FormEvent) {
    e.preventDefault();
    setMultiplyFeedback(null);

    startTransition(async () => {
      const res = await multiplyLifeGroupAction({
        sourceLifeId: lifeId,
        newName,
        newLeaderPersonId: newLeaderId || null,
        neighborhood,
        meetingDay,
        meetingTime,
        memberPersonIds: selectedTransferIds,
      });

      if (res?.error) {
        setMultiplyFeedback({ type: "error", text: res.error });
        return;
      }

      setMultiplyFeedback({
        type: "success",
        text: `Grupo "${res.newLifeName}" criado com ${res.transferredCount ?? 0} membro(s) transferido(s) e histórico preservado.`,
        newLifeId: res.newLifeId,
      });
      setShowMultiplyModal(false);
      router.refresh();
    });
  }

  return (
    <section className="space-y-6">
      <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#9B7C39]">
              Ritmo de Cuidado &amp; Crescimento
            </p>
            <h2 className="text-lg font-black text-[#0B1D36] flex items-center gap-2 mt-0.5">
              <CalendarCheck2 className="h-5 w-5 text-[#122B4A]" />
              Encontros, Presença &amp; Multiplicação
            </h2>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowMeetingForm((v) => !v)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#0B1D36]"
              >
                <Plus className="h-4 w-4" />
                {showMeetingForm ? "Fechar Formulário" : "Registrar Encontro & Presença"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMultiplyFeedback(null);
                  setShowMultiplyModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-extrabold text-[#122B4A] transition hover:bg-slate-50"
              >
                <GitFork className="h-4 w-4 text-[#9B7C39]" />
                Multiplicar {smallGroupSingular}
              </button>
            </div>
          )}
        </div>

        {meetingFeedback && (
          <div
            className={`rounded-xl border p-3 text-xs font-semibold flex items-center gap-2 ${
              meetingFeedback.type === "error"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {meetingFeedback.type === "error" ? (
              <CircleAlert className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{meetingFeedback.text}</span>
          </div>
        )}

        {multiplyFeedback?.type === "success" && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900 flex flex-wrap items-center justify-between gap-3">
            <span>{multiplyFeedback.text}</span>
            {multiplyFeedback.newLifeId && (
              <Link
                href={`/lifes/${multiplyFeedback.newLifeId}`}
                className="rounded-lg bg-[#122B4A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B1D36]"
              >
                Abrir Novo {smallGroupSingular} &rarr;
              </Link>
            )}
          </div>
        )}

        {derivedLifes.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#122B4A]/65 mb-2">
              {smallGroupSingular}s Multiplicados a partir deste grupo
            </p>
            <div className="flex flex-wrap gap-2">
              {derivedLifes.map((child) => (
                <Link
                  key={child.id}
                  href={`/lifes/${child.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-[#0B1D36] hover:border-[#C4A35A]"
                >
                  <GitFork className="h-3.5 w-3.5 text-[#9B7C39]" />
                  {child.name}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* FORMULÁRIO DE REGISTRO DE ENCONTRO & PRESENÇA */}
        {showMeetingForm && canManage && (
          <form
            onSubmit={handleMeetingSubmit}
            className="rounded-2xl border border-slate-200 bg-slate-50 p-5 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Data do Encontro *
                </label>
                <input
                  type="date"
                  required
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#0B1D36]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Tema / Palavra *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Ex.: Comunhão e Oração (Atos 2)"
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Visitantes no Encontro
                </label>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={visitorsCount}
                  onChange={(e) => setVisitorsCount(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#0B1D36]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                Resumo / Pedidos de Oração
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Principais destaques do encontro..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0B1D36]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#122B4A]/70">
                  Lista de Presença ({Object.values(attendanceMap).filter(Boolean).length}/{members.length} presentes)
                </p>
              </div>
              {members.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Adicione membros ao grupo acima para marcar presença individual.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                  {members.map((member) => {
                    const present = Boolean(attendanceMap[member.person_id]);
                    return (
                      <button
                        key={member.person_id}
                        type="button"
                        onClick={() => toggleAttendance(member.person_id)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition text-left ${
                          present
                            ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                            : "border-slate-200 bg-white text-slate-600"
                        }`}
                      >
                        <span className="truncate">{member.full_name}</span>
                        {present ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowMeetingForm(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-[#122B4A]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#0B1D36] disabled:opacity-50"
              >
                {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Salvar Encontro
              </button>
            </div>
          </form>
        )}

        {/* HISTÓRICO DE ENCONTROS */}
        {initialMeetings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
            <Users className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-bold text-[#0B1D36]">
              Nenhum encontro registrado ainda
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Registre cada reunião do {smallGroupSingular} com lista de presença e quantidade de visitantes.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {initialMeetings.map((meeting) => (
              <div
                key={meeting.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#122B4A] px-2 py-0.5 text-[11px] font-bold text-white">
                      {new Date(`${meeting.meeting_date}T12:00:00Z`).toLocaleDateString("pt-BR", {
                        timeZone: "UTC",
                      })}
                    </span>
                    <h3 className="text-sm font-black text-[#0B1D36]">{meeting.topic}</h3>
                  </div>
                  {meeting.notes && (
                    <p className="text-xs text-slate-600">{meeting.notes}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs font-bold">
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-800">
                    {meeting.present_count} presentes
                  </span>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">
                    <UserPlus className="inline h-3.5 w-3.5 mr-1" />
                    {meeting.visitors_count} visitantes
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* MODAL MULTIPLICAR LIFE */}
      {showMultiplyModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-[#0B1D36] flex items-center gap-2">
                <GitFork className="h-5 w-5 text-[#9B7C39]" />
                Multiplicar {smallGroupSingular}
              </h3>
              <button
                type="button"
                onClick={() => setShowMultiplyModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleMultiplySubmit} className="mt-4 space-y-4">
              {multiplyFeedback?.type === "error" && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {multiplyFeedback.text}
                </div>
              )}

              <p className="text-xs text-slate-600">
                Cria um novo {smallGroupSingular} derivado de <strong>{lifeName}</strong>, transferindo os membros selecionados sem apagar o histórico de presenças anteriores.
              </p>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Nome do Novo {smallGroupSingular} *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-[#0B1D36]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Líder do Novo Grupo
                </label>
                <select
                  value={newLeaderId}
                  onChange={(e) => setNewLeaderId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                >
                  <option value="">Definir depois</option>
                  {availablePeople.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Bairro
                  </label>
                  <input
                    type="text"
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Dia
                  </label>
                  <select
                    value={meetingDay}
                    onChange={(e) => setMeetingDay(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                  >
                    <option value="domingo">Domingo</option>
                    <option value="segunda">Segunda-feira</option>
                    <option value="terca">Terça-feira</option>
                    <option value="quarta">Quarta-feira</option>
                    <option value="quinta">Quinta-feira</option>
                    <option value="sexta">Sexta-feira</option>
                    <option value="sabado">Sábado</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Horário
                  </label>
                  <input
                    type="time"
                    value={meetingTime}
                    onChange={(e) => setMeetingTime(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  Membros a transferir para o novo grupo ({selectedTransferIds.length})
                </p>
                <div className="max-h-44 overflow-y-auto space-y-1.5 rounded-xl border border-slate-200 p-2 bg-slate-50">
                  {members.map((m) => (
                    <label
                      key={m.person_id}
                      className="flex items-center gap-2.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#0B1D36] border border-slate-100 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedTransferIds.includes(m.person_id)}
                        onChange={() => toggleTransferMember(m.person_id)}
                      />
                      <span>{m.full_name}</span>
                    </label>
                  ))}
                  {members.length === 0 && (
                    <p className="text-xs text-slate-500 p-2">Sem membros para transferir.</p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowMultiplyModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#122B4A]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#0B1D36] disabled:opacity-50"
                >
                  {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Confirmar Multiplicação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
