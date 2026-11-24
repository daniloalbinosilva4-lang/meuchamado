"use client";

import { useState } from "react";
import { Edit2, Archive, X, LoaderCircle, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { updatePerson, archivePerson } from "../actions";

interface EditPersonModalProps {
  person: {
    id: string;
    full_name: string;
    preferred_name?: string | null;
    email?: string | null;
    phone?: string | null;
    city?: string | null;
    state?: string | null;
    situation: string;
  };
}

export function EditPersonModal({ person }: EditPersonModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleUpdate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    try {
      const res = await updatePerson(person.id, formData);
      if (res?.error) {
        setError(res.error);
      } else {
        setIsOpen(false);
      }
    } catch {
      setError("Erro ao atualizar dados da pessoa.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleArchive() {
    if (!confirm(`Deseja realmente arquivar ${person.full_name}? A pessoa não aparecerá nas listagens ativas.`)) {
      return;
    }

    setIsArchiving(true);
    try {
      const res = await archivePerson(person.id);
      if (res?.error) {
        alert(res.error);
      } else {
        setIsOpen(false);
      }
    } catch {
      alert("Erro ao arquivar pessoa.");
    } finally {
      setIsArchiving(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          setIsOpen(true);
        }}
        className="flex items-center gap-1.5"
      >
        <Edit2 className="h-3.5 w-3.5" />
        Editar Dados
      </Button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-person-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h2 id="edit-person-title" className="text-lg font-black text-[#0B1D36]">
                Editar Dados Pessoais
              </h2>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar modal de edição"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUpdate} className="mt-4 flex flex-col gap-4">
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Nome Completo *
                </label>
                <input
                  name="full_name"
                  type="text"
                  defaultValue={person.full_name}
                  required
                  maxLength={150}
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Nome Preferido
                </label>
                <input
                  name="preferred_name"
                  type="text"
                  defaultValue={person.preferred_name ?? ""}
                  maxLength={100}
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    E-mail
                  </label>
                  <input
                    name="email"
                    type="email"
                    defaultValue={person.email ?? ""}
                    maxLength={255}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Telefone
                  </label>
                  <input
                    name="phone"
                    type="tel"
                    defaultValue={person.phone ?? ""}
                    maxLength={30}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Situação
                </label>
                <select
                  name="situation"
                  defaultValue={person.situation}
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                >
                  <option value="active">Ativa</option>
                  <option value="visitor">Visitante</option>
                  <option value="member">Membro</option>
                  <option value="inactive">Inativa</option>
                  <option value="archived">Arquivada</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Cidade
                  </label>
                  <input
                    name="city"
                    type="text"
                    defaultValue={person.city ?? ""}
                    maxLength={100}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                    Estado (UF)
                  </label>
                  <input
                    name="state"
                    type="text"
                    defaultValue={person.state ?? ""}
                    maxLength={2}
                    className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm uppercase text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#122B4A]/10 mt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleArchive}
                  disabled={isArchiving || person.situation === "archived"}
                  className="text-red-700 hover:bg-red-50 flex items-center gap-1.5"
                >
                  {isArchiving ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Archive className="h-4 w-4" />
                  )}
                  Arquivar
                </Button>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsOpen(false)}
                    disabled={isSubmitting}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={isSubmitting}>
                    {isSubmitting ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : (
                      "Salvar"
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
