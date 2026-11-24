"use client";

import { useState } from "react";
import { ShieldOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { revokeVisitorConsentAction } from "./actions";

interface RevokeConsentButtonProps {
  personId: string;
  personName: string;
}

export function RevokeConsentButton({ personId, personName }: RevokeConsentButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleRevoke() {
    const reason = prompt(
      `Deseja revogar a autorização de contato de ${personName}? (LGPD)\n\nIsso cancelará eventuais tarefas pendentes de acolhimento.\nInforme o motivo (opcional):`
    );
    if (reason === null) {
      return; // Cancelado pelo usuário
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.set("person_id", personId);
      formData.set("notes", reason.trim() || "Solicitado pelo titular");

      const res = await revokeVisitorConsentAction(formData);
      if (res?.error) {
        alert(res.error);
      }
    } catch {
      alert("Erro ao revogar autorização de contato.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleRevoke}
      disabled={isSubmitting}
      className="text-red-700 hover:bg-red-50 hover:text-red-800 flex items-center gap-1.5 text-xs"
      title="Revogar autorização de contato (LGPD)"
    >
      {isSubmitting ? (
        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <ShieldOff className="h-3.5 w-3.5" />
      )}
      Revogar Contato
    </Button>
  );
}
