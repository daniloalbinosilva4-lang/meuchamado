"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Plus,
  UserPlus,
  CheckCircle2,
  XCircle,
  ArrowRightLeft,
  AlertTriangle,
  Loader2,
  X,
} from "lucide-react";
import {
  createMinistryScaleAction,
  assignVolunteerToScaleAction,
  updateScaleAssignmentStatusAction,
} from "@/app/escalas/actions";
import type { ScaleWithAssignments } from "@/types/scale";
import { ScaleConflictAlert } from "@/components/scales/ScaleConflictAlert";
import { detectScheduleConflicts } from "@/types/scale";

interface ScalesClientProps {
  scales: ScaleWithAssignments[];
  ministries: Array<{ id: string; name: string }>;
  people: Array<{ id: string; full_name: string }>;
  isPersisted: boolean;
}

export function ScalesClient({
  scales,
  ministries,
  people,
  isPersisted,
}: ScalesClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  // Criar Escala
  const [showCreate, setShowCreate] = useState(false);
  const [ministryId, setMinistryId] = useState(ministries[0]?.id ?? "");
  const [eventName, setEventName] = useState("");
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("19:00");
  const [endTime, setEndTime] = useState("21:00");

  // Alocar Voluntário
  const [assignScale, setAssignScale] = useState<ScaleWithAssignments | null>(null);
  const [personId, setPersonId] = useState(people[0]?.id ?? "");
  const [roleName, setRoleName] = useState("Voluntário");
  const [conflictOverride, setConflictOverride] = useState(false);
  const [conflictPrompt, setConflictPrompt] = useState<string | null>(null);

  // Substituição
  const [subTarget, setSubTarget] = useState<{ assignmentId: string; personName: string } | null>(null);
  const [subPersonId, setSubPersonId] = useState(people[0]?.id ?? "");

  const conflicts = detectScheduleConflicts(scales);

  function handleCreateScale(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createMinistryScaleAction({
        ministryId,
        eventName,
        eventDate,
        startTime,
        endTime,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Escala criada com sucesso." });
      setEventName("");
      setShowCreate(false);
      router.refresh();
    });
  }

  function handleAssignVolunteer(e: React.FormEvent) {
    e.preventDefault();
    if (!assignScale) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await assignVolunteerToScaleAction({
        scaleId: assignScale.id,
        personId,
        roleName,
        allowConflictOverride: conflictOverride,
      });
      if (res?.conflict && res.warning) {
        setConflictPrompt(res.warning);
        return;
      }
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "success",
        text: res.warning
          ? `Voluntário alocado (atenção: ${res.warning})`
          : "Voluntário alocado na escala.",
      });
      setAssignScale(null);
      setConflictOverride(false);
      setConflictPrompt(null);
      router.refresh();
    });
  }

  function handleStatusUpdate(assignmentId: string, status: "confirmed" | "declined") {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateScaleAssignmentStatusAction({ assignmentId, status });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      router.refresh();
    });
  }

  function handleSubstituteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!subTarget) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await updateScaleAssignmentStatusAction({
        assignmentId: subTarget.assignmentId,
        status: "substituted",
        substitutedByPersonId: subPersonId,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Substituição registrada com sucesso." });
      setSubTarget(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {!isPersisted && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-black">Tabela ministry_scales aguardando migração no Supabase</p>
            <p className="text-xs mt-1">
              Aplique{" "}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                supabase/manual_scripts/apply_pending_structural_migrations.sql
              </code>{" "}
              (ou{" "}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                202610190002_ministry_scales.sql
              </code>{" "}
              +{" "}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                202611210008_scales_courses_events_full_workflow.sql
              </code>
              ) no SQL Editor do Supabase para habilitar a persistência completa.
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

      <ScaleConflictAlert conflicts={conflicts} />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-black text-[#0B1D36]">Gestão de Escalas</h2>
          <p className="text-xs text-slate-500">
            Crie cultos/eventos por ministério, aloque voluntários com proteção contra conflitos e acompanhe confirmações.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0B1D36]"
        >
          <Plus className="h-4 w-4" />
          Nova Escala
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateScale}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        >
          <h3 className="text-sm font-black text-[#0B1D36]">Criar Escala Ministerial</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Ministério *
              </label>
              <select
                required
                value={ministryId}
                onChange={(e) => setMinistryId(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
              >
                <option value="">Selecione...</option>
                {ministries.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Culto / Evento *
              </label>
              <input
                type="text"
                required
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                placeholder="Ex.: Culto Domingo Noite"
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Data *
              </label>
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Início
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Término
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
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
              Publicar Escala
            </button>
          </div>
        </form>
      )}

      {scales.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 py-16 text-center">
          <CalendarDays className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-4 text-lg font-black text-[#0B1D36]">Nenhuma escala cadastrada</h3>
          <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
            Clique em &ldquo;Nova Escala&rdquo; para organizar os voluntários dos ministérios.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {scales.map((scale) => (
            <div
              key={scale.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4 shadow-xs"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9B7C39]">
                      {scale.ministry_name}
                    </span>
                    <h3 className="text-base font-black text-[#0B1D36]">{scale.title}</h3>
                    <p className="text-xs font-semibold text-slate-500 mt-0.5">
                      {new Date(`${scale.date}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" })} • {scale.start_time?.slice(0, 5)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setConflictOverride(false);
                      setConflictPrompt(null);
                      setAssignScale(scale);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-[#122B4A] hover:bg-slate-100"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Alocar
                  </button>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-3">
                  {scale.assignments.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">Nenhum voluntário alocado ainda.</p>
                  ) : (
                    scale.assignments.map((a) => {
                      const st = a.confirmation_status ?? a.status;
                      return (
                        <div
                          key={a.id}
                          className="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#0B1D36] truncate">{a.person_name}</p>
                            <p className="text-[11px] text-slate-500">
                              {a.role} •{" "}
                              <span
                                className={
                                  st === "confirmed"
                                    ? "text-emerald-700 font-bold"
                                    : st === "declined" || st === "substituted"
                                      ? "text-amber-700 font-bold"
                                      : "text-slate-600"
                                }
                              >
                                {st === "confirmed"
                                  ? "Confirmado"
                                  : st === "declined"
                                    ? "Recusado"
                                    : st === "substituted"
                                      ? "Substituído"
                                      : "Pendente"}
                              </span>
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {st !== "confirmed" && st !== "substituted" && (
                              <button
                                type="button"
                                title="Confirmar presença"
                                onClick={() => handleStatusUpdate(a.id, "confirmed")}
                                className="rounded-md p-1 text-emerald-700 hover:bg-emerald-100"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                            )}
                            {st !== "declined" && st !== "substituted" && (
                              <button
                                type="button"
                                title="Registrar recusa"
                                onClick={() => handleStatusUpdate(a.id, "declined")}
                                className="rounded-md p-1 text-red-600 hover:bg-red-100"
                              >
                                <XCircle className="h-4 w-4" />
                              </button>
                            )}
                            {st !== "substituted" && (
                              <button
                                type="button"
                                title="Substituir voluntário"
                                onClick={() =>
                                  setSubTarget({
                                    assignmentId: a.id,
                                    personName: a.person_name ?? "Voluntário",
                                  })
                                }
                                className="rounded-md p-1 text-[#122B4A] hover:bg-slate-200"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL ALOCAR VOLUNTÁRIO */}
      {assignScale && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-[#0B1D36]">Alocar Voluntário — {assignScale.title}</h3>
              <button type="button" onClick={() => setAssignScale(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleAssignVolunteer} className="mt-4 space-y-4">
              {conflictPrompt && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                  <p className="font-bold">{conflictPrompt}</p>
                  <label className="flex items-center gap-2 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={conflictOverride}
                      onChange={(e) => setConflictOverride(e.target.checked)}
                    />
                    Alocar mesmo com conflito de escala na mesma data
                  </label>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Pessoa *</label>
                <select
                  required
                  value={personId}
                  onChange={(e) => setPersonId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                >
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Função na Escala *</label>
                <input
                  type="text"
                  required
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="Ex.: Recepção, Som, Baixo, Intercessão"
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setAssignScale(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending} className="rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
                  Alocar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SUBSTITUIÇÃO */}
      {subTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-[#0B1D36]">Substituir {subTarget.personName}</h3>
              <button type="button" onClick={() => setSubTarget(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSubstituteSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Novo Voluntário Substituto *</label>
                <select
                  required
                  value={subPersonId}
                  onChange={(e) => setSubPersonId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                >
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setSubTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending} className="rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
                  Confirmar Substituição
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
