import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { MODULES_REGISTRY } from "@/lib/modules";

export const dynamic = "force-dynamic";

export default async function PainelPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated"
        ? "/entrar"
        : "/acesso-negado",
    );
  }

  const { context } = contextResult;

  const availableModules = MODULES_REGISTRY.filter((module) => {
    if (!module.allowedRoles) {
      return true;
    }
    return module.allowedRoles.includes(context.role);
  }).sort((a, b) => a.order - b.order);

  return (
    <main className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <header className="border-b border-[#122B4A]/10 bg-[#FFFCF7]">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href="/"
              className="text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              Meu Chamado
            </Link>

            <h1 className="mt-1 text-xl font-black text-[#0B1D36]">
              Seu painel
            </h1>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <section>
          <h2 className="text-3xl font-black tracking-tight text-[#0B1D36] sm:text-4xl">
            Módulos
          </h2>
          <p className="mt-3 max-w-2xl text-lg leading-8 text-[#122B4A]/65">
            Acesse as principais áreas do Meu Chamado e acompanhe o desenvolvimento das pessoas da sua igreja.
          </p>
        </section>

        {availableModules.length === 0 ? (
          <section className="mt-8">
            <Card className="py-14 text-center">
              <CircleAlert className="mx-auto h-10 w-10 text-[#122B4A]/25" />
              <h2 className="mt-5 text-xl font-black text-[#0B1D36]">
                Nenhum módulo disponível
              </h2>
              <p className="mt-2 text-sm text-[#122B4A]/55">
                Nenhum módulo está disponível para seu perfil no momento.
              </p>
            </Card>
          </section>
        ) : (
          <section className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {availableModules.map((module) => {
              const Icon = module.icon;
              return (
                <Link
                  key={module.id}
                  href={module.href}
                  className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A]/40 rounded-3xl"
                >
                  <Card className="flex h-full flex-col transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md">
                    <div className="p-6 flex-1 flex flex-col gap-4">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                        <Icon className="h-6 w-6" />
                      </div>
                      <div>
                        <h3 className="font-black text-lg text-[#0B1D36] group-hover:text-[#C4A35A] transition-colors">
                          {module.name}
                        </h3>
                        <p className="mt-2 text-sm leading-6 text-[#122B4A]/70">
                          {module.description}
                        </p>
                      </div>
                    </div>
                    <div className="border-t border-[#122B4A]/10 bg-[#FFFCF7] p-4 flex justify-end mt-auto rounded-b-[22px]">
                      <div className="text-xs font-bold text-[#122B4A]/60 uppercase tracking-wider group-hover:text-[#C4A35A] transition-colors">
                        Acessar &rarr;
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </section>
        )}
      </div>
    </main>
  );
}
