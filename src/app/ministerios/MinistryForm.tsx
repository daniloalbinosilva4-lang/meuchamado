"use client";

import { useState } from "react";
import { Plus, X, LoaderCircle, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { createMinistry } from "./actions";

export function MinistryForm() {
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) {
    return (
      <Button onClick={() => setIsOpen(true)}>
        <Plus className="mr-2 h-4 w-4" />
        Novo Ministério
      </Button>
    );
  }

  async function handleSubmit(formData: FormData) {
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await createMinistry(formData);

      if (result?.error) {
        setError(result.error);
      } else {
        setIsOpen(false);
        (document.getElementById("ministry-form") as HTMLFormElement)?.reset();
      }
    } catch (err: unknown) {
      console.error("Erro ao criar ministério:", err);
      setError("Não foi possível criar o ministério. Tente novamente mais tarde.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="p-6 mb-8 border-[#C4A35A]/30">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black text-[#0B1D36]">Criar novo ministério</h2>
        <button
          type="button"
          aria-label="Fechar formulário"
          onClick={() => setIsOpen(false)}
          className="rounded-full p-2 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <form id="ministry-form" action={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div className="flex items-start gap-3 rounded-xl bg-red-50 p-4 text-red-900">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <p className="text-sm font-medium">{error}</p>
          </div>
        )}

        <div>
          <label htmlFor="name" className="mb-2 block text-sm font-bold text-[#0B1D36]">
            Nome <span className="text-red-500">*</span>
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            maxLength={100}
            className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="Ex: Louvor, Kids, Recepção"
          />
        </div>

        <div>
          <label htmlFor="description" className="mb-2 block text-sm font-bold text-[#0B1D36]">
            Descrição
          </label>
          <textarea
            id="description"
            name="description"
            maxLength={500}
            rows={3}
            className="w-full rounded-xl border border-[#122B4A]/15 bg-white p-4 text-sm font-medium text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            placeholder="Opcional. Qual o propósito desta área?"
          />
        </div>

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => setIsOpen(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                Criando...
              </>
            ) : (
              "Salvar ministério"
            )}
          </Button>
        </div>
      </form>
    </Card>
  );
}
