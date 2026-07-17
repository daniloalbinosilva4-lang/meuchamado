"use client";

import { useEffect, useState } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { createBrowserClient } from "@supabase/ssr";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export default function RecoverySessionPage() {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function establishRecoverySession() {
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

        if (!supabaseUrl || !supabaseAnonKey) throw new Error("missing config");

        const currentUrl = new URL(window.location.href);
        const query = currentUrl.searchParams;
        const hash = new URLSearchParams(currentUrl.hash.replace(/^#/, ""));

        window.history.replaceState({}, document.title, currentUrl.pathname);

        if ((query.get("type") ?? hash.get("type")) !== "recovery") {
          throw new Error("invalid recovery link");
        }

        const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");
        const tokenHash = query.get("token_hash");
        const code = query.get("code");

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
        } else if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });
          if (error) throw error;
        } else if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else {
          throw new Error("invalid recovery link");
        }

        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user) throw error ?? new Error("missing user");

        window.location.replace("/redefinir-senha");
      } catch {
        if (mounted) setFailed(true);
      }
    }

    void establishRecoverySession();
    return () => { mounted = false; };
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
      <Card className="w-full max-w-lg text-center">
        {failed ? (
          <>
            <CircleAlert className="mx-auto h-12 w-12 text-amber-700" />
            <h1 className="mt-5 text-3xl font-black text-[#0B1D36]">Link indisponível</h1>
            <p className="mt-4 leading-7 text-[#122B4A]/65">Solicite uma nova recuperação de senha.</p>
            <Button href="/recuperar-senha" fullWidth className="mt-7">Solicitar novo link</Button>
          </>
        ) : (
          <>
            <LoaderCircle className="mx-auto h-12 w-12 animate-spin text-[#9B7C39]" />
            <h1 className="mt-5 text-3xl font-black text-[#0B1D36]">Validando recuperação</h1>
            <p className="mt-4 leading-7 text-[#122B4A]/65">Aguarde enquanto preparamos a redefinição segura.</p>
          </>
        )}
      </Card>
    </main>
  );
}
