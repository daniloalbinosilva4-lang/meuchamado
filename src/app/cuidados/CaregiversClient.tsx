"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  HeartHandshake,
  ShieldCheck,
  UserCheck,
  AlertCircle,
  Clock,
  Phone,
  Mail,
  Send,
  UserPlus,
  X,
  LoaderCircle,
  CircleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  upsertCaregiverProfileAction,
  registerCaregiverFollowUpAction,
} from "./actions";
import type {
  CareAssignmentItem,
  CaregiverPersonOption,
  CaregiverProfileItem,
  CaregiverProfileStatus,
} from "@/types/caregiver";

interface CaregiversClientProps {
  isLeadership: boolean;
  hasCaregiverProfile: boolean;
  myAssignments: CareAssignmentItem[];
  allAssignments: CareAssignmentItem[];
  caregiverProfiles: CaregiverProfileItem[];
  churchPeopleOptions: CaregiverPersonOption[];
}

const STATUS_BADGE: Record<CaregiverProfileStatus, { label: string; cls: string }> = {
  approved: {
    label: "Aprovado",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  pending: {
    label: "Pendente",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
  },
  suspended: {
    label: "Suspenso",
    cls: "bg-orange-50 text-orange-800 border-orange-200",
  },
  revoked: {
    label: "Revogado",
    cls: "bg-red-50 text-red-800 border-red-200",
  },
};

export function CaregiversClient({
  isLeadership,
  hasCaregiverProfile,
  myAssignments,
  allAssignments,
  caregiverProfiles,
  churchPeopleOptions,
}: CaregiversClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"mine" | "manage">(
    !hasCaregiverProfile && isLeadership ? "manage" : "mine",
  );

  // Modal de acompanhamento / encaminhamento pastoral
  const [followUpTarget, setFollowUpTarget] = useState<{
    personId: string;
    personName: string;
    mode: "follow_up" | "pastoral_referral";
  } | null>(null);
  const [followUpNotes, setFollowUpNotes] = useState("");
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [isSubmittingFollowUp, setIsSubmittingFollowUp] = useState(false);

  // Modal de gestão de cuidador
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [selectedPersonId, setSelectedPersonId] = useState(churchPeopleOptions[0]?.personId ?? "");
  const [profileStatus, setProfileStatus] = useState<CaregiverProfileStatus>("approved");
  const [supervisorId, setSupervisorId] = useState("");
  const [maxCareLoad, setMaxCareLoad] = useState("5");
  const [trainingNotes, setTrainingNotes] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSubmittingProfile, setIsSubmittingProfile] = useState(false);

  useEffect(() => {
    if (!selectedPersonId && churchPeopleOptions.length > 0) {
      setSelectedPersonId(churchPeopleOptions[0].personId);
    }
  }, [churchPeopleOptions, selectedPersonId]);

  async function handleFollowUpSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!followUpTarget) return;

    setIsSubmittingFollowUp(true);
    setFollowUpError(null);

    const fd = new FormData();
    fd.set("person_id", followUpTarget.personId);
    fd.set("mode", followUpTarget.mode);
    fd.set("notes", followUpNotes);

    try {
      const res = await registerCaregiverFollowUpAction(fd);
      if (res?.error) {
        setFollowUpError(res.error);
      } else {
        setFollowUpTarget(null);
        setFollowUpNotes("");
        router.refresh();
      }
    } catch {
      setFollowUpError("Erro ao salvar registro de cuidado.");
    } finally {
      setIsSubmittingFollowUp(false);
    }
  }

  async function handleProfileSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmittingProfile(true);
    setProfileError(null);

    const fd = new FormData();
    fd.set("person_id", selectedPersonId);
    fd.set("status", profileStatus);
    if (supervisorId) fd.set("supervisor_person_id", supervisorId);
    fd.set("max_care_load", maxCareLoad);
    fd.set("training_notes", trainingNotes);

    try {
      const res = await upsertCaregiverProfileAction(fd);
      if (res?.error) {
        setProfileError(res.error);
      } else {
        setIsProfileModalOpen(false);
        setTrainingNotes("");
        router.refresh();
      }
    } catch {
      setProfileError("Erro ao salvar perfil do cuidador.");
    } finally {
      setIsSubmittingProfile(false);
    }
  }

  async function handleQuickStatusChange(profile: CaregiverProfileItem, newStatus: CaregiverProfileStatus) {
    setProfileError(null);
    const fd = new FormData();
    fd.set("person_id", profile.personId);
    fd.set("status", newStatus);
    if (profile.supervisorPersonId) fd.set("supervisor_person_id", profile.supervisorPersonId);
    fd.set("max_care_load", String(profile.maxCareLoad));
    if (profile.trainingNotes) fd.set("training_notes", profile.trainingNotes);
    const res = await upsertCaregiverProfileAction(fd);
    if (res?.error) {
      setProfileError(res.error);
      setIsProfileModalOpen(true);
      setSelectedPersonId(profile.personId);
      setProfileStatus(newStatus);
    } else {
      router.refresh();
    }
  }

  const displayedAssignments = activeTab === "mine" ? myAssignments : allAssignments;

  return (
    <div className="space-y-6">
      {/* BARRA DE ABAS */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={activeTab === "mine" ? "primary" : "outline"}
            size="sm"
            onClick={() => setActiveTab("mine")}
          >
            Meus Cuidados ({myAssignments.length})
          </Button>
          {isLeadership && (
            <Button
              type="button"
              variant={activeTab === "manage" ? "primary" : "outline"}
              size="sm"
              onClick={() => setActiveTab("manage")}
            >
              Gestão de Cuidadores ({caregiverProfiles.length})
            </Button>
          )}
        </div>

        {isLeadership && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setProfileError(null);
              setIsProfileModalOpen(true);
            }}
            className="flex items-center gap-1.5"
          >
            <UserPlus className="h-4 w-4" />
            Aprovar / Gerenciar Cuidador
          </Button>
        )}
      </div>

      {/* AVISO DE SIGILO E ESCOPO */}
      <Card className="border-slate-200 bg-white p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="text-xs text-[#122B4A]/75 leading-relaxed">
            <strong className="text-[#0B1D36]">Escopo Seguro de Cuidador de Referência:</strong> Cada cuidador aprovado acessa exclusivamente as pessoas ativamente vinculadas a si e informações operacionais de contato. Notas confidenciais de aconselhamento pastoral e a liderança primária da igreja permanecem protegidas e separadas.
          </div>
        </div>
      </Card>

      {/* ABA 1: MEUS CUIDADOS */}
      {activeTab === "mine" && (
        <section className="space-y-3">
          {myAssignments.length === 0 ? (
            <Card className="py-14 text-center">
              <HeartHandshake className="mx-auto h-10 w-10 text-[#122B4A]/25" />
              <h2 className="mt-4 text-lg font-black text-[#0B1D36]">
                Nenhuma pessoa vinculada ao seu cuidado no momento
              </h2>
              <p className="mt-1.5 text-sm text-[#122B4A]/60 max-w-md mx-auto">
                Quando a liderança designar um novo visitante ou membro para seu cuidado próximo, ele aparecerá aqui com o próximo contato previsto.
              </p>
            </Card>
          ) : (
            myAssignments.map((item) => (
              <Card key={item.assignmentId} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-black text-[#0B1D36]">
                      {item.personName}
                      {item.preferredName ? ` (${item.preferredName})` : ""}
                    </h3>
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                      Em cuidado ativo
                    </span>
                    {item.supervisorName && (
                      <span className="rounded-full bg-[#122B4A]/5 px-2.5 py-0.5 text-xs font-semibold text-[#122B4A]/75">
                        Supervisor: {item.supervisorName}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#122B4A]/65">
                    {item.phone && (
                      <span className="flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5" />
                        {item.phone}
                      </span>
                    )}
                    {item.email && (
                      <span className="flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5" />
                        {item.email}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#8B7139]" />
                      {item.nextOperationalContactAt
                        ? `Próximo contato: ${new Date(item.nextOperationalContactAt).toLocaleDateString("pt-BR")}`
                        : "Sem data pendente registrada"}
                    </span>
                  </div>

                  {item.handoffNotes && (
                    <p className="text-xs text-[#122B4A]/70 bg-slate-50 rounded-xl px-3 py-2 border border-slate-200">
                      <strong>Orientações de acolhimento:</strong> {item.handoffNotes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setFollowUpError(null);
                      setFollowUpNotes("");
                      setFollowUpTarget({
                        personId: item.personId,
                        personName: item.personName,
                        mode: "follow_up",
                      });
                    }}
                  >
                    Registrar Acompanhamento
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-amber-300 text-amber-900 hover:bg-amber-50 flex items-center gap-1"
                    onClick={() => {
                      setFollowUpError(null);
                      setFollowUpNotes("");
                      setFollowUpTarget({
                        personId: item.personId,
                        personName: item.personName,
                        mode: "pastoral_referral",
                      });
                    }}
                  >
                    <Send className="h-3.5 w-3.5" />
                    Encaminhamento Pastoral
                  </Button>
                </div>
              </Card>
            ))
          )}
        </section>
      )}

      {/* ABA 2: GESTÃO DE CUIDADORES E VÍNCULOS (LIDERANÇA) */}
      {activeTab === "manage" && isLeadership && (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-base font-black text-[#0B1D36]">Cuidadores de Referência Cadastrados</h2>
            {caregiverProfiles.length === 0 ? (
              <Card className="py-10 text-center text-sm text-[#122B4A]/60">
                Nenhum cuidador aprovado ainda. Clique em &ldquo;Aprovar / Gerenciar Cuidador&rdquo; acima para começar.
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {caregiverProfiles.map((cp) => {
                  const badge = STATUS_BADGE[cp.status];
                  return (
                    <Card key={cp.id} className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <Link
                            href={`/pessoas/${cp.personId}`}
                            className="text-base font-black text-[#0B1D36] hover:text-[#9B7C39]"
                          >
                            {cp.personName}
                          </Link>
                          <p className="text-xs text-[#122B4A]/60 mt-0.5">
                            Supervisor:{" "}
                            <strong className="text-[#0B1D36]">
                              {cp.supervisorName ?? "Não definido"}
                            </strong>
                          </p>
                        </div>
                        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs text-[#122B4A]/70 border-t border-[#122B4A]/10 pt-3">
                        <span>
                          Carga ativa: <strong>{cp.activeLoad}</strong> / {cp.maxCareLoad} pessoas
                        </span>
                        <div className="flex items-center gap-1.5">
                          {cp.status !== "approved" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleQuickStatusChange(cp, "approved")}
                            >
                              Aprovar
                            </Button>
                          )}
                          {cp.status === "approved" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-red-700 hover:bg-red-50"
                              onClick={() => handleQuickStatusChange(cp, "revoked")}
                            >
                              Revogar
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-black text-[#0B1D36]">
              Vínculos Ativos na Igreja ({displayedAssignments.length})
            </h2>
            {allAssignments.length === 0 ? (
              <Card className="py-8 text-center text-sm text-[#122B4A]/60">
                Nenhum vínculo ativo no momento. Designe um cuidador aprovado no Perfil 360° da pessoa.
              </Card>
            ) : (
              <div className="space-y-2.5">
                {allAssignments.map((item) => (
                  <Card key={item.assignmentId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-sm">
                      <Link href={`/pessoas/${item.personId}`} className="font-black text-[#0B1D36] hover:text-[#9B7C39]">
                        {item.personName}
                      </Link>
                      <p className="text-xs text-[#122B4A]/65 mt-0.5">
                        Cuidador: <strong>{item.caregiverName}</strong>
                        {item.supervisorName ? ` · Supervisor: ${item.supervisorName}` : ""}
                      </p>
                    </div>
                    <Button href={`/pessoas/${item.personId}`} variant="outline" size="sm">
                      Abrir Perfil 360°
                    </Button>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODAL DE REGISTRO DE ACOMPANHAMENTO / ENCAMINHAMENTO PASTORAL */}
      {followUpTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h3 className="text-base font-black text-[#0B1D36]">
                {followUpTarget.mode === "pastoral_referral"
                  ? "Solicitar Encaminhamento Pastoral"
                  : "Registrar Acompanhamento de Cuidado"}
              </h3>
              <button
                type="button"
                onClick={() => setFollowUpTarget(null)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleFollowUpSubmit} className="mt-4 space-y-4">
              {followUpError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{followUpError}</span>
                </div>
              )}

              <p className="text-xs text-[#122B4A]/70">
                Pessoa: <strong>{followUpTarget.personName}</strong>
              </p>

              {followUpTarget.mode === "pastoral_referral" && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Isso criará uma tarefa prioritária com visibilidade estrita ao supervisor e pastores da igreja.
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Resumo / Solicitação *
                </label>
                <textarea
                  required
                  rows={3}
                  maxLength={1000}
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none resize-none"
                  placeholder={
                    followUpTarget.mode === "pastoral_referral"
                      ? "Descreva brevemente o motivo do encaminhamento pastoral..."
                      : "Como foi o contato ou visita de acompanhamento?"
                  }
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFollowUpTarget(null)}
                  disabled={isSubmittingFollowUp}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmittingFollowUp}>
                  {isSubmittingFollowUp ? <LoaderCircle className="h-4 w-4 animate-spin" /> : "Confirmar Registro"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE GESTÃO DE CUIDADOR (LIDERANÇA) */}
      {isProfileModalOpen && isLeadership && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-4 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-[#9B7C39]" />
                <h3 className="text-base font-black text-[#0B1D36]">Aprovar / Gerenciar Cuidador</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleProfileSubmit} className="mt-4 space-y-4">
              {profileError && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{profileError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Pessoa da Igreja *
                  </label>
                  {churchPeopleOptions.length === 0 ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <p className="font-bold">
                        Nenhuma pessoa cadastrada ainda nesta igreja.
                      </p>
                      <p className="mt-1">
                        Cadastre a pessoa primeiro para aprová-la como cuidadora de referência.
                      </p>
                      <Link
                        href="/pessoas/nova"
                        className="mt-2 inline-flex items-center gap-1.5 font-extrabold text-[#0B1D36] underline underline-offset-2"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Cadastrar Nova Pessoa
                      </Link>
                    </div>
                  ) : (
                    <select
                      value={selectedPersonId}
                      onChange={(e) => setSelectedPersonId(e.target.value)}
                      className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                    >
                      {churchPeopleOptions.map((p) => (
                        <option key={p.personId} value={p.personId}>
                          {p.fullName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Status *
                  </label>
                  <select
                    value={profileStatus}
                    onChange={(e) => setProfileStatus(e.target.value as CaregiverProfileStatus)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                  >
                    <option value="approved">Aprovado</option>
                    <option value="pending">Pendente</option>
                    <option value="suspended">Suspenso</option>
                    <option value="revoked">Revogado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Limite de Cuidados (Carga)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={maxCareLoad}
                    onChange={(e) => setMaxCareLoad(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Supervisor Responsável (Opcional)
                  </label>
                  <select
                    value={supervisorId}
                    onChange={(e) => setSupervisorId(e.target.value)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                  >
                    <option value="">Sem supervisor específico</option>
                    {churchPeopleOptions.map((p) => (
                      <option key={p.personId} value={p.personId}>
                        {p.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Notas de Preparo / Treinamento (Opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={trainingNotes}
                  onChange={(e) => setTrainingNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none resize-none"
                  placeholder="Ex: Concluiu treinamento de acolhimento e escuta."
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsProfileModalOpen(false)}
                  disabled={isSubmittingProfile}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmittingProfile || !selectedPersonId}>
                  {isSubmittingProfile ? <LoaderCircle className="h-4 w-4 animate-spin" /> : "Salvar Cuidador"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
