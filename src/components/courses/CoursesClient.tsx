"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Plus,
  UserPlus,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  X,
} from "lucide-react";
import {
  createCourseAction,
  enrollInCourseAction,
  updateCourseProgressAction,
} from "@/app/cursos/actions";
import type { CourseWithEnrollments } from "@/types/course";

interface CoursesClientProps {
  courses: CourseWithEnrollments[];
  people: Array<{ id: string; full_name: string }>;
  isPersisted: boolean;
}

export function CoursesClient({
  courses,
  people,
  isPersisted,
}: CoursesClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  // Novo Curso
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [workloadHours, setWorkloadHours] = useState("8");
  const [targetRole, setTargetRole] = useState("leader");
  const [modulesText, setModulesText] = useState("Módulo 1: Fundamentos\nMódulo 2: Cuidado Pastoral\nMódulo 3: Liderança Prática");

  // Matrícula
  const [enrollCourse, setEnrollCourse] = useState<CourseWithEnrollments | null>(null);
  const [enrollPersonId, setEnrollPersonId] = useState(people[0]?.id ?? "");

  function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const moduleTitles = modulesText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await createCourseAction({
        title,
        description,
        workloadHours: Number(workloadHours) || 4,
        targetRole,
        moduleTitles,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Curso/trilha cadastrado com sucesso." });
      setTitle("");
      setDescription("");
      setShowCreate(false);
      router.refresh();
    });
  }

  function handleEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollCourse) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await enrollInCourseAction({
        courseId: enrollCourse.id,
        personId: enrollPersonId,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Participante matriculado no curso." });
      setEnrollCourse(null);
      router.refresh();
    });
  }

  function handleCompleteCourse(enrollmentId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateCourseProgressAction({
        enrollmentId,
        markCompleted: true,
      });
      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "Conclusão do curso registrada (100%)." });
      router.refresh();
    });
  }

  function handleToggleModule(enrollmentId: string, currentIds: string[], moduleId: string) {
    setFeedback(null);
    const nextIds = currentIds.includes(moduleId)
      ? currentIds.filter((id) => id !== moduleId)
      : [...currentIds, moduleId];

    startTransition(async () => {
      const res = await updateCourseProgressAction({
        enrollmentId,
        completedModuleIds: nextIds,
      });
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
            <p className="font-black">Tabelas de cursos aguardando migração no Staging</p>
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
          <h2 className="text-sm font-black text-[#0B1D36]">Trilhas, Cursos e Formação de Líderes &amp; Cuidadores</h2>
          <p className="text-xs text-slate-500">
            Cadastre trilhas com módulos, matricule membros e cuidadores e acompanhe a conclusão.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0B1D36]"
        >
          <Plus className="h-4 w-4" />
          Novo Curso / Trilha
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateCourse}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        >
          <h3 className="text-sm font-black text-[#0B1D36]">Criar Curso de Formação</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Título *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Escola de Líderes e Cuidadores"
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Carga (h)</label>
                <input
                  type="number"
                  min={1}
                  value={workloadHours}
                  onChange={(e) => setWorkloadHours(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Público</label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-[#0B1D36]"
                >
                  <option value="leader">Líderes</option>
                  <option value="caregiver">Cuidadores</option>
                  <option value="member">Membros</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Descrição</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#0B1D36]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Módulos (um por linha)</label>
              <textarea
                rows={3}
                value={modulesText}
                onChange={(e) => setModulesText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#0B1D36]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
              Cancelar
            </button>
            <button type="submit" disabled={isPending} className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
              {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Salvar Curso
            </button>
          </div>
        </form>
      )}

      {courses.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 py-16 text-center">
          <BookOpen className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-4 text-lg font-black text-[#0B1D36]">Nenhum curso cadastrado</h3>
          <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
            Crie cursos de liderança, cuidadores e fundamentos para acompanhar matrículas e conclusão.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {courses.map((course) => {
            const mods = course.modules ?? [];
            return (
              <div
                key={course.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#122B4A]">
                        {course.workload_hours}h • {course.target_role ?? "leader"}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {mods.length} módulo(s)
                      </span>
                    </div>
                    <h3 className="text-base font-black text-[#0B1D36] mt-1">{course.title}</h3>
                    {course.description && (
                      <p className="text-xs text-slate-600 mt-1">{course.description}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setEnrollCourse(course)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#122B4A] hover:bg-slate-100 shrink-0"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Matricular
                  </button>
                </div>

                <div className="border-t border-slate-100 pt-3 space-y-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Alunos Matriculados ({course.enrollments.length})
                  </p>
                  {course.enrollments.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">Nenhum aluno matriculado ainda.</p>
                  ) : (
                    course.enrollments.map((enr) => {
                      const pct =
                        enr.status === "completed"
                          ? 100
                          : Number(enr.progress_percent ?? 0);
                      const doneIds = enr.completed_module_ids ?? [];
                      return (
                        <div
                          key={enr.id}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#0B1D36]">{enr.person_name}</span>
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  enr.status === "completed"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-slate-200 text-slate-700"
                                }`}
                              >
                                {pct}% • {enr.status === "completed" ? "Concluído" : "Em formação"}
                              </span>
                              {enr.status !== "completed" && (
                                <button
                                  type="button"
                                  onClick={() => handleCompleteCourse(enr.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#122B4A] px-2 py-1 text-[10px] font-bold text-white hover:bg-[#0B1D36]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Concluir
                                </button>
                              )}
                            </div>
                          </div>

                          {mods.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {mods.map((mod) => {
                                const done = enr.status === "completed" || doneIds.includes(mod.id);
                                return (
                                  <button
                                    key={mod.id}
                                    type="button"
                                    onClick={() => handleToggleModule(enr.id, doneIds, mod.id)}
                                    className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                                      done
                                        ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                                        : "border-slate-200 bg-white text-slate-600"
                                    }`}
                                  >
                                    {done ? "✓ " : ""}{mod.title}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL MATRÍCULA */}
      {enrollCourse && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-black text-[#0B1D36]">Matricular em {enrollCourse.title}</h3>
              <button type="button" onClick={() => setEnrollCourse(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleEnroll} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Participante *</label>
                <select
                  required
                  value={enrollPersonId}
                  onChange={(e) => setEnrollPersonId(e.target.value)}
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
                <button type="button" onClick={() => setEnrollCourse(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending} className="rounded-xl bg-[#122B4A] px-5 py-2 text-xs font-extrabold text-white">
                  Confirmar Matrícula
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
