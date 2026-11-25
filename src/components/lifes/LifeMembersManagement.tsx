"use client";

import React, { useState, useTransition } from "react";
import {
  Users,
  UserPlus,
  Trash2,
  Search,
  Check,
  AlertCircle,
  Crown,
  Shield,
  Heart,
  Calendar,
  X,
  UserCheck,
  Loader2,
  ArrowRightLeft,
  ChevronDown,
} from "lucide-react";
import {
  addLifeMemberAction,
  removeLifeMemberAction,
  setLifeLeaderAction,
  setLifeSecondaryLeaderAction,
  setLifeAuxiliaryAction,
  updateLifeMemberRoleAction,
  createPersonAndAddToLifeAction,
} from "@/app/lifes/actions";

export interface LifeMemberItem {
  id: string; // ID da tabela life_members
  person_id: string;
  role: string;
  joined_at: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  photo_url?: string | null;
}

export interface AvailablePersonItem {
  id: string; // ID da tabela people
  full_name: string;
  phone?: string | null;
  email?: string | null;
  photo_url?: string | null;
}

interface LifeMembersManagementProps {
  lifeId: string;
  lifeName: string;
  leader?: { id: string; name: string } | null;
  secondaryLeader?: { id: string; name: string } | null;
  coLeader?: { id: string; name: string } | null;
  initialMembers: LifeMemberItem[];
  availablePeople: AvailablePersonItem[];
  smallGroupTerm?: {
    singular: string;
    plural: string;
  };
  canManage?: boolean;
  canManageLeader?: boolean;
}

const roleBadges: Record<string, { label: string; icon: any; className: string }> = {
  leader: {
    label: "Líder",
    icon: Crown,
    className: "bg-amber-100 text-amber-900 border-amber-300",
  },
  co_leader: {
    label: "Auxiliar",
    icon: Shield,
    className: "bg-blue-100 text-blue-900 border-blue-300",
  },
  host: {
    label: "Anfitrião",
    icon: Heart,
    className: "bg-purple-100 text-purple-900 border-purple-300",
  },
  member: {
    label: "Participante",
    icon: Users,
    className: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
};

export function LifeMembersManagement({
  lifeId,
  lifeName,
  leader,
  secondaryLeader,
  coLeader,
  initialMembers,
  availablePeople,
  smallGroupTerm,
  canManage = true,
  canManageLeader = true,
}: LifeMembersManagementProps) {
  const termSingular = smallGroupTerm?.singular ?? "Pequeno Grupo";

  // Estados locais
  const [members, setMembers] = useState<LifeMemberItem[]>(initialMembers);
  const [peopleList, setPeopleList] = useState<AvailablePersonItem[]>(availablePeople);
  const [currentLeader, setCurrentLeader] = useState<{ id: string; name: string } | null>(
    leader ?? null
  );
  const [currentSecondaryLeader, setCurrentSecondaryLeader] = useState<{
    id: string;
    name: string;
  } | null>(secondaryLeader ?? null);
  const [currentAuxiliary, setCurrentAuxiliary] = useState<{ id: string; name: string } | null>(
    coLeader ?? null
  );

  // Modais
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isLeaderModalOpen, setIsLeaderModalOpen] = useState(false);
  const [isSecondaryLeaderModalOpen, setIsSecondaryLeaderModalOpen] = useState(false);
  const [isAuxiliaryModalOpen, setIsAuxiliaryModalOpen] = useState(false);
  const [memberForRoleChange, setMemberForRoleChange] = useState<LifeMemberItem | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<LifeMemberItem | null>(null);

  // Modo de Adição: "existing" (Pessoa Existente) ou "new" (Cadastrar Nova Pessoa)
  const [addMode, setAddMode] = useState<"existing" | "new">("existing");

  // Formulário de Cadastro de Nova Pessoa diretamente no Life
  const [newFullName, setNewFullName] = useState("");
  const [newPreferredName, setNewPreferredName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newSituation, setNewSituation] = useState("active");
  const [newRole, setNewRole] = useState<string>("member");
  const [newPersonError, setNewPersonError] = useState<string | null>(null);

  // Filtros de busca em modais
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState<string>("member");
  const [selectedLeaderPersonId, setSelectedLeaderPersonId] = useState<string>("");
  const [selectedSecondaryLeaderPersonId, setSelectedSecondaryLeaderPersonId] =
    useState<string>("");
  const [selectedAuxiliaryPersonId, setSelectedAuxiliaryPersonId] = useState<string>("");

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [isPending, startTransition] = useTransition();

  // Conjunto de IDs já presentes na lista de membros do grupo
  const existingPersonIds = new Set(members.map((m) => m.person_id));

  // Filtra as pessoas disponíveis para adição de participantes
  const filteredPeople = peopleList.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const matchesName = p.full_name?.toLowerCase().includes(q);
    const matchesEmail = p.email?.toLowerCase().includes(q);
    const matchesPhone = p.phone?.includes(q);
    return matchesName || matchesEmail || matchesPhone;
  });

  function togglePersonSelection(personId: string) {
    if (existingPersonIds.has(personId)) return;
    setSelectedPersonIds((prev) =>
      prev.includes(personId)
        ? prev.filter((id) => id !== personId)
        : [...prev, personId]
    );
  }

  // =========================================================================
  // HANDLERS DE AÇÕES
  // =========================================================================

  // 1. Definir ou Substituir Líder Principal
  function handleConfirmLeader() {
    if (!selectedLeaderPersonId) return;

    const chosenPerson = availablePeople.find((p) => p.id === selectedLeaderPersonId);
    if (!chosenPerson) return;

    startTransition(async () => {
      setFeedback(null);
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("leader_person_id", selectedLeaderPersonId);

      const res = await setLifeLeaderAction(formData);

      if (res.error) {
        setFeedback({ type: "error", message: res.error });
      } else {
        const previousId = currentLeader?.id;

        // Atualiza estado do líder
        setCurrentLeader({ id: chosenPerson.id, name: chosenPerson.full_name });

        // Atualiza a lista de membros
        setMembers((prev) => {
          let foundNewLeader = false;
          const updated = prev.map((m) => {
            // Se for o líder anterior, vira membro comum
            if (previousId && m.person_id === previousId) {
              return { ...m, role: "member" };
            }
            // Se o novo líder já estava no grupo, vira líder
            if (m.person_id === chosenPerson.id) {
              foundNewLeader = true;
              return { ...m, role: "leader" };
            }
            return m;
          });

          // Se o novo líder não estava no grupo, adiciona-o
          if (!foundNewLeader) {
            updated.unshift({
              id: `leader-${chosenPerson.id}-${Date.now()}`,
              person_id: chosenPerson.id,
              role: "leader",
              joined_at: new Date().toISOString(),
              full_name: chosenPerson.full_name,
              phone: chosenPerson.phone,
              email: chosenPerson.email,
              photo_url: chosenPerson.photo_url,
            });
          }

          return updated;
        });

        // Se o novo líder era o auxiliar ou 2º líder, limpa o vínculo anterior
        if (currentAuxiliary?.id === chosenPerson.id) {
          setCurrentAuxiliary(null);
        }
        if (currentSecondaryLeader?.id === chosenPerson.id) {
          setCurrentSecondaryLeader(null);
        }

        setFeedback({
          type: "success",
          message: `${chosenPerson.full_name} agora é o 1º Líder deste grupo!`,
        });
        setIsLeaderModalOpen(false);
        setSelectedLeaderPersonId("");
      }
    });
  }

  // 1B. Definir, Alterar ou Remover 2º Líder (Casal / Coliderança)
  function handleConfirmSecondaryLeader(clear = false) {
    const chosenPerson = !clear
      ? peopleList.find((p) => p.id === selectedSecondaryLeaderPersonId)
      : null;

    if (!clear && !chosenPerson) return;

    startTransition(async () => {
      setFeedback(null);
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("secondary_leader_person_id", clear ? "" : selectedSecondaryLeaderPersonId);

      const res = await setLifeSecondaryLeaderAction(formData);

      if (res.error) {
        setFeedback({ type: "error", message: res.error });
      } else {
        const previousSecondaryId = res.previousSecondaryLeaderId ?? currentSecondaryLeader?.id;

        setMembers((prev) => {
          const updated = prev.map((m) => {
            if (previousSecondaryId && m.person_id === previousSecondaryId && m.person_id !== chosenPerson?.id) {
              return { ...m, role: "member" };
            }
            if (chosenPerson && m.person_id === chosenPerson.id) {
              return { ...m, role: "leader" };
            }
            return m;
          });

          if (chosenPerson && !updated.some((m) => m.person_id === chosenPerson.id)) {
            updated.unshift({
              id: `temp-sec-leader-${Date.now()}`,
              person_id: chosenPerson.id,
              role: "leader",
              joined_at: new Date().toISOString(),
              full_name: chosenPerson.full_name,
              phone: chosenPerson.phone,
              email: chosenPerson.email,
              photo_url: chosenPerson.photo_url,
            });
          }

          return updated;
        });

        if (chosenPerson) {
          setCurrentSecondaryLeader({ id: chosenPerson.id, name: chosenPerson.full_name });
          if (currentAuxiliary?.id === chosenPerson.id) {
            setCurrentAuxiliary(null);
          }
          setFeedback({
            type: "success",
            message: `${chosenPerson.full_name} agora é o 2º Líder deste grupo!`,
          });
        } else {
          setCurrentSecondaryLeader(null);
          setFeedback({
            type: "success",
            message: "2º Líder removido da liderança do grupo.",
          });
        }

        setIsSecondaryLeaderModalOpen(false);
        setSelectedSecondaryLeaderPersonId("");
      }
    });
  }

  // 2. Definir ou Adicionar Auxiliar
  function handleConfirmAuxiliary() {
    if (!selectedAuxiliaryPersonId) return;

    const chosenPerson = availablePeople.find((p) => p.id === selectedAuxiliaryPersonId);
    if (!chosenPerson) return;

    startTransition(async () => {
      setFeedback(null);
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("person_id", selectedAuxiliaryPersonId);

      const res = await setLifeAuxiliaryAction(formData);

      if (res.error) {
        setFeedback({ type: "error", message: res.error });
      } else {
        setCurrentAuxiliary({ id: chosenPerson.id, name: chosenPerson.full_name });

        // Atualiza lista de membros
        setMembers((prev) => {
          let found = false;
          const updated = prev.map((m) => {
            if (m.person_id === chosenPerson.id) {
              found = true;
              return { ...m, role: "co_leader" };
            }
            return m;
          });

          if (!found) {
            updated.push({
              id: `aux-${chosenPerson.id}-${Date.now()}`,
              person_id: chosenPerson.id,
              role: "co_leader",
              joined_at: new Date().toISOString(),
              full_name: chosenPerson.full_name,
              phone: chosenPerson.phone,
              email: chosenPerson.email,
              photo_url: chosenPerson.photo_url,
            });
          }
          return updated;
        });

        setFeedback({
          type: "success",
          message: `${chosenPerson.full_name} agora é Auxiliar deste grupo!`,
        });
        setIsAuxiliaryModalOpen(false);
        setSelectedAuxiliaryPersonId("");
      }
    });
  }

  // 3. Alterar Função de um Membro Existente
  function handleUpdateRole(memberId: string, newRole: string) {
    startTransition(async () => {
      setFeedback(null);
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("member_id", memberId);
      formData.set("role", newRole);

      const res = await updateLifeMemberRoleAction(formData);

      if (res.error) {
        setFeedback({ type: "error", message: res.error });
      } else {
        const targetMember = members.find((m) => m.id === memberId);
        setMembers((prev) =>
          prev.map((m) => (m.id === memberId ? { ...m, role: newRole } : m))
        );

        if (newRole === "co_leader" && targetMember) {
          setCurrentAuxiliary({ id: targetMember.person_id, name: targetMember.full_name });
        } else if (targetMember && currentAuxiliary?.id === targetMember.person_id) {
          setCurrentAuxiliary(null);
        }

        setFeedback({
          type: "success",
          message: `Função atualizada para ${roleBadges[newRole]?.label ?? newRole} com sucesso!`,
        });
        setMemberForRoleChange(null);
      }
    });
  }

  // 4. Inclusão de Participantes em Lote
  function handleAddMembers() {
    if (selectedPersonIds.length === 0) return;

    startTransition(async () => {
      setFeedback(null);
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("role", selectedRole);
      for (const id of selectedPersonIds) {
        formData.append("person_ids", id);
      }

      const res = await addLifeMemberAction(formData);

      if (res.error) {
        setFeedback({ type: "error", message: res.error });
      } else {
        const newlyAdded = availablePeople
          .filter((p) => selectedPersonIds.includes(p.id))
          .map((p) => ({
            id: `temp-${p.id}-${Date.now()}`,
            person_id: p.id,
            role: selectedRole,
            joined_at: new Date().toISOString(),
            full_name: p.full_name,
            phone: p.phone,
            email: p.email,
            photo_url: p.photo_url,
          }));

        setMembers((prev) => [...prev, ...newlyAdded]);

        if (selectedRole === "co_leader" && newlyAdded.length > 0 && !currentAuxiliary) {
          setCurrentAuxiliary({ id: newlyAdded[0].person_id, name: newlyAdded[0].full_name });
        }

        setFeedback({
          type: "success",
          message: `${selectedPersonIds.length === 1 ? "Participante adicionado" : `${selectedPersonIds.length} participantes adicionados`} com sucesso!`,
        });
        setIsAddModalOpen(false);
        setSelectedPersonIds([]);
        setSearchQuery("");
      }
    });
  }

  // 5. Cadastrar Nova Pessoa e Vincular Diretamente ao Life
  function handleCreateAndAddPerson(e: React.FormEvent) {
    e.preventDefault();
    if (!newFullName.trim()) {
      setNewPersonError("Informe o nome completo da pessoa.");
      return;
    }

    setNewPersonError(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("full_name", newFullName.trim());
      if (newPreferredName.trim()) formData.set("preferred_name", newPreferredName.trim());
      if (newEmail.trim()) formData.set("email", newEmail.trim());
      if (newPhone.trim()) formData.set("phone", newPhone.trim());
      formData.set("situation", newSituation);
      formData.set("role", newRole);

      const res = await createPersonAndAddToLifeAction(formData);

      if (res.error) {
        setNewPersonError(res.error);
        return;
      }

      if (res.success && res.person) {
        const newMemberItem: LifeMemberItem = {
          id: res.memberId || `new-${res.person.id}-${Date.now()}`,
          person_id: res.person.id,
          role: res.role,
          joined_at: new Date().toISOString(),
          full_name: res.person.full_name,
          phone: res.person.phone,
          email: res.person.email,
        };

        setMembers((prev) => [...prev, newMemberItem]);
        setPeopleList((prev) => [
          ...prev,
          {
            id: res.person.id,
            full_name: res.person.full_name,
            email: res.person.email,
            phone: res.person.phone,
          },
        ]);

        if (res.role === "co_leader" && !currentAuxiliary) {
          setCurrentAuxiliary({ id: res.person.id, name: res.person.full_name });
        }

        setFeedback({
          type: "success",
          message: `${res.person.full_name} foi cadastrado(a) na congregação e vinculado(a) a este grupo com sucesso!`,
        });

        // Limpa formulário e fecha o modal
        setNewFullName("");
        setNewPreferredName("");
        setNewEmail("");
        setNewPhone("");
        setNewSituation("active");
        setNewRole("member");
        setAddMode("existing");
        setIsAddModalOpen(false);
      }
    });
  }

  // 6. Remoção Segura de Participante
  function handleConfirmRemove() {
    if (!memberToRemove) return;

    startTransition(async () => {
      setFeedback(null);
      const formData = new FormData();
      formData.set("life_id", lifeId);
      formData.set("member_id", memberToRemove.id);

      const res = await removeLifeMemberAction(formData);

      if (res.error) {
        setFeedback({ type: "error", message: res.error });
      } else {
        setMembers((prev) => prev.filter((m) => m.id !== memberToRemove.id));

        if (currentAuxiliary?.id === memberToRemove.person_id) {
          setCurrentAuxiliary(null);
        }
        if (currentSecondaryLeader?.id === memberToRemove.person_id) {
          setCurrentSecondaryLeader(null);
        }

        setFeedback({
          type: "success",
          message: `${memberToRemove.full_name} foi removido(a) do grupo. Os dados cadastrais da pessoa permanecem 100% preservados na igreja.`,
        });
      }
      setMemberToRemove(null);
    });
  }

  return (
    <section aria-labelledby="participantes-title" className="space-y-6">
      {/* CABEÇALHO DA SEÇÃO DE LIDERANÇA E PARTICIPANTES */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl bg-white border border-[#122B4A]/10 p-6 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-6 w-6 text-[#9B7C39]" />
            <h2 id="participantes-title" className="text-xl font-black text-[#0B1D36]">
              Participantes e Liderança
            </h2>
          </div>
          <p className="mt-1 text-sm text-[#122B4A]/70">
            {lifeName} • {members.length}{" "}
            {members.length === 1 ? "pessoa vinculada" : "pessoas vinculadas"}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold text-[#122B4A]/80">
            {currentLeader ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900">
                <Crown className="h-3.5 w-3.5 text-amber-600" />
                1º Líder: <strong className="font-bold">{currentLeader.name}</strong>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/50 px-2.5 py-1 text-amber-800">
                <Crown className="h-3.5 w-3.5 text-amber-500" />
                Sem 1º líder definido
              </span>
            )}

            {currentSecondaryLeader ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1 text-amber-900">
                <Crown className="h-3.5 w-3.5 text-amber-600" />
                2º Líder: <strong className="font-bold">{currentSecondaryLeader.name}</strong>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-amber-300/80 bg-amber-50/30 px-2.5 py-1 text-amber-800/80">
                <Crown className="h-3.5 w-3.5 text-amber-500/80" />
                Sem 2º líder (opcional)
              </span>
            )}

            {currentAuxiliary ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-900">
                <Shield className="h-3.5 w-3.5 text-blue-600" />
                Auxiliar: <strong className="font-bold">{currentAuxiliary.name}</strong>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-blue-300 bg-blue-50/50 px-2.5 py-1 text-blue-800">
                <Shield className="h-3.5 w-3.5 text-blue-500" />
                Sem auxiliar definido
              </span>
            )}
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2.5">
            {canManageLeader && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setSelectedLeaderPersonId("");
                    setSearchQuery("");
                    setIsLeaderModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900 shadow-sm transition hover:bg-amber-100"
                >
                  <Crown className="h-4 w-4 text-amber-600" />
                  {currentLeader ? "Substituir 1º Líder" : "Definir 1º Líder"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setSelectedSecondaryLeaderPersonId(currentSecondaryLeader?.id ?? "");
                    setSearchQuery("");
                    setIsSecondaryLeaderModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300/80 bg-[#FFF8EB] px-4 py-2.5 text-sm font-bold text-amber-900 shadow-sm transition hover:bg-amber-100/70"
                >
                  <Crown className="h-4 w-4 text-amber-600" />
                  {currentSecondaryLeader ? "Alterar 2º Líder" : "Definir 2º Líder"}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSelectedAuxiliaryPersonId("");
                setSearchQuery("");
                setIsAuxiliaryModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm font-bold text-blue-900 shadow-sm transition hover:bg-blue-100"
            >
              <Shield className="h-4 w-4 text-blue-600" />
              {currentAuxiliary ? "Alterar Auxiliar" : "Definir Auxiliar"}
            </button>

            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSelectedPersonIds([]);
                setSearchQuery("");
                setSelectedRole("member");
                setAddMode("existing");
                setNewFullName("");
                setNewPreferredName("");
                setNewEmail("");
                setNewPhone("");
                setNewSituation("active");
                setNewRole("member");
                setNewPersonError(null);
                setIsAddModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#122B4A] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0B1D36] hover:shadow"
            >
              <UserPlus className="h-4 w-4" />
              Adicionar Pessoas
            </button>
          </div>
        )}
      </div>

      {/* FEEDBACK DE SUCESSO OU ERRO */}
      {feedback && (
        <div
          role="alert"
          className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-sm font-semibold transition-all ${
            feedback.type === "success"
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : "border-red-300 bg-red-50 text-red-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <Check className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="h-5 w-5 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-gray-400 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* LISTA OU EMPTY STATE */}
      {members.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#122B4A]/20 bg-[#FFFCF7] p-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#122B4A]/5 text-[#122B4A]/40">
            <Users className="h-7 w-7" />
          </div>
          <h3 className="mt-4 text-lg font-bold text-[#0B1D36]">
            Este {termSingular} ainda não possui participantes ou líderes cadastrados.
          </h3>
          <p className="mt-1 text-sm text-[#122B4A]/60 max-w-md mx-auto">
            Defina o líder principal e adicione membros cadastrados na igreja para acompanhar o desenvolvimento neste grupo.
          </p>

          {canManage && (
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {canManageLeader && (
                <button
                  type="button"
                  onClick={() => setIsLeaderModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-amber-700"
                >
                  <Crown className="h-4 w-4" />
                  Definir primeiro líder
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#8B7139] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#6F5A2D]"
              >
                <UserPlus className="h-4 w-4" />
                Adicionar primeiro participante
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#122B4A]/10 bg-white shadow-sm">
          <div className="divide-y divide-[#122B4A]/5">
            {members.map((member) => {
              const roleInfo = roleBadges[member.role] || roleBadges.member;
              const RoleIcon = roleInfo.icon;
              const isMainLeader = currentLeader?.id === member.person_id;
              const isSecondaryLeader = currentSecondaryLeader?.id === member.person_id;
              const isLeaderPosition = isMainLeader || isSecondaryLeader;

              return (
                <div
                  key={member.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:px-6 hover:bg-[#FFFCF7]/60 transition-colors"
                >
                  <div className="flex items-center gap-3.5">
                    {member.photo_url ? (
                      <img
                        src={member.photo_url}
                        alt={member.full_name}
                        className="h-11 w-11 rounded-full object-cover border border-[#122B4A]/10"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#122B4A]/10 font-bold text-[#122B4A]">
                        {member.full_name
                          .split(" ")
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join("")
                          .toUpperCase()}
                      </div>
                    )}

                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-[#0B1D36] text-base">
                          {member.full_name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${roleInfo.className}`}
                        >
                          <RoleIcon className="h-3 w-3" />
                          {roleInfo.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#122B4A]/60 mt-0.5">
                        {member.email && <span>{member.email}</span>}
                        {member.email && member.phone && <span>•</span>}
                        {member.phone && <span>{member.phone}</span>}
                        {member.joined_at && (
                          <>
                            <span>•</span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              Desde {new Date(member.joined_at).toLocaleDateString("pt-BR")}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2 sm:self-center self-end">
                      {/* Seletor rápido de papel (Apenas para não-líderes principais) */}
                      {!isLeaderPosition ? (
                        <div className="flex items-center gap-1.5">
                          <label htmlFor={`role-${member.id}`} className="sr-only">
                            Função de {member.full_name}
                          </label>
                          <select
                            id={`role-${member.id}`}
                            value={member.role}
                            disabled={isPending}
                            onChange={(e) => handleUpdateRole(member.id, e.target.value)}
                            className="rounded-lg border border-[#122B4A]/15 bg-white px-2.5 py-1.5 text-xs font-bold text-[#122B4A] hover:border-[#122B4A]/30 focus:outline-none focus:ring-1 focus:ring-[#8B7139]"
                            title="Alterar função neste grupo"
                          >
                            <option value="member">Participante</option>
                            <option value="co_leader">Auxiliar</option>
                            <option value="host">Anfitrião</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => setMemberToRemove(member)}
                            disabled={isPending}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-gray-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition"
                            title={`Remover ${member.full_name} do grupo`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                            {isMainLeader ? "1º Líder" : "2º Líder"}
                          </span>
                          {canManageLeader && (
                            <button
                              type="button"
                              onClick={() => {
                                setFeedback(null);
                                setSearchQuery("");
                                if (isMainLeader) {
                                  setSelectedLeaderPersonId("");
                                  setIsLeaderModalOpen(true);
                                } else {
                                  setSelectedSecondaryLeaderPersonId(currentSecondaryLeader?.id ?? "");
                                  setIsSecondaryLeaderModalOpen(true);
                                }
                              }}
                              className="text-xs font-bold text-[#8B7139] hover:underline"
                            >
                              {isMainLeader ? "Substituir" : "Alterar"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: DEFINIR OU SUBSTITUIR LÍDER PRINCIPAL                       */}
      {/* ===================================================================== */}
      {isLeaderModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="leader-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-[#122B4A]/10 space-y-5 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="leader-modal-title" className="text-lg font-black text-[#0B1D36]">
                    {currentLeader ? "Substituir Líder do Grupo" : "Definir Líder do Grupo"}
                  </h3>
                  <p className="text-xs font-semibold text-[#122B4A]/60">
                    Selecione uma pessoa cadastrada na igreja para liderar este {termSingular}.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsLeaderModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* AVISO DE SUBSTITUIÇÃO QUANDO JÁ HÁ LÍDER */}
            {currentLeader && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>Líder atual: {currentLeader.name}.</strong>
                  <p className="mt-0.5 text-amber-900/80">
                    Ao confirmar a substituição, {currentLeader.name} continuará no grupo como participante comum sem perda de histórico.
                  </p>
                </div>
              </div>
            )}

            {/* CAMPO DE BUSCA DE PESSOAS */}
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar por nome, e-mail ou telefone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-[#122B4A]/20 pl-10 pr-4 py-2 text-sm text-[#0B1D36] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* LISTA DE PESSOAS DISPONÍVEIS */}
            <div className="overflow-y-auto max-h-64 divide-y divide-[#122B4A]/5 rounded-xl border border-[#122B4A]/10">
              {filteredPeople.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#122B4A]/60 font-semibold">
                  Nenhuma pessoa cadastrada encontrada com esse termo de busca.
                </div>
              ) : (
                filteredPeople.map((person) => {
                  const isCurrentLeader = currentLeader?.id === person.id;
                  const isSelected = selectedLeaderPersonId === person.id;
                  const isAlreadyMember = existingPersonIds.has(person.id);

                  return (
                    <button
                      key={person.id}
                      type="button"
                      disabled={isCurrentLeader}
                      onClick={() => setSelectedLeaderPersonId(person.id)}
                      className={`w-full flex items-center justify-between p-3 text-left transition-colors ${
                        isCurrentLeader
                          ? "bg-gray-50 opacity-50 cursor-not-allowed"
                          : isSelected
                            ? "bg-amber-50/80 border-l-4 border-amber-600"
                            : "hover:bg-[#FFFCF7]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                            isSelected
                              ? "bg-amber-600 text-white"
                              : "bg-[#122B4A]/10 text-[#122B4A]"
                          }`}
                        >
                          {person.full_name
                            .split(" ")
                            .map((n) => n[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                        </div>

                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#0B1D36]">
                              {person.full_name}
                            </span>
                            {isAlreadyMember && !isCurrentLeader && (
                              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                                Já participa
                              </span>
                            )}
                            {isCurrentLeader && (
                              <span className="text-[10px] font-bold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded">
                                Líder atual
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-[#122B4A]/60">
                            {person.email && <span>{person.email}</span>}
                            {person.email && person.phone && <span>•</span>}
                            {person.phone && <span>{person.phone}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 ml-2">
                        {isSelected && <Check className="h-5 w-5 text-amber-600" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#122B4A]/10">
              <button
                type="button"
                onClick={() => setIsLeaderModalOpen(false)}
                className="rounded-xl border border-[#122B4A]/15 px-4 py-2.5 text-sm font-bold text-[#122B4A] hover:bg-gray-50"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={!selectedLeaderPersonId || isPending}
                onClick={handleConfirmLeader}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white shadow transition hover:bg-amber-700 disabled:opacity-50"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Definindo...
                  </>
                ) : (
                  <>
                    <Crown className="h-4 w-4" />
                    Confirmar Líder
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: DEFINIR OU ADICIONAR AUXILIAR                                */}
      {/* ===================================================================== */}
      {isAuxiliaryModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="aux-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-[#122B4A]/10 space-y-5 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-800">
                  <Shield className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="aux-modal-title" className="text-lg font-black text-[#0B1D36]">
                    {currentAuxiliary ? "Alterar Auxiliar do Grupo" : "Definir Auxiliar do Grupo"}
                  </h3>
                  <p className="text-xs font-semibold text-[#122B4A]/60">
                    Selecione uma pessoa cadastrada na igreja para atuar como Auxiliar neste {termSingular}.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsAuxiliaryModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* CAMPO DE BUSCA */}
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar por nome, e-mail ou telefone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-[#122B4A]/20 pl-10 pr-4 py-2 text-sm text-[#0B1D36] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* LISTA DE PESSOAS DISPONÍVEIS */}
            <div className="overflow-y-auto max-h-64 divide-y divide-[#122B4A]/5 rounded-xl border border-[#122B4A]/10">
              {filteredPeople.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#122B4A]/60 font-semibold">
                  Nenhuma pessoa cadastrada encontrada com esse termo de busca.
                </div>
              ) : (
                filteredPeople.map((person) => {
                  const isCurrentLeader = currentLeader?.id === person.id;
                  const isCurrentAux = currentAuxiliary?.id === person.id;
                  const isSelected = selectedAuxiliaryPersonId === person.id;
                  const isAlreadyMember = existingPersonIds.has(person.id);

                  return (
                    <button
                      key={person.id}
                      type="button"
                      disabled={isCurrentLeader || isCurrentAux}
                      onClick={() => setSelectedAuxiliaryPersonId(person.id)}
                      className={`w-full flex items-center justify-between p-3 text-left transition-colors ${
                        isCurrentLeader || isCurrentAux
                          ? "bg-gray-50 opacity-50 cursor-not-allowed"
                          : isSelected
                            ? "bg-blue-50/80 border-l-4 border-blue-600"
                            : "hover:bg-[#FFFCF7]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                            isSelected
                              ? "bg-blue-600 text-white"
                              : "bg-[#122B4A]/10 text-[#122B4A]"
                          }`}
                        >
                          {person.full_name
                            .split(" ")
                            .map((n) => n[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                        </div>

                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#0B1D36]">
                              {person.full_name}
                            </span>
                            {isCurrentLeader && (
                              <span className="text-[10px] font-bold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded">
                                Líder Principal
                              </span>
                            )}
                            {isCurrentAux && (
                              <span className="text-[10px] font-bold text-blue-900 bg-blue-100 px-1.5 py-0.5 rounded">
                                Auxiliar atual
                              </span>
                            )}
                            {isAlreadyMember && !isCurrentLeader && !isCurrentAux && (
                              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                                Já participa
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-[#122B4A]/60">
                            {person.email && <span>{person.email}</span>}
                            {person.email && person.phone && <span>•</span>}
                            {person.phone && <span>{person.phone}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 ml-2">
                        {isSelected && <Check className="h-5 w-5 text-blue-600" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#122B4A]/10">
              <button
                type="button"
                onClick={() => setIsAuxiliaryModalOpen(false)}
                className="rounded-xl border border-[#122B4A]/15 px-4 py-2.5 text-sm font-bold text-[#122B4A] hover:bg-gray-50"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={!selectedAuxiliaryPersonId || isPending}
                onClick={handleConfirmAuxiliary}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Definindo...
                  </>
                ) : (
                  <>
                    <Shield className="h-4 w-4" />
                    Confirmar Auxiliar
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2B: DEFINIR / ALTERAR / REMOVER 2º LÍDER (CASAL / COLIDERANÇA)  */}
      {/* ===================================================================== */}
      {isSecondaryLeaderModalOpen && canManageLeader && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-secondary-leader-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-[#122B4A]/10 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/70 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="modal-secondary-leader-title" className="text-lg font-extrabold text-[#0B1D36]">
                    {currentSecondaryLeader ? "Alterar 2º Líder (Casal)" : "Definir 2º Líder (Casal)"}
                  </h3>
                  <p className="text-xs text-[#122B4A]/70">
                    Opcional — ideal para casais ou coliderança neste {termSingular.toLowerCase()}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSecondaryLeaderModalOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                aria-label="Fechar modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {currentSecondaryLeader && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <span>
                    2º Líder atual: <strong>{currentSecondaryLeader.name}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleConfirmSecondaryLeader(true)}
                    className="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Remover 2º Líder
                  </button>
                </div>
              )}

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar pessoa da igreja..."
                  className="w-full rounded-xl border border-[#122B4A]/15 pl-10 pr-4 py-2.5 text-sm text-[#122B4A] focus:border-[#8B7139] focus:outline-none focus:ring-1 focus:ring-[#8B7139]"
                />
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-200">
                {peopleList
                  .filter(
                    (p) =>
                      p.id !== currentLeader?.id &&
                      (p.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        (p.email && p.email.toLowerCase().includes(searchQuery.toLowerCase())))
                  )
                  .map((person) => {
                    const isSelected = selectedSecondaryLeaderPersonId === person.id;
                    const isCurrentSec = currentSecondaryLeader?.id === person.id;

                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => setSelectedSecondaryLeaderPersonId(person.id)}
                        className={`w-full flex items-center justify-between p-3 text-left transition ${
                          isSelected
                            ? "bg-amber-50 text-amber-900"
                            : "hover:bg-gray-50 text-[#0B1D36]"
                        }`}
                      >
                        <div>
                          <p className="font-bold text-sm">{person.full_name}</p>
                          {person.email && <p className="text-xs text-gray-500">{person.email}</p>}
                        </div>
                        {isCurrentSec ? (
                          <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                            2º Líder Atual
                          </span>
                        ) : isSelected ? (
                          <Check className="h-5 w-5 text-amber-600" />
                        ) : null}
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-gray-100 bg-gray-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setIsSecondaryLeaderModalOpen(false)}
                className="rounded-xl px-4 py-2 text-sm font-bold text-gray-600 hover:bg-gray-200 transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  !selectedSecondaryLeaderPersonId ||
                  selectedSecondaryLeaderPersonId === currentSecondaryLeader?.id ||
                  isPending
                }
                onClick={() => handleConfirmSecondaryLeader(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50 transition"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Crown className="h-4 w-4" />
                    Confirmar 2º Líder
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: ADICIONAR PARTICIPANTES (EXISTENTE OU NOVA PESSOA)           */}
      {/* ===================================================================== */}
      {isAddModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl border border-[#122B4A]/10 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="add-modal-title" className="text-lg font-black text-[#0B1D36]">
                  Adicionar Pessoas ao {termSingular}
                </h3>
                <p className="text-xs font-semibold text-[#122B4A]/60">
                  Vincule membros já cadastrados ou registre uma nova pessoa diretamente na igreja.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* SELETOR DE ABAS: OPÇÃO A (PESSOA EXISTENTE) / OPÇÃO B (CADASTRAR NOVA PESSOA) */}
            <div className="flex border-b border-[#122B4A]/10">
              <button
                type="button"
                onClick={() => {
                  setAddMode("existing");
                  setNewPersonError(null);
                }}
                className={`flex items-center gap-2 pb-2.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
                  addMode === "existing"
                    ? "border-[#122B4A] text-[#122B4A]"
                    : "border-transparent text-[#122B4A]/50 hover:text-[#122B4A]"
                }`}
              >
                <Users className="h-4 w-4" />
                Pessoa Existente
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMode("new");
                  setNewPersonError(null);
                }}
                className={`flex items-center gap-2 pb-2.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
                  addMode === "new"
                    ? "border-[#122B4A] text-[#122B4A]"
                    : "border-transparent text-[#122B4A]/50 hover:text-[#122B4A]"
                }`}
              >
                <UserPlus className="h-4 w-4" />
                Cadastrar Nova Pessoa
              </button>
            </div>

            {/* CONTEÚDO DA OPÇÃO A: PESSOA EXISTENTE */}
            {addMode === "existing" && (
              <>
                {/* BUSCA */}
                <div className="relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Buscar por nome, e-mail ou telefone..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-xl border border-[#122B4A]/20 pl-10 pr-4 py-2 text-sm text-[#0B1D36] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#8B7139]"
                  />
                </div>

                {/* SELEÇÃO DO PAPEL INICIAL */}
                <div className="flex items-center gap-3 text-xs font-bold text-[#122B4A]">
                  <span>Função:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRole("member")}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        selectedRole === "member"
                          ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      Participante
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRole("co_leader")}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        selectedRole === "co_leader"
                          ? "bg-blue-100 text-blue-900 border border-blue-300"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      Auxiliar
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRole("host")}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        selectedRole === "host"
                          ? "bg-purple-100 text-purple-900 border border-purple-300"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      Anfitrião
                    </button>
                  </div>
                </div>

                {/* LISTAGEM COM SELEÇÃO MÚLTIPLA */}
                <div className="overflow-y-auto max-h-56 divide-y divide-[#122B4A]/5 rounded-xl border border-[#122B4A]/10">
                  {filteredPeople.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#122B4A]/60 font-semibold">
                      Nenhuma pessoa cadastrada encontrada com esse termo de busca.
                    </div>
                  ) : (
                    filteredPeople.map((person) => {
                      const isAlreadyMember = existingPersonIds.has(person.id);
                      const isSelected = selectedPersonIds.includes(person.id);

                      return (
                        <button
                          key={person.id}
                          type="button"
                          disabled={isAlreadyMember}
                          onClick={() => togglePersonSelection(person.id)}
                          className={`w-full flex items-center justify-between p-3 text-left transition-colors ${
                            isAlreadyMember
                              ? "bg-gray-50 opacity-50 cursor-not-allowed"
                              : isSelected
                                ? "bg-[#122B4A]/5 border-l-4 border-[#122B4A]"
                                : "hover:bg-[#FFFCF7]"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={isAlreadyMember}
                              onChange={() => {}}
                              className="h-4 w-4 rounded border-gray-300 text-[#122B4A] focus:ring-[#8B7139]"
                            />

                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-[#0B1D36]">
                                  {person.full_name}
                                </span>
                                {isAlreadyMember && (
                                  <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                                    Já participa
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-xs text-[#122B4A]/60">
                                {person.email && <span>{person.email}</span>}
                                {person.email && person.phone && <span>•</span>}
                                {person.phone && <span>{person.phone}</span>}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#122B4A]/10">
                  <span className="text-xs font-semibold text-[#122B4A]/70">
                    {selectedPersonIds.length}{" "}
                    {selectedPersonIds.length === 1 ? "selecionado" : "selecionados"}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddModalOpen(false)}
                      className="rounded-xl border border-[#122B4A]/15 px-4 py-2.5 text-sm font-bold text-[#122B4A] hover:bg-gray-50"
                    >
                      Cancelar
                    </button>

                    <button
                      type="button"
                      disabled={selectedPersonIds.length === 0 || isPending}
                      onClick={handleAddMembers}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2.5 text-sm font-bold text-white shadow transition hover:bg-[#0B1D36] disabled:opacity-50"
                    >
                      {isPending ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Adicionando...
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-4 w-4" />
                          Adicionar Selecionados
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* CONTEÚDO DA OPÇÃO B: CADASTRAR NOVA PESSOA DIRETAMENTE NO LIFE */}
            {addMode === "new" && (
              <form onSubmit={handleCreateAndAddPerson} className="space-y-3.5 overflow-y-auto">
                {newPersonError && (
                  <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-900 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{newPersonError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Nome Completo *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Ex: Maria da Silva"
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Como prefere ser chamado (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={newPreferredName}
                    onChange={(e) => setNewPreferredName(e.target.value)}
                    placeholder="Ex: Maria"
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                      E-mail (opcional)
                    </label>
                    <input
                      type="email"
                      maxLength={255}
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="exemplo@email.com"
                      className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                      Telefone / WhatsApp (opcional)
                    </label>
                    <input
                      type="tel"
                      maxLength={30}
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="(11) 99999-9999"
                      className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                      Situação na Igreja
                    </label>
                    <select
                      value={newSituation}
                      onChange={(e) => setNewSituation(e.target.value)}
                      className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    >
                      <option value="active">Ativa</option>
                      <option value="visitor">Visitante</option>
                      <option value="member">Membro</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                      Função no Grupo
                    </label>
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value)}
                      className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                    >
                      <option value="member">Participante</option>
                      <option value="co_leader">Auxiliar</option>
                      <option value="host">Anfitrião</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#122B4A]/10">
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(false)}
                    className="rounded-xl border border-[#122B4A]/15 px-4 py-2.5 text-sm font-bold text-[#122B4A] hover:bg-gray-50"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    disabled={!newFullName.trim() || isPending}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2.5 text-sm font-bold text-white shadow transition hover:bg-[#0B1D36] disabled:opacity-50"
                  >
                    {isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Cadastrando...
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-4 w-4" />
                        Cadastrar e Adicionar
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* DIÁLOGO DE CONFIRMAÇÃO DE REMOÇÃO                                     */}
      {/* ===================================================================== */}
      {memberToRemove && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-[#122B4A]/10 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100">
                <Trash2 className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-black text-[#0B1D36]">
                Remover participante?
              </h3>
            </div>

            <p className="text-sm text-[#122B4A]/80">
              Tem certeza que deseja remover <strong>{memberToRemove.full_name}</strong> deste {termSingular}?
            </p>

            <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3 text-xs text-blue-900 font-medium">
              💡 <strong>Garantia de Integridade:</strong> Apenas a associação com este grupo será desfeita. O cadastro de <strong>{memberToRemove.full_name}</strong> continua 100% ativo e preservado na igreja.
            </div>

            <div className="flex items-center justify-end gap-3 pt-3">
              <button
                type="button"
                onClick={() => setMemberToRemove(null)}
                className="rounded-xl border border-[#122B4A]/15 px-4 py-2 text-sm font-bold text-[#122B4A] hover:bg-gray-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleConfirmRemove}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-sm font-bold text-white shadow hover:bg-red-700 disabled:opacity-50"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Removendo...
                  </>
                ) : (
                  "Sim, remover"
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
