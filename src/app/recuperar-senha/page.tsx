"use client";

import {
  type FormEvent,
  useEffect,
  useState,
} from "react";
import Link from "next/link";
import { CheckCircle2, LoaderCircle, Mail } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

const LEGACY_PRODUCTION_HOST = "meuchamado.org";
const CANONICAL_PRODUCTION_ORIGIN =
  "https://www.meuchamado.org";

function redirectLegacyProductionOrigin(): boolean {
  if (window.location.hostname !== LEGACY_PRODUCTION_HOST) {
    return false;
  }

  window.location.replace(
    `${CANONICAL_PRODUCTION_ORIGIN}/recuperar-senha`,
  );

  return true;
}

export default function RecoverPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [invalidRecoveryLink, setInvalidRecoveryLink] =
    useState(false);

  useEffect(() => {
    const query = new URLSearchParams(
      window.location.search,
    );
    const fragment = new URLSearchParams(
      window.location.hash.slice(1),
    );
    const hasInvalidLink =
      query.get("erro") === "link-invalido" ||
      query.has("error") ||
      fragment.has("error");

    if (!hasInvalidLink) return;

    window.history.replaceState(
      null,
      "",
      window.location.pathname,
    );

    const timer = window.setTimeout(() => {
      setInvalidRecoveryLink(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (redirectLegacyProductionOrigin()) {
      return;
    }

    setSubmitting(true);

    try {
      await fetch("/api/auth/recover-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
    } finally {
      setSubmitting(false);
      setCompleted(true);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center overflow-x-hidden bg-[#F7F2E8] px-5 py-10 text-[#0B1B32]">
      <Card className="w-full max-w-lg">
        <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#8B6A24]">
          Recuperação de acesso
        </p>
        <h1 className="mt-3 text-3xl font-black text-[#0B1B32]">
          Redefina sua senha
        </h1>
        <p className="mt-4 leading-7 text-[#0B1B32]/75">
          Informe seu e-mail. Por segurança, a resposta será a mesma exista ou não uma conta.
        </p>

        {invalidRecoveryLink && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            Este link de recuperação é inválido, expirou ou já foi usado. Solicite um novo link abaixo.
          </div>
        )}

        {completed ? (
          <div className="mt-7 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
            <CheckCircle2 className="h-8 w-8 text-emerald-700" />
            <p className="mt-3 font-bold">
              Se existir uma conta para este e-mail, enviaremos as instruções de recuperação.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label htmlFor="recoveryEmail" className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#0B1B32]/70">
                E-mail
              </label>
              <div className="relative mt-2">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#0B1B32]/40" />
                <input
                  id="recoveryEmail"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white pl-12 pr-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25"
                />
              </div>
            </div>
            <Button type="submit" fullWidth disabled={submitting}>
              {submitting ? <><LoaderCircle className="h-5 w-5 animate-spin" />Enviando...</> : "Enviar instruções"}
            </Button>
          </form>
        )}

        <Link href="/entrar" className="mt-6 inline-block text-sm font-bold text-[#8B6A24] hover:text-[#0B1B32]">
          Voltar ao login
        </Link>
      </Card>
    </main>
  );
}
