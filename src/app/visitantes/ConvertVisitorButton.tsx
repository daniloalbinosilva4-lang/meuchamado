"use client";

import { useState } from "react";
import { UserCheck, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { convertVisitorToMemberAction } from "./actions";

interface ConvertVisitorButtonProps {
  personId: string;
  personName: string;
}

export function ConvertVisitorButton({ personId, personName }: ConvertVisitorButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleConvert() {
    if (!confirm(`Deseja converter ${personName} em membro da igreja? Isso concluirá a etapa de visitante e criará o próximo passo de integração.`)) {
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await convertVisitorToMemberAction(personId);
      if (res?.error) {
        alert(res.error);
      }
    } catch {
      alert("Erro ao converter visitante em membro.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleConvert}
      disabled={isSubmitting}
      className="text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-1.5"
    >
      {isSubmitting ? (
        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <UserCheck className="h-3.5 w-3.5" />
      )}
      Converter em Membro
    </Button>
  );
}
