import { redirect } from "next/navigation";
import { Mail } from "lucide-react";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { CommunicationClient } from "@/components/communication/CommunicationClient";
import { isResendLiveEnabled } from "@/lib/notifications/service";

export const dynamic = "force-dynamic";

export default async function ComunicacaoPage() {
  const supabase = await createServerSupabaseClient();
  const contextResult = await resolveCurrentChurchContext(supabase);

  if (!contextResult.ok) {
    redirect(
      contextResult.reason === "unauthenticated" ? "/entrar" : "/acesso-negado",
    );
  }

  const { context } = contextResult;
  if (!["owner", "administrator", "pastor", "leader"].includes(context.role)) {
    redirect("/acesso-negado");
  }

  const [availableChurches, ministriesRes, lifesRes, consentsRes] = await Promise.all([
    getEligibleChurches(supabase, context.authUserId),
    supabase
      .from("ministries")
      .select("id, name")
      .eq("church_id", context.churchId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("lifes")
      .select("id, name")
      .eq("church_id", context.churchId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("person_contact_consents")
      .select("person_id")
      .eq("church_id", context.churchId)
      .eq("status", "granted"),
  ]);

  let recentLogs: any[] = [];
  try {
    const { data, error } = await supabase
      .from("notification_logs")
      .select("id, recipient_email, notification_type, status, payload, created_at")
      .eq("church_id", context.churchId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (!error && Array.isArray(data)) {
      recentLogs = data;
    }
  } catch {
    recentLogs = [];
  }

  const currentChurchName =
    availableChurches.find((c) => c.id === context.churchId)?.name ?? "Igreja Ativa";

  return (
    <AuthenticatedShell
      role={context.role}
      churchName={currentChurchName}
      currentChurchId={context.churchId}
      availableChurches={availableChurches}
      userName={context.displayName}
    >
      <div className="min-h-screen bg-[#F8FAFC] text-[#122B4A]">
        <PageHeader
          title="Comunicação e Alertas"
          subtitle="Envios respeitando consentimento LGPD para grupos, ministérios e visitantes."
          icon={<Mail className="h-5 w-5" />}
          churchName={currentChurchName}
          role={context.role}
          badge="LGPD & Mensagens"
        />

        <main className="w-full px-4 py-6 lg:px-6">
          <CommunicationClient
            ministries={(ministriesRes.data ?? []) as Array<{ id: string; name: string }>}
            lifes={(lifesRes.data ?? []) as Array<{ id: string; name: string }>}
            consentedVisitorsCount={(consentsRes.data ?? []).length}
            recentLogs={recentLogs}
            liveEnabled={isResendLiveEnabled()}
          />
        </main>
      </div>
    </AuthenticatedShell>
  );
}
