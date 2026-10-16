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
    const { data: churchesData } = await admin
      .from("churches")
      .select("id, name, status, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    const churches = (churchesData as Array<Record<string, unknown>>) || [];
    const churchIds = churches.map((c) => c.id);

    if (churchIds.length > 0) {
      const [membershipsRes, invitationsRes] = await Promise.all([
        admin
          .from("church_memberships")
          .select("id, church_id, status, accepted_at, person_id, auth_user_id")
          .eq("role", "owner")
          .in("church_id", churchIds),
        admin
          .from("church_team_invitations")
          .select("church_id, membership_id, invited_email, invited_email_normalized, requires_password, created_at")
          .in("church_id", churchIds)
          .order("created_at", { ascending: false }),
      ]);

      const memberships = (membershipsRes?.data as Array<Record<string, unknown>>) || [];
      const invitations = (invitationsRes?.data as Array<Record<string, unknown>>) || [];

      const personIds = memberships.map((m) => m.person_id).filter(Boolean);
      let peopleList: Array<Record<string, unknown>> = [];
      if (personIds.length > 0) {
        const { data: peopleData } = await admin
          .from("people")
          .select("id, full_name")
          .in("id", personIds);
        peopleList = (peopleData as Array<Record<string, unknown>>) || [];
      }

      const memByChurch = new Map(memberships.map((m) => [m.church_id, m]));
      const invByChurch = new Map(invitations.map((inv) => [inv.church_id, inv]));
      const personMap = new Map(peopleList.map((p) => [p.id, p]));

      initialChurches = churches
        .filter((ch) => memByChurch.has(ch.id))
        .map((ch) => {
          const mem = memByChurch.get(ch.id)!;
          const inv = invByChurch.get(ch.id);
          const person = mem.person_id ? personMap.get(mem.person_id) : null;
          const invitedEmail = String(inv?.invited_email_normalized || inv?.invited_email || "");
          const displayName = String(person?.full_name || (invitedEmail ? invitedEmail.split("@")[0] : ""));

          return {
            churchId: String(ch.id),
            churchName: String(ch.name),
            membershipId: String(mem.id),
            membershipStatus: String(mem.status || "invited"),
            acceptedAt: mem.accepted_at ? String(mem.accepted_at) : null,
            invitedEmail,
            displayName,
            requiresPassword: inv ? Boolean(inv.requires_password) : true,
            createdAt: String(ch.created_at),
            dispatch: null,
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
