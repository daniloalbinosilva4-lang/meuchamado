"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, LoaderCircle, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (password.length < 8) {
      setMessage("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== confirmation) {
      setMessage("As senhas informadas são diferentes.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/update-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(result.message);
      router.replace("/entrar");
      router.refresh();
    } catch {
      setMessage("Não foi possível redefinir a senha.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-7 space-y-5">
      <div>
        <label htmlFor="newPassword" className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.12em] text-[#0B1B32]/70">
          <LockKeyhole className="h-4 w-4 text-[#C89B3C]" /> Nova senha
        </label>
        <input id="newPassword" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-4 text-sm font-semibold text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25" />
      </div>
      <div>
        <label htmlFor="newPasswordConfirmation" className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#0B1B32]/70">Confirmar nova senha</label>
        <input id="newPasswordConfirmation" type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-4 text-sm font-semibold text-[#0B1B32] outline-none focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25" />
      </div>
      {message && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{message}</div>}
      <Button type="submit" fullWidth disabled={submitting}>
        {submitting ? <><LoaderCircle className="h-5 w-5 animate-spin" />Atualizando...</> : <><CheckCircle2 className="h-5 w-5" />Atualizar senha</>}
      </Button>
    </form>
  );
}
