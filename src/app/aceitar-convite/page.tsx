import { redirect } from "next/navigation";
import {
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AcceptInviteForm } from "./AcceptInviteForm";

export const dynamic = "force-dynamic";

export default async function AcceptInvitePage() {
  const supabase =
    await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/entrar");
  }

  const { data: profile } =
    await supabase
      .from("user_profiles")
      .select("display_name")
      .eq("auth_user_id", user.id)
      .maybeSingle();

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
          Confirme seu nome e defina uma senha
          segura para acessar a equipe da igreja.
        </p>

        <AcceptInviteForm
          email={user.email ?? ""}
          defaultDisplayName={
            profile?.display_name ??
            String(
              user.user_metadata
                ?.display_name ?? "",
            )
          }
        />

        <div className="mt-6 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

          <p className="text-xs leading-5 text-[#122B4A]/60">
            Sua senha não é compartilhada com a
            igreja nem com os administradores.
          </p>
        </div>
      </Card>
    </main>
  );
}
