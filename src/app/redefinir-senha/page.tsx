import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/Card";
import {
  isPasswordRecoveryAuthorized,
  PASSWORD_RECOVERY_COOKIE,
} from "@/lib/auth/password-recovery";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "./ResetPasswordForm";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const supabase =
    await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const cookieStore = await cookies();
  const recoveryMarker =
    cookieStore.get(
      PASSWORD_RECOVERY_COOKIE,
    )?.value ?? "";

  if (
    !user ||
    !isPasswordRecoveryAuthorized(
      user,
      recoveryMarker,
    )
  ) {
    redirect("/recuperar-senha");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
      <Card className="w-full max-w-lg">
        <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#9B7C39]">
          Recuperação de acesso
        </p>

        <h1 className="mt-3 text-3xl font-black text-[#0B1D36]">
          Crie uma nova senha
        </h1>

        <p className="mt-4 leading-7 text-[#122B4A]/65">
          Esta ação altera somente sua senha e não modifica seus acessos
          ministeriais.
        </p>

        <ResetPasswordForm />
      </Card>
    </main>
  );
}
