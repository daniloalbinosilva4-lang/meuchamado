import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { ArrowLeft, LayoutGrid } from "lucide-react";
import { resolveCurrentChurchContext } from "@/lib/auth/require-current-church-context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AuthenticatedShell } from "@/components/layout/AuthenticatedShell";
import { MembershipsManagement } from "./MembershipsManagement";
import { MinistryHeaderActions } from "./MinistryHeaderActions";

export const dynamic = "force-dynamic";

type MinistryDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function MinistryDetailPage({ params }: MinistryDetailPageProps) {
  const { id } = await params;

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

  const { data: ministry, error: ministryError } = await supabase
    .from("ministries")
    .select("id, name, description, is_active")
    .eq("id", id)
    .eq("church_id", context.churchId)
    .single();

  if (ministryError || !ministry) {
    notFound();
  }

  const { data: membershipsData, error: membershipsError } = await supabase
    .from("ministry_memberships")
    .select("id, role, person_id, joined_at, people(full_name)")
    .eq("ministry_id", id)
    .eq("church_id", context.churchId)
    .eq("status", "active");

  if (membershipsError) {
    console.error("Erro ao carregar vínculos:", membershipsError);
    throw new Error("Não foi possível carregar os membros deste ministério.");
  }

  const memberships = membershipsData?.map(m => ({
    id: m.id,
    role: m.role,
    person_id: m.person_id,
    joined_at: m.joined_at,
    people: Array.isArray(m.people) ? m.people[0] : m.people
  })) ?? [];
  const activePersonIds = new Set(memberships.map(m => m.person_id));

  const { data: peopleData, error: peopleError } = await supabase
    .from("people")
    .select("id, full_name")
    .eq("church_id", context.churchId)
    .neq("situation", "archived")
    .order("full_name", { ascending: true });

  if (peopleError) {
    console.error("Erro ao carregar pessoas:", peopleError);
    throw new Error("Não foi possível carregar a lista de pessoas disponíveis.");
  }

  const allPeople = peopleData ?? [];
  const availablePeople = allPeople
    .filter(p => !activePersonIds.has(p.id))
    .map(p => ({ id: p.id, name: p.full_name }));

  return (
    <AuthenticatedShell role={context.role} userName={context.displayName}>
      <main className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <header className="border-b border-[#122B4A]/10 bg-[#FFFCF7]">
        <div className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-5 px-4 sm:px-6 lg:px-8">
          <div>
            <Link href="/ministerios" className="flex items-center gap-2 text-sm font-bold text-[#122B4A]/55 transition-colors hover:text-[#122B4A]">
              <ArrowLeft className="h-4 w-4" />
              Ministérios
            </Link>
            <h1 className="mt-1 flex items-center gap-3 text-xl font-black text-[#0B1D36]">
              <LayoutGrid className="h-6 w-6 text-[#122B4A]/40" />
              {ministry.name}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
              ministry.is_active
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-[#122B4A]/10 text-[#122B4A]/60'
            }`}>
              {ministry.is_active ? 'Ativo' : 'Inativo'}
            </span>
            <MinistryHeaderActions
              ministryId={ministry.id}
              initialName={ministry.name}
              initialDescription={ministry.description}
              isActive={ministry.is_active}
            />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {ministry.description && (
          <div className="mb-10 max-w-3xl">
            <p className="text-base text-[#122B4A]/70">{ministry.description}</p>
          </div>
        )}

        <MembershipsManagement
          ministryId={ministry.id}
          memberships={memberships}
          availablePeople={availablePeople}
        />
      </div>
    </main>
    </AuthenticatedShell>
  );
}
