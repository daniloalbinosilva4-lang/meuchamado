import Link from "next/link";
import {
  ArrowLeft,
  CircleAlert,
  Clock3,
  ShieldCheck,
  UserCog,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { ChurchSwitcher } from "@/components/auth/ChurchSwitcher";
import {
  resolveCurrentChurchContext,
  getEligibleChurches,
} from "@/lib/auth/require-current-church-context";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { TeamManagement } from "./TeamManagement";

export const dynamic = "force-dynamic";

type MembershipRow = {
  id: string;
  auth_user_id: string;
  person_id: string | null;
  role: string;
  status: string;
  is_primary: boolean;
  invited_at: string | null;
  accepted_at: string | null;
  suspended_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

type TeamMember = {
  membershipId: string;
  authUserId: string;
  personId: string | null;
  name: string;
  email: string;
  role: string;
  status: string;
  isPrimary: boolean;
  invitedAt: string | null;
  acceptedAt: string | null;
  suspendedAt: string | null;
};

function getMetadataText(
  metadata: Record<string, unknown> | null,
  key: string,
): string {
  const value = metadata?.[key];

  return typeof value === "string"
    ? value
    : "";
}

const AUTH_FETCH_CONCURRENCY = 5;

async function fetchTeamAuthEmails(
  teamAdmin: ReturnType<typeof createAdminSupabaseClient>,
  userIds: string[],
): Promise<Map<string, string>> {
  const emailMap = new Map<string, string>();
  if (userIds.length === 0) return emailMap;

  for (let i = 0; i < userIds.length; i += AUTH_FETCH_CONCURRENCY) {
    const batch = userIds.slice(i, i + AUTH_FETCH_CONCURRENCY);
    await Promise.all(
      batch.map(async (id) => {
        try {
          const { data, error } =
            await teamAdmin.auth.admin.getUserById(id);
          if (!error && data?.user?.email) {
            emailMap.set(id, data.user.email);
          }
        } catch {
          // Fallback silencioso preservado
        }
      }),
    );
  }

  return emailMap;
}

export default async function AdminPage() {
  const supabase =
    await createServerSupabaseClient();

  const contextResult =
    await resolveCurrentChurchContext(supabase);

  if (
    !contextResult.ok &&
    contextResult.reason === "unauthenticated"
  ) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5">
        <Card className="max-w-xl text-center">
          <ShieldCheck className="mx-auto h-10 w-10 text-[#9B7C39]" />

          <h1 className="mt-5 text-2xl font-black text-[#0B1D36]">
            Entre para acessar a administração
          </h1>

          <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
            A gestão de equipe utiliza o mesmo login
            seguro da plataforma.
          </p>

          <Button href="/entrar" className="mt-6">
            Entrar
          </Button>
        </Card>
      </main>
    );
  }

  const canManageTeam =
    contextResult.ok &&
    ["owner", "administrator"].includes(
      contextResult.context.role,
    );

  if (
    !contextResult.ok ||
    !canManageTeam
  ) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5">
        <Card className="max-w-xl text-center">
          <CircleAlert className="mx-auto h-10 w-10 text-amber-600" />

          <h1 className="mt-5 text-2xl font-black text-[#0B1D36]">
            Acesso restrito
          </h1>

          <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
            Somente o proprietário e os
            administradores podem gerenciar a equipe.
          </p>

          <Button
            href="/central-pastoral"
            className="mt-6"
          >
            Voltar à Central Pastoral
          </Button>
        </Card>
      </main>
    );
  }

  const { context } = contextResult;
  const teamAdmin = createAdminSupabaseClient();

  const [
    churchResult,
    membershipsResult,
    availableChurches,
  ] = await Promise.all([
    supabase
      .from("churches")
      .select("name")
      .eq(
        "id",
        context.churchId,
      )
      .maybeSingle(),

    teamAdmin
      .from("church_memberships")
      .select(
        "id, auth_user_id, person_id, role, status, is_primary, invited_at, accepted_at, suspended_at, metadata, created_at",
      )
      .eq(
        "church_id",
        context.churchId,
      )
      .order("created_at", {
        ascending: true,
      }),

    getEligibleChurches(supabase, context.authUserId),
  ]);

  if (membershipsResult.error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5">
        <Card className="max-w-xl text-center">
          <CircleAlert className="mx-auto h-10 w-10 text-red-600" />

          <h1 className="mt-5 text-2xl font-black text-[#0B1D36]">
            Não foi possível carregar a equipe
          </h1>

          <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
            Tente novamente em alguns instantes.
          </p>
        </Card>
      </main>
    );
  }

  const memberships: MembershipRow[] =
    membershipsResult.data ?? [];

  const personIds = Array.from(
    new Set(
      memberships
        .map(
          (membership) =>
            membership.person_id,
        )
        .filter(
          (personId): personId is string =>
            Boolean(personId),
        ),
    ),
  );

  const authUserIds = Array.from(
    new Set(
      memberships.map(
        (membership) =>
          membership.auth_user_id,
      ),
    ),
  );

  const [
    peopleResult,
    profilesResult,
    authEmailByUserId,
  ] = await Promise.all([
    personIds.length > 0
      ? supabase
          .from("people")
          .select(
            "id, full_name, preferred_name, email",
          )
          .eq("church_id", context.churchId)
          .in("id", personIds)
      : Promise.resolve({
          data: [],
          error: null,
        }),

    authUserIds.length > 0
      ? supabase
          .from("user_profiles")
          .select(
            "auth_user_id, display_name",
          )
          .in(
            "auth_user_id",
            authUserIds,
          )
      : Promise.resolve({
          data: [],
          error: null,
        }),

    fetchTeamAuthEmails(teamAdmin, authUserIds),
  ]);

  const peopleById = new Map(
    (peopleResult.data ?? []).map(
      (person) => [
        person.id,
        person,
      ],
    ),
  );

  const profilesByAuthUserId =
    new Map(
      (profilesResult.data ?? []).map(
        (profile) => [
          profile.auth_user_id,
          profile,
        ],
      ),
    );

  const teamMembers: TeamMember[] =
    memberships.map((membership) => {
      const person = membership.person_id
        ? peopleById.get(
            membership.person_id,
          )
        : null;

      const profile =
        profilesByAuthUserId.get(
          membership.auth_user_id,
        );

      const invitedName =
        getMetadataText(
          membership.metadata,
          "invited_name",
        );

      const invitedEmail =
        getMetadataText(
          membership.metadata,
          "invited_email",
        );

      const authEmail = authEmailByUserId.get(
        membership.auth_user_id,
      );

      return {
        membershipId: membership.id,
        authUserId:
          membership.auth_user_id,
        personId: membership.person_id,
        name:
          person?.preferred_name?.trim() ||
          person?.full_name ||
          profile?.display_name ||
          invitedName ||
          "Usuário sem nome",

        email:
          authEmail ||
          person?.email ||
          invitedEmail ||
          "E-mail não disponível",

        role: membership.role,
        status: membership.status,
        isPrimary: membership.is_primary,
        invitedAt:
          membership.invited_at,
        acceptedAt:
          membership.accepted_at,
        suspendedAt:
          membership.suspended_at,
      };
    });

  const activeCount =
    teamMembers.filter(
      (member) =>
        member.status === "active" &&
        Boolean(member.acceptedAt),
    ).length;

  const pendingCount =
    teamMembers.filter(
      (member) =>
        member.status === "active" &&
        !member.acceptedAt,
    ).length;

  const suspendedCount =
    teamMembers.filter(
      (member) =>
        member.status === "suspended",
    ).length;

  const churchName =
    churchResult.data?.name ??
    "Sua igreja";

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
              href="/central-pastoral"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Central Pastoral
            </Link>

            <h1 className="mt-1 text-xl font-black text-[#0B1D36]">
              Administração da Equipe
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <Button
              href="/admin/jornada"
              variant="outline"
            >
              Configurar Jornada
            </Button>

            <Button
              href="/central-pastoral"
              variant="outline"
            >
              Voltar à Central
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <section>
          <ChurchSwitcher
            currentChurchId={context.churchId}
            currentChurchName={churchName}
            availableChurches={availableChurches}
          />

          <h2 className="mt-3 text-4xl font-black tracking-tight text-[#0B1D36] sm:text-5xl">
            Uma equipe com acesso claro e seguro.
          </h2>

          <p className="mt-4 max-w-3xl text-lg leading-8 text-[#122B4A]/65">
            Convide líderes, defina suas funções e
            controle quem pode acessar as informações
            ministeriais da igreja.
          </p>
        </section>

        <section className="mt-9 grid gap-5 sm:grid-cols-3">
          <Card>
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <UserRoundCheck className="h-6 w-6" />
              </div>

              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                  Ativos
                </p>

                <p className="mt-1 text-3xl font-black text-[#0B1D36]">
                  {activeCount}
                </p>
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
                <Clock3 className="h-6 w-6" />
              </div>

              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                  Convites pendentes
                </p>

                <p className="mt-1 text-3xl font-black text-[#0B1D36]">
                  {pendingCount}
                </p>
              </div>
            </div>
          </Card>

          <Card>
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700">
                <UserCog className="h-6 w-6" />
              </div>

              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/45">
                  Suspensos
                </p>

                <p className="mt-1 text-3xl font-black text-[#0B1D36]">
                  {suspendedCount}
                </p>
              </div>
            </div>
          </Card>
        </section>

        <section className="mt-8">
          <TeamManagement
            churchName={churchName}
            currentAuthUserId={context.authUserId}
            currentRole={
              context.role
            }
            members={teamMembers}
          />
        </section>

        <section className="mt-8">
          <Card variant="highlight">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
                <Users className="h-6 w-6" />
              </div>

              <div>
                <h2 className="text-xl font-black text-[#0B1D36]">
                  Acesso não substitui responsabilidade
                  pastoral.
                </h2>

                <p className="mt-2 text-sm leading-6 text-[#122B4A]/65">
                  Conceda apenas o acesso necessário
                  para cada função. Informações
                  pastorais sensíveis receberão
                  permissões ainda mais restritas em
                  uma fase futura.
                </p>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </main>
    </AuthenticatedShell>
  );
}
