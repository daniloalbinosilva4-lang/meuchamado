import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutGrid, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { MinistryForm } from "./MinistryForm";

export const dynamic = "force-dynamic";

export default async function MinistriesPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado");
  }

  const { context } = contextResult;
  const isAuthorized = ["owner", "administrator", "pastor"].includes(context.role);

  if (!isAuthorized) {
    redirect("/acesso-negado");
  }

  const [availableChurches, ministriesRes, membershipsRes] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    supabase
      .from("ministries")
      .select("id, name, description, is_active")
      .eq("church_id", context.churchId)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("ministry_memberships")
      .select("ministry_id")
      .eq("church_id", context.churchId)
      .eq("status", "active"),
  ]);

  const { data: ministriesData, error: ministriesError } = ministriesRes;
  const { data: membershipsData, error: membershipsError } = membershipsRes;
  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  if (ministriesError || membershipsError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-5">
        <Card className="max-w-xl text-center">
          <h1 className="text-2xl font-black text-[#0B1D36]">Não foi possível carregar os ministérios.</h1>
          <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">Tente novamente em alguns instantes.</p>
          <Button href="/central-pastoral" className="mt-6">Voltar à Central Pastoral</Button>
        </Card>
      </main>
    );
  }

  const ministries = ministriesData ?? [];
  const memberships = membershipsData ?? [];

  const countsByMinistry = memberships.reduce((acc, row) => {
    acc[row.ministry_id] = (acc[row.ministry_id] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={currentChurchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
    >
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        <PageHeader
          title="Ministérios"
          subtitle="Acompanhe onde cada pessoa está servindo e estruture as equipes da igreja."
          icon={<LayoutGrid className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="Serviço & Equipes"
          actions={<MinistryForm />}
        />

      <div className="w-full px-4 py-6 lg:px-6 space-y-6">
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-black text-[#0B1D36]">
              Equipes Ministeriais ({ministries.length})
            </h2>
            <p className="text-xs text-slate-600">
              Organize áreas de serviço, voluntários e liderança ministerial.
            </p>
          </div>
        </div>

        {ministries.length === 0 ? (
          <section className="mt-8">
            <Card className="py-14 text-center">
              <LayoutGrid className="mx-auto h-10 w-10 text-[#122B4A]/25" />
              <h2 className="mt-5 text-xl font-black text-[#0B1D36]">Nenhum ministério cadastrado</h2>
              <p className="mt-2 text-sm text-[#122B4A]/55 max-w-md mx-auto">
                Crie o primeiro ministério para começar a organizar as áreas de serviço da igreja.
              </p>
            </Card>
          </section>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ministries.map((ministry) => {
              const activeCount = countsByMinistry[ministry.id] || 0;
              return (
                <Link
                  key={ministry.id}
                  href={`/ministerios/${ministry.id}`}
                  className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A]/40 rounded-3xl"
                >
                  <Card className={`flex h-full flex-col transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md ${ministry.is_active ? '' : 'opacity-60'}`}>
                    <div className="p-5 flex-1">
                      <div className="flex items-start justify-between gap-4">
                        <h3 className="font-black text-lg text-[#0B1D36] truncate group-hover:text-[#C4A35A] transition-colors">{ministry.name}</h3>
                        <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          ministry.is_active
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-[#122B4A]/10 text-[#122B4A]/60'
                        }`}>
                          {ministry.is_active ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>
                      {ministry.description && (
                        <p className="mt-2 text-sm text-[#122B4A]/70 line-clamp-2">
                          {ministry.description}
                        </p>
                      )}
                    </div>
                    <div className="border-t border-slate-100 bg-slate-50/70 p-4 flex items-center justify-between mt-auto rounded-b-[22px]">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#122B4A]/60">
                        <Users className="h-4 w-4" />
                        {activeCount} {activeCount === 1 ? 'participante' : 'participantes'}
                      </div>
                      <div className="text-xs font-bold text-[#122B4A]/60 uppercase tracking-wider group-hover:text-[#C4A35A] transition-colors">
                        Ver detalhes &rarr;
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </main>
    </AuthenticatedShell>
  );
}
