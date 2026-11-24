"use client";

import { useState } from "react";
import { Edit2, Archive, RotateCcw, X, LoaderCircle, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { updateMinistry, toggleMinistryActive } from "./actions";

interface MinistryHeaderActionsProps {
  ministryId: string;
  initialName: string;
  initialDescription: string | null;
  isActive: boolean;
}

export function MinistryHeaderActions({
  ministryId,
  initialName,
  initialDescription,
  isActive,
}: MinistryHeaderActionsProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription ?? "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Informe o nome do ministério.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await updateMinistry(ministryId, {
        name,
        description: description.trim() ? description : null,
      });

      if (res?.error) {
        setError(res.error);
      } else {
        setIsEditing(false);
      }
    } catch {
      setError("Erro ao atualizar ministério.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleActive() {
    const actionLabel = isActive ? "arquivar" : "reativar";
    if (!confirm(`Deseja realmente ${actionLabel} este ministério?`)) return;

    setIsToggling(true);
    try {
      const res = await toggleMinistryActive(ministryId);
      if (res?.error) {
        alert(res.error);
      }
    } catch {
      alert("Erro ao alterar estado do ministério.");
    } finally {
      setIsToggling(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setName(initialName);
          setDescription(initialDescription ?? "");
          setError(null);
          setIsEditing(true);
        }}
        className="flex items-center gap-1.5"
      >
        <Edit2 className="h-3.5 w-3.5" />
        Editar
      </Button>

      <Button
        variant="outline"
        size="sm"
        disabled={isToggling}
        onClick={handleToggleActive}
        className={`flex items-center gap-1.5 ${
          isActive
            ? "text-red-700 hover:bg-red-50 hover:text-red-800"
            : "text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
        }`}
      >
        {isToggling ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
        ) : isActive ? (
          <Archive className="h-3.5 w-3.5" />
        ) : (
          <RotateCcw className="h-3.5 w-3.5" />
        )}
        {isActive ? "Arquivar" : "Reativar"}
      </Button>

      {isEditing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10">
              <h2 className="text-lg font-black text-[#0B1D36]">Editar Ministério</h2>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 flex flex-col gap-4">
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Nome do Ministério *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  required
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm font-semibold text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1">
                  Descrição
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={500}
                  rows={3}
                  className="w-full rounded-xl border border-[#122B4A]/20 p-2.5 text-sm text-[#0B1D36] focus:border-[#C4A35A] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsEditing(false)}
                  disabled={isSubmitting}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    "Salvar Alterações"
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
