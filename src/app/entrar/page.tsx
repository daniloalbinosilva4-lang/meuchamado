import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { LoginForm } from "./LoginForm";

type SignInPageProps = {
  searchParams: Promise<{
    redirectTo?: string | string[];
  }>;
};

function getSafeRedirect(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (typeof candidate !== "string") {
    return "/central-pastoral";
  }

  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    trimmed.includes("://")
  ) {
    return "/central-pastoral";
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return "/central-pastoral";
    }

    if (
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//") ||
      parsed.pathname === "/entrar"
    ) {
      return "/central-pastoral";
    }

    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/central-pastoral";
  }
}

export default async function SignInPage({
  searchParams,
}: SignInPageProps) {
  const parameters = await searchParams;
  const redirectTo = getSafeRedirect(parameters.redirectTo);

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
      <div className="grid min-h-screen lg:grid-cols-[0.95fr_1.05fr]">
        <section className="flex items-center justify-center px-5 py-12 sm:px-8">
          <div className="w-full max-w-[470px]">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0B1B32]/70 transition hover:text-[#0B1B32]"
            >
              <ArrowLeft className="h-4 w-4 text-[#C89B3C]" />
              Voltar para o site
            </Link>

            <div className="mt-10 rounded-[28px] border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-[0_25px_70px_rgba(11,27,50,0.10)] sm:p-9">
              <Logo showTagline />

              <div className="mt-9">
                <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#8B6A24]">
                  Acesso à plataforma
                </p>

                <h1 className="mt-3 text-3xl font-black tracking-tight text-[#0B1B32] sm:text-4xl">
                  Bem-vindo ao Meu Chamado.
                </h1>

                <p className="mt-4 leading-7 text-[#0B1B32]/75">
                  Entre para acompanhar pessoas, jornadas, próximos passos e
                  recomendações ministeriais.
                </p>
              </div>

              <LoginForm redirectTo={redirectTo} />
            </div>
          </div>
        </section>

        <section className="relative hidden overflow-hidden bg-[#0B1B32] p-12 text-white lg:flex lg:items-center">
          <div
            aria-hidden="true"
            className="absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#C89B3C]/18 blur-3xl"
          />

          <div
            aria-hidden="true"
            className="absolute -bottom-40 -left-40 h-[480px] w-[480px] rounded-full bg-white/5 blur-3xl"
          />

          <div className="relative mx-auto max-w-xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-4 py-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#C89B3C]">
              <Sparkles className="h-4 w-4" />
              Inteligência com propósito
            </span>

            <h2 className="mt-8 text-5xl font-black leading-[1.08] tracking-tight">
              Toda pessoa possui uma jornada.
            </h2>

            <p className="mt-6 text-xl leading-9 text-white/75">
              O Meu Chamado ajuda sua igreja a enxergar quem precisa de cuidado,
              quem está crescendo e qual deve ser o próximo passo.
            </p>

            <div className="mt-10 grid gap-4">
              {[
                "Pessoas antes de processos.",
                "Próximos passos claros para cada jornada.",
                "Inteligência que apoia, sem substituir, o cuidado humano.",
              ].map((message) => (
                <div
                  key={message}
                  className="rounded-2xl border border-white/12 bg-white/[0.06] px-5 py-4 font-semibold text-white/90"
                >
                  {message}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}