"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Plus,
  UserPlus,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  X,
} from "lucide-react";
import {
  createEventAction,
  registerForEventAction,
  checkInEventRegistrationAction,
} from "@/app/eventos/actions";
import {
  calculateEventCapacity,
  type ChurchEvent,
  type EventRegistration,
} from "@/types/event";

interface EventsClientProps {
  events: ChurchEvent[];
  registrationsByEvent: Record<string, EventRegistration[]>;
  people: Array<{ id: string; full_name: string; phone?: string | null; email?: string | null }>;
  isPersisted: boolean;
}

export function EventsClient({
  events,
  registrationsByEvent,
  people,
  isPersisted,
}: EventsClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  // Novo evento
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("19:30");
  const [location, setLocation] = useState("");
  const [maxCapacity, setMaxCapacity] = useState("");
  const [eventType, setEventType] = useState("general");

  // Nova inscrição
  const [regEvent, setRegEvent] = useState<ChurchEvent | null>(null);
  const [selectedPersonId, setSelectedPersonId] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [isVisitor, setIsVisitor] = useState(false);
  const [isChild, setIsChild] = useState(false);
  const [guardianName, setGuardianName] = useState("");

  function handlePersonPick(id: string) {
    setSelectedPersonId(id);
    const p = people.find((item) => item.id === id);
    if (p) {
      setFullName(p.full_name);
      setPhone(p.phone ?? "");
    }
  }

  function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createEventAction({
        title,
        eventDate,
        startTime,
        location,
        maxCapacity: maxCapacity ? Number(maxCapacity) : null,
        eventType,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Evento criado com sucesso." });
      setTitle("");
      setLocation("");
      setShowCreate(false);
      router.refresh();
    });
  }

  function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!regEvent) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await registerForEventAction({
        eventId: regEvent.id,
        personId: selectedPersonId || null,
        fullName,
        phone,
        isVisitor,
        isChild,
        guardianName,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "success",
        text:
          res.status === "waitlist"
            ? "Participante adicionado à lista de espera (lotação atingida)."
            : "Inscrição confirmada com sucesso.",
      });
      setRegEvent(null);
      setSelectedPersonId("");
      setFullName("");
      setPhone("");
      setIsVisitor(false);
      setIsChild(false);
      setGuardianName("");
      router.refresh();
    });
  }

  function handleCheckIn(registrationId: string, undo = false) {
    setFeedback(null);
    startTransition(async () => {
      const res = await checkInEventRegistrationAction({ registrationId, undo });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {!isPersisted && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-black">Módulo de Eventos aguardando migração no Staging</p>
            <p className="text-xs mt-1">
              Aplique <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">202611210008_scales_courses_events_full_workflow.sql</code> no SQL Editor do Supabase Staging.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border p-3.5 text-xs font-semibold ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-black text-[#0B1D36]">Agenda de Eventos, Visitantes &amp; Check-in</h2>
          <p className="text-xs text-slate-500">
            Crie cultos/conferências, inscreva membros, visitantes ou crianças (Paz Kids) e faça check-in rápido.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0B1D36]"
        >
          <Plus className="h-4 w-4" />
          Novo Evento
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateEvent}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        >
          <h3 className="text-sm font-black text-[#0B1D36]">Criar Novo Evento</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Título *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Conferência de Jovens / Paz Kids"
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Data *</label>
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Horário</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Tipo</label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-[#0B1D36]"
              >
                <option value="general">Culto / Geral</option>
                <option value="kids">Infantil (Paz Kids)</option>
                <option value="visitor_welcome">Recepção / Visitantes</option>
                <option value="conference">Conferência</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Local</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex.: Auditório Principal / Sala Kids"
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Capacidade Máxima (opcional)</label>
              <input
                type="number"
                min={1}
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(e.target.value)}
                placeholder="Livre"
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
              Cancelar
            </button>
            <button type="submit" disabled={isPending} className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
              {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Publicar Evento
            </button>
          </div>
        </form>
      )}

      {events.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 py-16 text-center">
          <Calendar className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-4 text-lg font-black text-[#0B1D36]">Nenhum evento programado</h3>
          <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
            Crie eventos da igreja, receba inscrições e realize check-in na entrada.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {events.map((ev) => {
            const regs = registrationsByEvent[ev.id] ?? [];
            const summary = calculateEventCapacity(ev, regs);
            return (
              <div
                key={ev.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#122B4A] px-2 py-0.5 text-[10px] font-bold text-white">
                        {new Date(`${ev.event_date}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" })} • {ev.start_time?.slice(0, 5)}
                      </span>
                      {ev.event_type === "kids" && (
                        <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                          Check-in Infantil
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-black text-[#0B1D36] mt-1">{ev.title}</h3>
                    {ev.location && (
                      <p className="text-xs text-slate-500">{ev.location}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setRegEvent(ev)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#122B4A] hover:bg-slate-100 shrink-0"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Inscrever
                  </button>
                </div>

                <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                    {summary.confirmedCount} inscritos{summary.maxCapacity ? ` / ${summary.maxCapacity}` : ""}
                  </span>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-emerald-800">
                    {summary.checkedInCount} check-in(s)
                  </span>
                  {summary.waitlistCount > 0 && (
                    <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-amber-800">
                      {summary.waitlistCount} espera
                    </span>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-3 space-y-2 max-h-60 overflow-y-auto">
                  {regs.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">Nenhum inscrito até o momento.</p>
                  ) : (
                    regs.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#0B1D36] truncate">
                            {r.full_name}
                            {r.is_visitor && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-900">
                                Visitante
                              </span>
                            )}
                            {r.is_child && (
                              <span className="ml-1.5 rounded bg-purple-100 px-1.5 py-0.5 text-[9px] font-extrabold text-purple-900">
                                Kids{r.guardian_name ? ` (Resp.: ${r.guardian_name})` : ""}
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {r.status === "checked_in"
                              ? "Presente (Check-in feito)"
                              : r.status === "waitlist"
                                ? "Lista de espera"
                                : "Confirmado"}
                          </p>
                        </div>

                        {r.status === "checked_in" ? (
                          <button
                            type="button"
                            onClick={() => handleCheckIn(r.id, true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Check-in ✓
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleCheckIn(r.id, false)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#122B4A] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0B1D36]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            Fazer Check-in
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL INSCRIÇÃO */}
      {regEvent && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-[#0B1D36]">Inscrever em {regEvent.title}</h3>
              <button type="button" onClick={() => setRegEvent(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleRegisterSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Selecionar Cadastro Existente (opcional)</label>
                <select
                  value={selectedPersonId}
                  onChange={(e) => handlePersonPick(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                >
                  <option value="">Novo participante / Visitante avulso</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">WhatsApp / Telefone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#0B1D36]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={isVisitor} onChange={(e) => setIsVisitor(e.target.checked)} />
                  Visitante
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={isChild} onChange={(e) => setIsChild(e.target.checked)} />
                  Check-in Infantil (Kids)
                </label>
              </div>
              {isChild && (
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Nome do Responsável (Pai/Mãe) *</label>
                  <input
                    type="text"
                    required
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setRegEvent(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending} className="rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
                  Confirmar Inscrição
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
