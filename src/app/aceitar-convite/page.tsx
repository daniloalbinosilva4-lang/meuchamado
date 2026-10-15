import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  CircleAlert,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import {
  digestTeamInvitationToken,
  isValidTeamInvitationToken,
  TEAM_INVITATION_COOKIE,
} from "@/lib/auth/team-invitation-token";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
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
  let tokenDigest: string | null = null;

  if (!isValidTeamInvitationToken(invitationToken)) {
    redirect("/auth/invite");
  } else {
    const admin = createAdminSupabaseClient();
    tokenDigest = digestTeamInvitationToken(invitationToken);

    const { data, error } = await admin
      .rpc("get_team_invitation_state", {
        input_token_digest: tokenDigest,
      });

    if (error) {
      invitationStateUnavailable = true;
    } else if (data && data.length > 0) {
      const state = data[0];
      invitationState = {
        church_name: state.church_name,
        invited_role: state.invited_role,
        requires_password: state.requires_password,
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

  if (!invitationState || !tokenDigest) {
    redirect("/auth/invite");
  }

  // Verificar se há sessão de usuário autenticado
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let effectiveRequiresPassword = invitationState.requires_password;
  let passwordBlockedState: "in_progress" | "unknown_outcome" | null = null;

  if (user) {
    const admin = createAdminSupabaseClient();
    const { data: resRows } = await admin.rpc(
      "platform_get_team_invitation_resumption_state",
      {
        input_token_digest: tokenDigest,
        input_auth_user_id: user.id,
      },
    );

    const resumption = Array.isArray(resRows) ? resRows[0] : resRows;

    if (resumption) {
      // Se o convite já foi aceito anteriormente pelo usuário
      if (resumption.is_already_accepted) {
        redirect("/central-pastoral");
      }

      // Se a senha já foi confirmada anteriormente, não exige redefinição de senha
      if (resumption.password_state === "confirmed") {
        effectiveRequiresPassword = false;
      } else if (resumption.password_state === "in_progress") {
        passwordBlockedState = "in_progress";
      } else if (resumption.password_state === "unknown_outcome") {
        passwordBlockedState = "unknown_outcome";
      }
    }
  } else if (!invitationState.requires_password) {
    // Conta preexistente sem sessão ativa requer login prévio
    redirect("/entrar?redirectTo=/aceitar-convite");
  }

  // Estado bloqueado por tentativa em andamento
  if (passwordBlockedState === "in_progress") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
        <Card className="w-full max-w-xl text-center">
          <Timer className="mx-auto h-12 w-12 text-[#9B7C39]" />
          <h1 className="mt-5 text-3xl font-black text-[#0B1D36]">
            Definição de senha em processamento
          </h1>
          <p className="mt-4 leading-7 text-[#122B4A]/65">
            Existe uma tentativa de definição de senha em andamento para este convite.
            Aguarde cerca de 1 minuto e recarregue a página.
          </p>
        </Card>
      </main>
    );
  }

  // Estado bloqueado por resultado incerto
  if (passwordBlockedState === "unknown_outcome") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
        <Card className="w-full max-w-xl text-center">
          <ShieldAlert className="mx-auto h-12 w-12 text-amber-700" />
          <h1 className="mt-5 text-3xl font-black text-[#0B1D36]">
            Acesso temporariamente bloqueado
          </h1>
          <p className="mt-4 leading-7 text-[#122B4A]/65">
            O resultado da definição de senha anterior não pôde ser confirmado no servidor.
            Por segurança, novas tentativas automáticas estão suspensas.
          </p>
          <p className="mt-2 text-sm text-[#122B4A]/55">
            Entre em contato com os administradores da sua igreja para solicitar o reenvio do convite.
          </p>
        </Card>
      </main>
    );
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
          requiresPassword={effectiveRequiresPassword}
        />

        <div className="mt-6 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

          <p className="text-xs leading-5 text-[#122B4A]/60">
            {effectiveRequiresPassword
              ? "Sua senha não é compartilhada com a igreja nem com os administradores."
              : "Este convite mantém sua senha atual e libera somente o acesso informado acima."}
          </p>
        </div>
      </Card>
    </main>
  );
}
