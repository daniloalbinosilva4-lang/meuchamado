"use client";

import { useState } from "react";
import { Plus, X, LoaderCircle, CircleAlert, HeartHandshake } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { createLifeAction } from "@/app/lifes/actions";

interface LifeFormProps {
  smallGroupTerm?: {
    singular: string;
    plural: string;
  };
}

export function LifeForm({ smallGroupTerm }: LifeFormProps) {
  const termSingular = smallGroupTerm?.singular ?? "Pequeno Grupo";

  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) {
    return (
      <Button onClick={() => setIsOpen(true)}>
        <Plus className="mr-2 h-4 w-4" />
        Novo {termSingular}
      </Button>
    );
  }

  async function handleSubmit(formData: FormData) {
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await createLifeAction(formData);

      if (result?.error) {
        setError(result.error);
      } else {
        setIsOpen(false);
        (document.getElementById("life-form") as HTMLFormElement)?.reset();
      }
    } catch (err: unknown) {
      console.error("Erro ao cadastrar grupo:", err);
      setError("Não foi possível cadastrar o grupo. Tente novamente mais tarde.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="p-6 mb-8 border-[#C4A35A]/30">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <HeartHandshake className="h-5 w-5 text-[#9B7C39]" />
          <h2 className="text-lg font-black text-[#0B1D36]">
            Cadastrar {termSingular}
          </h2>
        </div>
        <button
          type="button"
          aria-label="Fechar formulário"
          onClick={() => setIsOpen(false)}
          className="rounded-full p-2 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <form id="life-form" action={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div className="flex items-start gap-3 rounded-xl bg-red-50 p-4 text-red-900">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <p className="text-sm font-medium">{error}</p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="name" className="mb-2 block text-sm font-bold text-[#0B1D36]">
              Nome do {termSingular} <span className="text-red-500">*</span>
            </label>
            <input
              id="name"
              name="name"
              type="text"
              required
              maxLength={120}
              className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              placeholder={`Ex: ${termSingular} Betel, Alpha, Esperança`}
            />
          </div>

          <div>
            <label htmlFor="neighborhood" className="mb-2 block text-sm font-bold text-[#0B1D36]">
              Bairro / Região
            </label>
            <input
              id="neighborhood"
              name="neighborhood"
              type="text"
              maxLength={100}
              className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              placeholder="Ex: Centro, Jardim das Flores"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="meeting_day" className="mb-2 block text-sm font-bold text-[#0B1D36]">
              Dia do Encontro
            </label>
            <select
              id="meeting_day"
              name="meeting_day"
              defaultValue="quarta"
              className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              <option value="terca">Terça-feira</option>
              <option value="quarta">Quarta-feira</option>
              <option value="quinta">Quinta-feira</option>
              <option value="sexta">Sexta-feira</option>
              <option value="sabado">Sábado</option>
              <option value="domingo">Domingo</option>
              <option value="segunda">Segunda-feira</option>
            </select>
          </div>

          <div>
            <label htmlFor="meeting_time" className="mb-2 block text-sm font-bold text-[#0B1D36]">
              Horário
            </label>
            <input
              id="meeting_time"
              name="meeting_time"
              type="text"
              defaultValue="20:00"
              placeholder="Ex: 19:30, 20:00"
              className="min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 mt-4 pt-4 border-t border-[#122B4A]/10">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setIsOpen(false)}
            disabled={isSubmitting}
          >
            Cancelar
          </Button>

          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                Salvando...
              </>
            ) : (
              `Cadastrar ${termSingular}`
            )}
          </Button>
        </div>
      </form>
    </Card>
  );
}
