"use client";

import { useState } from "react";
import { Plus, X, LoaderCircle, CircleAlert, ArrowUpCircle, ArrowDownCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { changeMinistryMembershipRole, endMinistryMembership, addPersonToMinistry } from "./actions";

type PersonOption = {
  id: string;
  name: string;
};

type MembershipRow = {
  id: string;
  person_id: string;
  role: string;
  joined_at: string;
  people: { full_name: string } | null;
};

type MembershipsManagementProps = {
  ministryId: string;
  memberships: MembershipRow[];
  availablePeople: PersonOption[];
};

export function MembershipsManagement({ ministryId, memberships, availablePeople }: MembershipsManagementProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState("member");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingMembershipId, setLoadingMembershipId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leaders = memberships
    .filter(m => m.role === "leader")
    .sort((a, b) => (a.people?.full_name || "").localeCompare(b.people?.full_name || "", "pt-BR"));

  const members = memberships
    .filter(m => m.role === "member")
    .sort((a, b) => (a.people?.full_name || "").localeCompare(b.people?.full_name || "", "pt-BR"));

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!personId) {
      setError("Selecione uma pessoa.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await addPersonToMinistry(ministryId, personId, role);
      if (result?.error) {
        setError(result.error);
      } else {
        setIsAdding(false);
        setPersonId("");
        setRole("member");
      }
    } catch (err: unknown) {
      console.error(err);
      setError("Não foi possível adicionar a pessoa.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleChangeRole(membershipId: string, newRole: "leader" | "member") {
    const confirmed = confirm(`Tem certeza que deseja alterar a função para ${newRole === 'leader' ? 'Líder' : 'Membro'}?`);
    if (!confirmed) return;

    setLoadingMembershipId(membershipId);
    try {
      const result = await changeMinistryMembershipRole(membershipId, newRole);
      if (result?.error) {
        alert(result.error);
      }
    } catch (err: unknown) {
      console.error(err);
      alert("Não foi possível alterar a função.");
    } finally {
      setLoadingMembershipId(null);
    }
  }

  async function handleEndMembership(membershipId: string) {
    const confirmed = confirm("Tem certeza que deseja encerrar a participação desta pessoa no ministério?");
    if (!confirmed) return;

    setLoadingMembershipId(membershipId);
    try {
      const result = await endMinistryMembership(membershipId);
      if (result?.error) {
        alert(result.error);
      }
    } catch (err: unknown) {
      console.error(err);
      alert("Não foi possível encerrar a participação.");
    } finally {
      setLoadingMembershipId(null);
    }
  }

  function renderList(title: string, list: MembershipRow[], isLeaderList: boolean) {
    return (
      <div className="mb-8">
        <h3 className="mb-4 text-xl font-black text-[#0B1D36]">{title}</h3>
        {list.length === 0 ? (
          <Card className="p-8 text-center text-[#122B4A]/55">
            Nenhum {isLeaderList ? "líder definido" : "membro ativo"}.
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {list.map(m => (
              <Card key={m.id} className="flex items-center justify-between p-4">
                <div>
                  <p className="font-bold text-[#0B1D36]">{m.people?.full_name || "Pessoa desconhecida"}</p>
                  <p className="text-xs font-semibold text-[#122B4A]/60">
                    Desde {new Date(m.joined_at).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {loadingMembershipId === m.id ? (
                    <div className="px-3 py-1.5 flex items-center justify-center">
                      <LoaderCircle className="h-4 w-4 animate-spin text-[#122B4A]/40" />
                    </div>
                  ) : (
                    <>
                      {isLeaderList ? (
                        <button
                          onClick={() => handleChangeRole(m.id, "member")}
                          className="rounded-lg border border-[#122B4A]/10 px-3 py-1.5 text-xs font-bold text-[#122B4A]/70 hover:bg-[#122B4A]/5"
                          title="Mudar para Membro"
                        >
                          <ArrowDownCircle className="h-4 w-4 sm:mr-1 inline" />
                          <span className="hidden sm:inline">Tornar Membro</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => handleChangeRole(m.id, "leader")}
                          className="rounded-lg border border-[#C4A35A]/30 bg-[#C4A35A]/10 px-3 py-1.5 text-xs font-bold text-[#9B7C39] hover:bg-[#C4A35A]/20"
                          title="Promover a Líder"
                        >
                          <ArrowUpCircle className="h-4 w-4 sm:mr-1 inline" />
                          <span className="hidden sm:inline">Promover a Líder</span>
                        </button>
                      )}

                      <button
                        onClick={() => handleEndMembership(m.id)}
                        className="rounded-lg p-2 text-red-600/70 hover:bg-red-50 hover:text-red-700"
                        title="Encerrar Participação"
                        aria-label="Encerrar Participação"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      {renderList("Liderança", leaders, true)}
      {renderList("Membros", members, false)}

      {!isAdding ? (
        <Button onClick={() => setIsAdding(true)} variant="outline">
          <Plus className="mr-2 h-4 w-4" />
          Adicionar pessoa
        </Button>
      ) : (
        <Card className="p-6 border-[#C4A35A]/30">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-black text-[#0B1D36]">Adicionar ao ministério</h3>
            <button
              type="button"
              aria-label="Fechar formulário"
              onClick={() => setIsAdding(false)}
              className="rounded-full p-2 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleAdd} className="flex flex-col gap-4">
            {error && (
              <div className="flex items-start gap-3 rounded-xl bg-red-50 p-4 text-red-900">
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <p className="text-sm font-medium">{error}</p>
              </div>
            )}

            <div>
              <label htmlFor="person" className="mb-2 block text-sm font-bold text-[#0B1D36]">
                Pessoa <span className="text-red-500">*</span>
              </label>
              <select
                id="person"
                value={personId}
                onChange={e => setPersonId(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              >
                <option value="">Selecione uma pessoa...</option>
                {availablePeople.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              {availablePeople.length === 0 && (
                <p className="mt-2 text-xs text-[#122B4A]/60">Nenhuma pessoa disponível para adicionar.</p>
              )}
            </div>

            <div>
              <label htmlFor="role" className="mb-2 block text-sm font-bold text-[#0B1D36]">
                Função <span className="text-red-500">*</span>
              </label>
              <select
                id="role"
                value={role}
                onChange={e => setRole(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              >
                <option value="member">Membro</option>
                <option value="leader">Líder</option>
              </select>
            </div>

            <div className="mt-2 flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setIsAdding(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || availablePeople.length === 0}>
                {isSubmitting ? (
                  <>
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                    Adicionando...
                  </>
                ) : (
                  "Adicionar"
                )}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
