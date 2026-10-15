import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  verifyPlatformOperator,
  type SupabaseAuthClientLike,
  type SupabaseAdminClientLike,
} from "@/lib/auth/platform-operator";
import { Card } from "@/components/ui/Card";
import { PlatformChurchesManager, type PlatformChurchItem } from "./PlatformChurchesManager";

export const dynamic = "force-dynamic";

export default async function PlatformChurchesPage() {
  const supabase = await createServerSupabaseClient();
  let admin;
  try {
    admin = createAdminSupabaseClient();
  } catch {
    return (
      <main className="min-h-screen bg-[#F6F2E9] p-6 text-[#0B1D36]">
        <div className="mx-auto max-w-xl">
          <Card variant="default">
            <h1 className="text-xl font-bold text-red-700">Erro de Configuração</h1>
            <p className="mt-2 text-sm text-gray-700">
              O cliente administrativo da plataforma não pôde ser inicializado.
            </p>
          </Card>
        </div>
      </main>
    );
  }

  const operatorRes = await verifyPlatformOperator(
    supabase as unknown as SupabaseAuthClientLike,
    admin as unknown as SupabaseAdminClientLike
  );

  if (!operatorRes.ok) {
    if (operatorRes.reason === "unauthenticated") {
      redirect("/entrar?redirectTo=/platform/churches");
    }
    return (
      <main className="min-h-screen bg-[#F6F2E9] p-6 text-[#0B1D36]">
        <div className="mx-auto max-w-xl">
          <Card variant="default">
            <h1 className="text-xl font-bold text-[#122B4A]">Acesso Restrito</h1>
            <p className="mt-2 text-sm text-gray-700">
              Esta área administrativa é restrita a operadores autorizados da plataforma. Sua conta não possui permissão ativa.
            </p>
          </Card>
        </div>
      </main>
    );
  }

  // Consulta das igrejas criadas recentemente pelo onboarding da plataforma
  let initialChurches: PlatformChurchItem[] = [];
  try {
    const { data: onboardings } = await admin
      .from("platform_church_onboardings")
      .select(`
        id,
        church_id,
        membership_id,
        church_name_normalized,
        invited_email_normalized,
        display_name_normalized,
        requires_password,
        created_at
      `)
      .order("created_at", { ascending: false })
      .limit(50);

    const items = (onboardings as Array<Record<string, unknown>>) || [];
    const churchIds = items.map((i) => i.church_id);
    const membershipIds = items.map((i) => i.membership_id);

    if (items.length > 0) {
      const [membershipsRes, dispatchesRes, churchesRes] = await Promise.all([
        admin
          .from("church_memberships")
          .select("id, status, accepted_at")
          .in("id", membershipIds),
        admin
          .from("platform_church_owner_invitation_dispatches")
          .select(
            "membership_id, dispatch_status, last_attempt_at, cooldown_until, lease_expires_at"
          )
          .in("membership_id", membershipIds),
        admin.from("churches").select("id, name, status").in("id", churchIds),
      ]);

      const memMap = new Map(
        ((membershipsRes?.data as Array<Record<string, unknown>>) || []).map((m) => [m.id, m])
      );
      const dispMap = new Map(
        ((dispatchesRes?.data as Array<Record<string, unknown>>) || []).map((d) => [d.membership_id, d])
      );
      const churchMap = new Map(
        ((churchesRes?.data as Array<Record<string, unknown>>) || []).map((c) => [c.id, c])
      );

      initialChurches = items.map((item) => {
        const ch = churchMap.get(item.church_id);
        const mem = memMap.get(item.membership_id);
        const disp = dispMap.get(item.membership_id);

        return {
          churchId: String(item.church_id),
          churchName: String(ch?.name || item.church_name_normalized),
          membershipId: String(item.membership_id),
          membershipStatus: String(mem?.status || "invited"),
          acceptedAt: mem?.accepted_at ? String(mem.accepted_at) : null,
          invitedEmail: String(item.invited_email_normalized),
          displayName: String(item.display_name_normalized),
          requiresPassword: Boolean(item.requires_password),
          createdAt: String(item.created_at),
          dispatch: disp
            ? {
                status: String(disp.dispatch_status),
                lastAttemptAt: disp.last_attempt_at ? String(disp.last_attempt_at) : null,
                cooldownUntil: disp.cooldown_until ? String(disp.cooldown_until) : null,
                leaseExpiresAt: disp.lease_expires_at ? String(disp.lease_expires_at) : null,
              }
            : null,
        };
      });
    }
  } catch {
    // Em caso de falha de leitura inicial, inicia com lista vazia
  }

  return (
    <PlatformChurchesManager
      operatorEmail={operatorRes.user.email}
      initialChurches={initialChurches}
    />
  );
}
