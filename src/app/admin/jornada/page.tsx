import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  Compass,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { ChurchSwitcher } from "@/components/auth/ChurchSwitcher";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  normalizeSmallGroupTerm,
} from "@/lib/small-group-term";
import {
  getChurchActiveJourneyModel,
  getChurchJourneyMilestones,
} from "@/lib/journey/church-journey-service";
import { JourneyManagementClient } from "./JourneyManagementClient";
import type { JourneyModel, JourneyMilestone } from "@/types/journey";

export const dynamic = "force-dynamic";

export default async function AdminJornadaPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect("/entrar");
  }

  const { context } = contextResult;

  // Autorização RBAC: Apenas owner, administrator e pastor
  if (!["owner", "administrator", "pastor"].includes(context.role)) {
    return (
      <main className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
        <header className="border-b border-[#122B4A]/10 bg-[#FFFCF7]">
          <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
            <Link
              href="/painel"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Meu Painel
            </Link>
          </div>
        </header>

        <div className="mx-auto max-w-2xl px-4 py-16 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <h1 className="mt-4 text-2xl font-black text-[#0B1D36]">
            Acesso Restrito à Liderança
          </h1>
          <p className="mt-2 text-sm text-[#122B4A]/70">
            A configuração da jornada ministerial é exclusiva para Administradores e Pastores da igreja. Seu papel atual ({context.role}) não possui permissão para gerenciar a trilha de crescimento.
          </p>
          <div className="mt-6">
            <Button href="/painel" variant="primary">
              Voltar ao Meu Painel
            </Button>
          </div>
        </div>
      </main>
    );
  }

  // Buscar dados da igreja ativa e igrejas elegíveis
  let churchName = "Sua Igreja";
  let smallGroupTerm = "Pequeno Grupo";

  const [churchResult, eligibleChurches] = await Promise.all([
    supabase
      .from("churches")
      .select("id, name, small_group_term")
      .eq("id", context.churchId)
      .maybeSingle(),
    getEligibleChurches(supabase, context.authUserId),
  ]);

  if (churchResult.error) {
    const fallbackChurch = await supabase
      .from("churches")
      .select("id, name")
      .eq("id", context.churchId)
      .maybeSingle();
    churchName = fallbackChurch.data?.name ?? "Sua Igreja";
  } else {
    churchName = churchResult.data?.name ?? "Sua Igreja";
    smallGroupTerm = normalizeSmallGroupTerm(
      (churchResult.data as { small_group_term?: string | null } | null)?.small_group_term,
    );
  }

  // Buscar modelo ativo usando o serviço canônico compartilhado com Perfil 360°
  const activeModel = await getChurchActiveJourneyModel(supabase, context.churchId);

  // Buscar marcos vinculados ao modelo com fallback resiliente a schema legado (sem is_archived)
  let activeMilestones: JourneyMilestone[] = [];
  let archivedMilestones: JourneyMilestone[] = [];

  if (activeModel) {
    const allModelMilestones = await getChurchJourneyMilestones(
      supabase,
      context.churchId,
      {
        modelId: activeModel.id,
        modelName: activeModel.name,
        smallGroupTerm,
        includeArchived: true,
      },
    ).catch(() => []);

    activeMilestones = allModelMilestones.filter(
      (milestone) => !milestone.is_archived && milestone.is_active !== false,
    );
    archivedMilestones = allModelMilestones.filter(
      (milestone) => milestone.is_archived,
    );
  }

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={churchName}
      userName={context.displayName}
    >
      <main className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <header className="border-b border-[#122B4A]/10 bg-[#FFFCF7]">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
          <div>
            <Link
              href="/admin"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Administração Geral
            </Link>

            <h1 className="mt-1 flex items-center gap-2 text-xl font-black text-[#0B1D36]">
              <Compass className="h-5 w-5 text-teal-700" />
              Editor da Jornada Ministerial
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Button href="/admin" variant="outline">
              Voltar à Administração
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <section className="mb-8">
          <ChurchSwitcher
            currentChurchId={context.churchId}
            currentChurchName={churchName}
            availableChurches={eligibleChurches}
          />

          <h2 className="mt-4 text-3xl font-black tracking-tight text-[#0B1D36] sm:text-4xl">
            A trilha espiritual da congregação.
          </h2>

          <p className="mt-2 max-w-3xl text-base leading-7 text-[#122B4A]/70">
            Defina e ordene os marcos ministeriais que conduzem cada visitante a se tornar um membro integrado, descobridor de dons e líder na igreja.
          </p>
        </section>

        <JourneyManagementClient
          churchId={context.churchId}
          churchName={churchName}
          userRole={context.role}
          initialSmallGroupTerm={smallGroupTerm}
          model={activeModel}
          activeMilestones={activeMilestones}
          archivedMilestones={archivedMilestones}
        />
      </div>
    </main>
    </AuthenticatedShell>
  );
}
