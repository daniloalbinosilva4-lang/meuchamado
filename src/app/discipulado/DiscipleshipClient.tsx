"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getDisciplerRoleLabel } from "@/lib/discipleship/eligible-disciplers";
import {
  UserPlus,
  CalendarPlus,
  Route,
  Clock,
  ArrowRight,
  Lock,
  Users,
  Search,
  X,
  LoaderCircle,
  CircleAlert,
  Star,
} from "lucide-react";
import { AvatarFallback } from "@/components/ui/AvatarFallback";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  filterDiscipleshipItemsByRoleAndScope,
  type DiscipleCardItem,
  type DisciplerOption,
  type DiscipleshipFilterScope,
} from "@/types/discipleship";
import {
  assignDisciplerAction,
  recordDiscipleshipMeetingAction,
} from "./actions";

interface DiscipleshipClientProps {
  userRole: string;
  userPersonId: string | null;
  canAssignDiscipler: boolean;
  items: DiscipleCardItem[];
  disciplerOptions: DisciplerOption[];
}

export function DiscipleshipClient({
  userRole,
  userPersonId,
  canAssignDiscipler,
  items,
  disciplerOptions,
}: DiscipleshipClientProps) {
  const router = useRouter();
  const isDisciplerOnly = userRole === "discipler";
  const [scope, setScope] = useState<DiscipleshipFilterScope>(
    isDisciplerOnly ? "mine" : "all",
  );
  const [searchQuery, setSearchQuery] = useState("");

  // Modal Atribuir Discipulador
  const [assignTarget, setAssignTarget] = useState<DiscipleCardItem | null>(null);
  const [selectedMembershipId, setSelectedMembershipId] = useState("");
  const [assignError, setAssignError] = useState<string | null>(null);
  const [isSubmittingAssign, setIsSubmittingAssign] = useState(false);

  // Modal Registrar Encontro
  const [meetingTarget, setMeetingTarget] = useState<DiscipleCardItem | null>(null);
  const [meetingTitle, setMeetingTitle] = useState("Encontro de Discipulado");
  const [meetingSummary, setMeetingSummary] = useState("");
  const [pastoralNote, setPastoralNote] = useState("");
  const [createNextStep, setCreateNextStep] = useState(false);
  const [nextStepTitle, setNextStepTitle] = useState("");
  const [nextStepDueAt, setNextStepDueAt] = useState("");
  const [meetingError, setMeetingError] = useState<string | null>(null);
  const [isSubmittingMeeting, setIsSubmittingMeeting] = useState(false);

  const scopedByRole = filterDiscipleshipItemsByRoleAndScope(
    items,
    userRole,
    userPersonId,
    scope,
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleItems = normalizedQuery
    ? scopedByRole.filter(
        (d) =>
          d.fullName.toLowerCase().includes(normalizedQuery) ||
          d.responsibleName.toLowerCase().includes(normalizedQuery) ||
          (d.lifeName && d.lifeName.toLowerCase().includes(normalizedQuery)),
      )
    : scopedByRole;

  const myCount = filterDiscipleshipItemsByRoleAndScope(items, userRole, userPersonId, "mine").length;
  const unassignedCount = filterDiscipleshipItemsByRoleAndScope(items, userRole, userPersonId, "unassigned").length;

  async function handleAssignSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!assignTarget) return;
    setIsSubmittingAssign(true);
    setAssignError(null);

    const fd = new FormData();
    fd.set("person_journey_id", assignTarget.journeyId);
    fd.set("person_id", assignTarget.personId);
    fd.set("membership_id", selectedMembershipId);

    try {
      const res = await assignDisciplerAction(fd);
      if (res?.error) {
        setAssignError(res.error);
      } else {
        setAssignTarget(null);
        router.refresh();
      }
    } catch {
      setAssignError("Erro ao atribuir discipulador.");
    } finally {
      setIsSubmittingAssign(false);
    }
  }

  async function handleMeetingSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!meetingTarget) return;
    setIsSubmittingMeeting(true);
    setMeetingError(null);

    const fd = new FormData();
    fd.set("person_id", meetingTarget.personId);
    fd.set("person_journey_id", meetingTarget.journeyId);
    fd.set("title", meetingTitle);
    fd.set("summary", meetingSummary);
    if (pastoralNote.trim()) {
      fd.set("pastoral_note", pastoralNote.trim());
    }
    fd.set("create_next_step", createNextStep ? "true" : "false");
    if (createNextStep) {
      if (nextStepTitle.trim()) fd.set("next_step_title", nextStepTitle.trim());
      if (nextStepDueAt) fd.set("next_step_due_at", new Date(nextStepDueAt).toISOString());
    }

    try {
      const res = await recordDiscipleshipMeetingAction(fd);
      if (res?.error) {
        setMeetingError(res.error);
      } else {
        setMeetingTarget(null);
        setMeetingTitle("Encontro de Discipulado");
        setMeetingSummary("");
        setPastoralNote("");
        setCreateNextStep(false);
        setNextStepTitle("");
        setNextStepDueAt("");
        router.refresh();
      }
    } catch {
      setMeetingError("Erro ao registrar encontro de discipulado.");
    } finally {
      setIsSubmittingMeeting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* FILTROS E BUSCA */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {isDisciplerOnly ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-[#122B4A] px-3.5 py-1.5 text-xs font-bold text-white w-fit">
              <Users className="h-3.5 w-3.5" />
              Meus Discípulos ({visibleItems.length})
            </span>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={scope === "all" ? "primary" : "outline"}
                onClick={() => setScope("all")}
              >
                Todos da Igreja ({items.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={scope === "mine" ? "primary" : "outline"}
                onClick={() => setScope("mine")}
              >
                Meus Discípulos ({myCount})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={scope === "unassigned" ? "primary" : "outline"}
                onClick={() => setScope("unassigned")}
              >
                Sem Discipulador ({unassignedCount})
              </Button>
            </div>
          )}

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#122B4A]/40" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar por nome, líder ou Life..."
              className="w-full h-10 rounded-xl border border-[#122B4A]/15 bg-white pl-9 pr-3 text-xs font-semibold text-[#0B1D36] outline-none focus:border-[#C4A35A]"
            />
          </div>
        </div>
      </div>

      {/* GRID DE DISCÍPULOS */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 py-16 text-center">
          <Users className="mx-auto h-12 w-12 text-[#122B4A]/25" />
          <h3 className="mt-4 text-lg font-black text-[#0B1D36]">
            Nenhum discípulo encontrado neste filtro
          </h3>
          <p className="mt-1 text-sm text-[#122B4A]/60 max-w-md mx-auto">
            {isDisciplerOnly
              ? "Você ainda não possui pessoas atribuídas sob seu discipulado direto."
              : "Inicie jornadas ou atribua um discipulador para acompanhar o crescimento espiritual."}
          </p>
          <Link
            href="/pessoas"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#0B1D36]"
          >
            Ver Cadastro de Pessoas
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleItems.map((d) => (
            <Card
              key={d.journeyId}
              className="border border-[#122B4A]/10 bg-white p-6 transition-all hover:shadow-md flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center gap-3">
                  <AvatarFallback
                    photoUrl={d.photoUrl}
                    alt={d.fullName}
                    initials={d.fullName.slice(0, 2).toUpperCase()}
                    className="h-10 w-10 rounded-full text-xs"
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/pessoas/${d.personId}`}
                      className="text-base font-black text-[#0B1D36] hover:text-[#9B7C39] transition-colors truncate block"
                    >
                      {d.fullName}
                    </Link>
                    <p className="text-xs font-semibold text-[#122B4A]/65 truncate">
                      Discipulador:{" "}
                      <span
                        className={`font-bold ${
                          d.responsiblePersonId ? "text-[#0B1D36]" : "text-amber-700"
                        }`}
                      >
                        {d.responsibleName}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Vínculo com Pequeno Grupo / Life */}
                {d.lifeName && (
                  <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-1.5 text-[11px] font-semibold text-[#122B4A]/75 flex items-center justify-between gap-2">
                    <span className="truncate">
                      Life: <strong className="text-[#0B1D36]">{d.lifeName}</strong>
                    </span>
                    {d.lifeLeaderName && (
                      <span className="text-[10px] text-[#8B7139] truncate">
                        Líder: {d.lifeLeaderName}
                      </span>
                    )}
                  </div>
                )}

                {/* Marco Atual e Progresso */}
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#122B4A]/70">
                    <span className="flex items-center gap-1.5 text-[#9B7C39]">
                      <Route className="h-3.5 w-3.5" />
                      {d.currentMilestoneName}
                    </span>
                    <span>{d.progressPercent}%</span>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#122B4A]/10">
                    <div
                      className="h-full rounded-full bg-[#9B7C39] transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, d.progressPercent))}%` }}
                    />
                  </div>
                </div>

                {/* Próximos Passos */}
                <div className="mt-4 flex items-center justify-between text-xs text-[#122B4A]/70 border-t border-[#122B4A]/5 pt-3">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                    {d.nextStepsCount} {d.nextStepsCount === 1 ? "passo pendente" : "passos pendentes"}
                  </span>

                  <span className="capitalize text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-md">
                    {d.status}
                  </span>
                </div>

                {/* Últimos encontros filtrados por sigilo */}
                {d.recentMeetings.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-[#122B4A]/5 pt-3">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#122B4A]/50">
                      Últimos Encontros
                    </p>
                    {d.recentMeetings.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5 text-[11px] text-[#122B4A]/80"
                      >
                        <div className="flex items-center justify-between gap-2 font-bold text-[#0B1D36]">
                          <span className="truncate flex items-center gap-1">
                            {ev.visibility === "pastoral" && (
                              <Lock className="h-3 w-3 text-purple-700 shrink-0" />
                            )}
                            {ev.title}
                          </span>
                          <span className="text-[10px] text-[#122B4A]/50 shrink-0">
                            {new Date(ev.occurredAt).toLocaleDateString("pt-BR")}
                          </span>
                        </div>
                        {ev.description && (
                          <p className="mt-0.5 line-clamp-2 text-[10px] text-[#122B4A]/65">
                            {ev.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* AÇÕES RÁPIDAS NO CARD */}
              <div className="mt-5 pt-3 border-t border-[#122B4A]/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setMeetingError(null);
                      setMeetingTarget(d);
                    }}
                    className="flex items-center gap-1 text-xs"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    Encontro
                  </Button>

                  {canAssignDiscipler && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAssignError(null);
                        setSelectedMembershipId(d.responsibleMembershipId ?? "");
                        setAssignTarget(d);
                      }}
                      className="flex items-center gap-1 text-xs"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      {d.responsiblePersonId ? "Trocar" : "Atribuir"}
                    </Button>
                  )}
                </div>

                <Link
                  href={`/pessoas/${d.personId}`}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-[#9B7C39] hover:text-[#7E642D] transition-colors"
                >
                  Perfil 360°
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* MODAL: ATRIBUIR / TROCAR DISCIPULADOR */}
      {assignTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h3 className="text-base font-black text-[#0B1D36]">
                Atribuir / Trocar Discipulador
              </h3>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit} className="mt-4 space-y-4">
              {assignError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{assignError}</span>
                </div>
              )}

              <p className="text-xs text-[#122B4A]/70">
                Discípulo: <strong>{assignTarget.fullName}</strong>
              </p>

              {assignTarget.lifeName && assignTarget.lifeLeaderName && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-[#122B4A] flex items-center gap-2">
                  <Star className="h-4 w-4 text-[#C4A35A] shrink-0" />
                  <span>
                    Sugestão pelo Life ({assignTarget.lifeName}):{" "}
                    <strong>{assignTarget.lifeLeaderName}</strong>
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Discipulador / Líder Responsável
                </label>
                <select
                  value={selectedMembershipId}
                  onChange={(e) => setSelectedMembershipId(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                >
                  <option value="">Sem discipulador definido</option>
                  {[...disciplerOptions]
                    .sort((a, b) => {
                      const aIsLife = a.personId === assignTarget.lifeLeaderPersonId ? 0 : 1;
                      const bIsLife = b.personId === assignTarget.lifeLeaderPersonId ? 0 : 1;
                      if (aIsLife !== bIsLife) return aIsLife - bIsLife;
                      return a.fullName.localeCompare(b.fullName);
                    })
                    .map((opt) => (
                      <option key={opt.membershipId} value={opt.membershipId}>
                        {opt.personId === assignTarget.lifeLeaderPersonId ? "★ " : ""}
                        {opt.fullName} ({getDisciplerRoleLabel(opt.role)})
                        {opt.personId === assignTarget.lifeLeaderPersonId ? " — Líder do Life" : ""}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAssignTarget(null)}
                  disabled={isSubmittingAssign}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmittingAssign}>
                  {isSubmittingAssign ? <LoaderCircle className="h-4 w-4 animate-spin" /> : "Confirmar"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR ENCONTRO DE DISCIPULADO */}
      {meetingTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-4 sm:p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h3 className="text-base font-black text-[#0B1D36]">
                Registrar Encontro de Discipulado
              </h3>
              <button
                type="button"
                onClick={() => setMeetingTarget(null)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleMeetingSubmit} className="mt-4 space-y-4">
              {meetingError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{meetingError}</span>
                </div>
              )}

              <p className="text-xs text-[#122B4A]/70">
                Discípulo: <strong>{meetingTarget.fullName}</strong>
              </p>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Título / Tema do Encontro *
                </label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={meetingTitle}
                  onChange={(e) => setMeetingTitle(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Resumo Operacional (Visível à Liderança) *
                </label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={meetingSummary}
                  onChange={(e) => setMeetingSummary(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none resize-none"
                  placeholder="Estudo bíblico realizado, pontos de crescimento, compromissos da semana..."
                />
              </div>

              <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-3.5 space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-purple-700" />
                  Nota Confidencial Pastoral (Opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={pastoralNote}
                  onChange={(e) => setPastoralNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-purple-200 bg-white text-[#0B1D36] focus:border-purple-400 focus:outline-none resize-none"
                  placeholder="Anotação sensível visível exclusivamente a Pastores e Owner da igreja..."
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-[#0B1D36]">
                  <input
                    type="checkbox"
                    checked={createNextStep}
                    onChange={(e) => setCreateNextStep(e.target.checked)}
                    className="rounded text-[#9B7C39]"
                  />
                  Combinar Próximo Passo decorrente deste encontro
                </label>

                {createNextStep && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[#122B4A]/65 mb-1">
                        Título do Próximo Passo
                      </label>
                      <input
                        type="text"
                        maxLength={180}
                        value={nextStepTitle}
                        onChange={(e) => setNextStepTitle(e.target.value)}
                        placeholder="Ex: Concluir leitura de João 1-7"
                        className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 bg-white text-[#0B1D36]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[#122B4A]/65 mb-1">
                        Prazo Previsto (Opcional)
                      </label>
                      <input
                        type="date"
                        value={nextStepDueAt}
                        onChange={(e) => setNextStepDueAt(e.target.value)}
                        className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 bg-white text-[#0B1D36]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMeetingTarget(null)}
                  disabled={isSubmittingMeeting}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmittingMeeting}>
                  {isSubmittingMeeting ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    "Salvar Encontro"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
