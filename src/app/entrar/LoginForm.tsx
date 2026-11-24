"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

type LoginFormProps = {
  redirectTo: string;
};

export function LoginForm({ redirectTo }: LoginFormProps) {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const supabase = createBrowserSupabaseClient();

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        const errorMsgLower = (error.message || "").toLowerCase();
        if (errorMsgLower.includes("email not confirmed")) {
          setErrorMessage(
            "E-mail ainda não confirmado. Verifique sua caixa de entrada para ativar sua conta.",
          );
        } else if (errorMsgLower.includes("invalid login credentials")) {
          setErrorMessage(
            "E-mail ou senha inválidos. Verifique suas credenciais ou cadastre sua igreja para criar uma conta de teste.",
          );
        } else {
          setErrorMessage(error.message || "E-mail ou senha inválidos.");
        }
        return;
      }

      // Navegação completa para sincronizar cookies de sessão do Supabase com o servidor Next.js sem exigir F5
      window.location.assign(redirectTo);
    } catch {
      setErrorMessage(
        "Não foi possível realizar o acesso. Verifique sua conexão e tente novamente.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-8 space-y-5">
      <div>
        <label
          htmlFor="email"
          className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
        >
          E-mail
        </label>

        <div className="relative mt-2">
          <Mail className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />

          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="seu.email@igreja.com"
            className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
          />
        </div>
      </div>

      <div>
        <label
          htmlFor="password"
          className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#0B1B32]/70"
        >
          Senha
        </label>

        <div className="relative mt-2">
          <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />

          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Digite sua senha"
            className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-12 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
          />

          <button
            type="button"
            onClick={() => setShowPassword((current) => !current)}
            aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
            className="absolute right-4 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#0B1B32]/50 transition hover:bg-[#0B1B32]/5 hover:text-[#0B1B32]"
          >
            {showPassword ? (
              <EyeOff className="h-5 w-5" />
            ) : (
              <Eye className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      <div className="text-right">
        <Link
          href="/recuperar-senha"
          className="text-sm font-bold text-[#8B6A24] transition hover:text-[#0B1B32]"
        >
          Esqueci minha senha
        </Link>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {errorMessage}
        </div>
      )}

      <Button
        type="submit"
        fullWidth
        size="lg"
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="h-5 w-5 animate-spin" />
            Entrando...
          </>
        ) : (
          "Entrar na plataforma"
        )}
      </Button>

      <div className="flex items-start gap-3 rounded-xl bg-[#F7F2E8] px-4 py-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#C89B3C]" />

        <p className="text-xs leading-5 text-[#0B1B32]/70">
          O acesso é restrito a pessoas autorizadas pela igreja. Seus dados de
          sessão são protegidos pelo Supabase.
        </p>
      </div>

      <div className="border-t border-[#0B1B32]/10 pt-4 text-center">
        <p className="text-xs text-[#0B1B32]/70">
          Primeiro acesso ou quer cadastrar sua igreja?{" "}
          <Link
            href="/cadastro-igreja"
            className="font-bold text-[#8B6A24] transition hover:text-[#0B1B32] hover:underline"
          >
            Cadastre sua igreja aqui
          </Link>
        </p>
      </div>
    </form>
  );
}
