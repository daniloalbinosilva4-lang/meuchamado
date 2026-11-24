import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, UserPlus } from "lucide-react";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { Card } from "@/components/ui/Card";
import {
  getEligibleChurches,
  resolveCurrentChurchContext,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getChurchJourneyMilestones,
  getChurchSmallGroupTerm,
} from "@/lib/journey/church-journey-service";
import { NewPersonFormClient } from "./NewPersonFormClient";

export const dynamic = "force-dynamic";

export default async function NovaPessoaPage() {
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
  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    redirect("/acesso-negado");
  }

  const [availableChurches, smallGroupTerm, milestones] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    getChurchSmallGroupTerm(supabase, context.churchId),
    getChurchJourneyMilestones(supabase, context.churchId, {
      includeArchived: false,
    }).catch(() => []),
  ]);

  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ??
    "Sua Igreja";

  const journeyMilestones = milestones
    .filter((m) => !m.is_archived && m.is_active !== false)
    .map((m) => ({
      id: m.id,
      name: m.display_name,
      internalKey: m.internal_key,
      completionType: m.completion_type ?? null,
    }));

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={currentChurchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
    >
      <main className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex min-h-20 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div>
              <Link
                href="/painel"
                className="inline-flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
              >
                <ArrowLeft className="h-4 w-4" />
                Visão Geral
              </Link>
              <h1 className="mt-1 flex items-center gap-2 text-xl font-black text-[#0B1D36]">
                <UserPlus className="h-5 w-5 text-[#9B7C39]" />
                Cadastrar Nova Pessoa
              </h1>
            </div>

            <Link
              href="/pessoas"
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#0B1D36] transition hover:bg-slate-50"
            >
              Ver lista de pessoas
            </Link>
          </div>
        </header>

        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          <Card className="border-slate-200 bg-white">
            <NewPersonFormClient
              churchName={currentChurchName}
              smallGroupTerm={smallGroupTerm}
              journeyMilestones={journeyMilestones}
            />
          </Card>
        </div>
      </main>
    </AuthenticatedShell>
  );
}
