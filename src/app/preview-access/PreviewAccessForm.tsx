"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, ShieldCheck, ArrowRight, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { sanitizeNextRedirect } from "@/lib/auth/preview-barrier";

export function PreviewAccessForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next");
  const nextUrl = sanitizeNextRedirect(rawNext);

  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const res = await fetch("/api/preview-barrier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Senha incorreta. Tente novamente.");
        setIsLoading(false);
        return;
      }

      // Sucesso: redireciona para a página pretendida
      router.push(nextUrl);
      router.refresh();
    } catch {
      setError("Erro de conexão ao validar o acesso. Tente novamente.");
      setIsLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      <div>
        <label
          htmlFor="preview-password"
          className="block text-xs font-black uppercase tracking-wider text-[#122B4A]/60"
        >
          Senha de Acesso de Homologação
        </label>
        <div className="relative mt-2">
          <input
            id="preview-password"
            type="password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Digite a senha de homologação..."
            className="w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 py-3.5 text-sm font-semibold text-[#0B1D36] placeholder-[#122B4A]/30 outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
          />
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-[#122B4A]/30">
            <Lock className="h-4 w-4" />
          </div>
        </div>
      </div>

      <Button
        type="submit"
        disabled={isLoading || !password.trim()}
        className="w-full justify-center gap-2 py-3.5 text-sm font-extrabold"
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Validando acesso...
          </>
        ) : (
          <>
            Liberar Ambiente
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </Button>

      <div className="flex items-center justify-center gap-2 pt-2 text-[11px] font-semibold text-[#122B4A]/40">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
        <span>Ambiente isolado conectado ao Supabase Staging</span>
      </div>
    </form>
  );
}
