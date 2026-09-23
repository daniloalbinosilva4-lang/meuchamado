import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  CircleAlert,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import {
  digestTeamInvitationToken,
  isValidTeamInvitationToken,
  TEAM_INVITATION_COOKIE,
} from "@/lib/auth/team-invitation-token";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AcceptInviteForm } from "./AcceptInviteForm";

export const dynamic = "force-dynamic";

function getRoleLabel(role: string): string {
  const labels: Record<string, string> = {
    owner: "Proprietário",
    administrator: "Administrador",
    pastor: "Pastor",
    leader: "Líder",
    discipler: "Discipulador",
    ministry_leader: "Líder de Life",
  };

  return labels[role] ?? "Equipe ministerial";
}

export default async function AcceptInvitePage() {
  const cookieStore = await cookies();
  const invitationToken = cookieStore.get(TEAM_INVITATION_COOKIE)?.value ?? "";
  let invitationState: {
    church_name: string;
    invited_role: string;
    requires_password: boolean;
  } | null = null;

  let invitationStateUnavailable = false;

  if (!isValidTeamInvitationToken(invitationToken)) {
    redirect("/auth/invite");
  } else {
    const admin = createAdminSupabaseClient();
    const tokenDigest = digestTeamInvitationToken(invitationToken);

    const { data, error } = await admin
      .from("church_team_invitations")
      .select(`
        requires_password,
        consumed_at,
        revoked_at,
        expires_at,
        churches!inner(name),
        church_memberships!inner(role)
      `)
      .eq("token_digest", tokenDigest)
      .single();

    if (error) {
      invitationStateUnavailable = true;
    } else if (
      data &&
      !data.consumed_at &&
      !data.revoked_at &&
      new Date(data.expires_at) > new Date()
    ) {
      invitationState = {
        church_name: Array.isArray(data.churches) 
          ? data.churches[0].name 
          : (data.churches as unknown as { name: string }).name,
        invited_role: Array.isArray(data.church_memberships) 
          ? data.church_memberships[0].role 
          : (data.church_memberships as unknown as { role: string }).role,
        requires_password: data.requires_password,
      };
    } else {
      redirect("/auth/invite");
    }
  }

  if (invitationStateUnavailable) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
        <Card className="w-full max-w-xl text-center">
          <CircleAlert className="mx-auto h-12 w-12 text-amber-700" />
          <h1 className="mt-5 text-3xl font-black text-[#0B1D36]">
            Não foi possível validar agora
          </h1>
          <p className="mt-4 leading-7 text-[#122B4A]/65">
            Tente novamente em alguns instantes. Seu convite foi preservado.
          </p>
        </Card>
      </main>
    );
  }

  if (!invitationState) {
    redirect("/auth/invite");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
      <Card className="w-full max-w-xl">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
          <KeyRound className="h-7 w-7" />
        </div>

        <p className="mt-7 text-xs font-extrabold uppercase tracking-[0.18em] text-[#9B7C39]">
          Convite para o Meu Chamado
        </p>

        <h1 className="mt-3 text-3xl font-black tracking-tight text-[#0B1D36]">
          Finalize seu acesso
        </h1>

        <p className="mt-4 leading-7 text-[#122B4A]/65">
          Você foi convidado para atuar como{" "}
          <strong>{getRoleLabel(invitationState.invited_role)}</strong> em{" "}
          <strong>{invitationState.church_name}</strong>.
        </p>

        <AcceptInviteForm
          defaultDisplayName={""}
          requiresPassword={invitationState.requires_password}
        />

        <div className="mt-6 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

          <p className="text-xs leading-5 text-[#122B4A]/60">
            {invitationState.requires_password
              ? "Sua senha não é compartilhada com a igreja nem com os administradores."
              : "Este convite mantém sua senha atual e libera somente o acesso informado acima."}
          </p>
        </div>
      </Card>
    </main>
  );
}
