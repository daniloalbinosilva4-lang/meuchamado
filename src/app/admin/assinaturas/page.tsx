import { redirect } from "next/navigation";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { AdminSubscriptionsClient } from "@/components/admin/AdminSubscriptionsClient";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import {
  getEligibleChurches,
  resolveCurrentChurchContext,
} from "@/lib/auth/require-current-church-context";
import { loadAdminSubscriptionsOverview } from "@/lib/billing/admin-subscriptions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminSubscriptionsPage() {
  const supabase = await createServerSupabaseClient();
  const authResult = await requirePlatformAdmin(supabase);

  if (!authResult.ok) {
    if (authResult.reason === "unauthenticated") {
      redirect("/entrar?redirectTo=/admin/assinaturas");
    }
    redirect("/");
  }

  const [overview, contextResult, churches] = await Promise.all([
    loadAdminSubscriptionsOverview(),
    resolveCurrentChurchContext(supabase),
    getEligibleChurches(supabase),
  ]);

  const activeContext = contextResult.ok ? contextResult.context : null;
  const activeChurch = activeContext
    ? churches.find((c) => c.id === activeContext.churchId)
    : churches[0];

  return (
    <AuthenticatedShell
      role={activeContext?.role ?? "owner"}
      churchName={activeChurch?.name ?? "Plataforma Meu Chamado"}
      currentChurchId={activeContext?.churchId ?? activeChurch?.id ?? null}
      availableChurches={churches}
      userName={activeContext?.displayName ?? authResult.email}
      isPlatformAdmin={true}
    >
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <AdminSubscriptionsClient
          initialOverview={overview}
          adminEmail={authResult.email}
        />
      </div>
    </AuthenticatedShell>
  );
}
