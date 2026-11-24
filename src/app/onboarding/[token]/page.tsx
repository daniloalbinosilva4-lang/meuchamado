import Link from "next/link";
import { handleGetOnboardingSession } from "@/lib/onboarding/server-handlers";
import type { OnboardingSessionView } from "@/lib/onboarding/types";
import { OnboardingWorkspaceClient } from "./OnboardingWorkspaceClient";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ token: string }>;
};

export default async function ChurchOnboardingTokenPage({ params }: PageProps) {
  const { token } = await params;
  const response = await handleGetOnboardingSession(token);
  const data = (await response.json().catch(() => null)) as
    | { ok: true; session: OnboardingSessionView }
    | { error?: string; reason?: string }
    | null;

  if (!response.ok || !data || !("ok" in data) || !data.ok) {
    const reason = data && "reason" in data ? data.reason : undefined;
    const errorMessage =
      (data && "error" in data && data.error) ||
      "Não foi possível carregar este link de implantação.";

    const title =
      reason === "expired"
        ? "Link de Implantação Expirado"
        : reason === "revoked"
          ? "Link de Implantação Revogado"
          : "Link de Implantação Inválido";

    return (
      <main className="min-h-screen overflow-x-hidden bg-[#F7F2E8] px-4 py-12 text-[#0B1B32]">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-8 shadow-sm">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#C89B3C]/35 bg-[#F7F2E8] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#8B6A24]">
            Meu Chamado — Implantação
          </div>
          <h1 className="mt-4 text-2xl font-extrabold text-[#0B1B32]">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#0B1B32]/75">{errorMessage}</p>
          <p className="mt-4 text-xs text-[#0B1B32]/65">
            Solicite ao consultor ou administrador da igreja um novo link de onboarding para continuar sem perder os dados já importados.
          </p>
          <div className="mt-6">
            <Link
              href="/entrar"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0B1B32] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#13294B]"
            >
              Ir para Login
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return <OnboardingWorkspaceClient token={token} initialSession={data.session} />;
}
