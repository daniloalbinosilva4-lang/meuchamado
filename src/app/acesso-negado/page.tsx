import Link from "next/link";
import { ArrowLeft, ShieldX } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { SignOutButton } from "@/components/auth/SignOutButton";

export default function AccessDeniedPage() {
  return (
    <main className="flex min-h-screen items-center justify-center overflow-x-hidden bg-[#F7F2E8] px-5 py-12 text-[#0B1B32]">
      <section className="w-full max-w-[520px] rounded-[28px] border border-[#0B1B32]/12 bg-[#FFFCF7] p-7 text-center shadow-[0_25px_70px_rgba(11,27,50,0.10)] sm:p-10">
        <div className="flex justify-center">
          <Logo />
        </div>

        <div className="mx-auto mt-9 flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-700">
          <ShieldX className="h-8 w-8" />
        </div>

        <p className="mt-7 text-xs font-extrabold uppercase tracking-[0.18em] text-[#8B6A24]">
          Acesso não autorizado
        </p>

        <h1 className="mt-3 text-3xl font-black tracking-tight text-[#0B1B32]">
          Sua conta ainda não possui acesso a uma igreja.
        </h1>

        <p className="mt-5 leading-7 text-[#0B1B32]/75">
          O login foi reconhecido, mas não encontramos um vínculo ativo com uma
          igreja do Meu Chamado. Solicite a liberação ao administrador
          responsável.
        </p>

        <div className="mt-8 space-y-3">
          <SignOutButton mode="inline" />

          <Link
            href="/"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold text-[#0B1B32]/75 transition hover:bg-[#0B1B32]/5 hover:text-[#0B1B32]"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para o site
          </Link>
        </div>
      </section>
    </main>
  );
}