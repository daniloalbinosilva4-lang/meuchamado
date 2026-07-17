"use client";

import { useEffect, useState } from "react";
import {
  CircleAlert,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { createBrowserClient } from "@supabase/ssr";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

type InviteState =
  | "processing"
  | "error";

function getSafeNextPath(
  value: string | null,
): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//")
  ) {
    return "/aceitar-convite";
  }

  return value;
}

export default function InviteSessionPage() {
  const [state, setState] =
    useState<InviteState>("processing");

  const [message, setMessage] =
    useState(
      "Validando seu convite e preparando o acesso...",
    );

  useEffect(() => {
    let isMounted = true;

    async function establishSession() {
      try {
        const supabaseUrl =
          process.env
            .NEXT_PUBLIC_SUPABASE_URL;

        const supabaseAnonKey =
          process.env
            .NEXT_PUBLIC_SUPABASE_ANON_KEY;

        if (
          !supabaseUrl ||
          !supabaseAnonKey
        ) {
          throw new Error(
            "A conexão segura com o Supabase não está configurada.",
          );
        }

        const currentUrl = new URL(
          window.location.href,
        );

        const hashParameters =
          new URLSearchParams(
            currentUrl.hash.replace(
              /^#/,
              "",
            ),
          );

        const queryParameters =
          currentUrl.searchParams;

        const invitationToken =
          queryParameters.get(
            "invitation_token",
          ) ?? "";

        const errorDescription =
          hashParameters.get(
            "error_description",
          ) ??
          queryParameters.get(
            "error_description",
          );

        if (errorDescription) {
          throw new Error("invalid auth link");
        }

        const nextPath =
          getSafeNextPath(
            queryParameters.get("next"),
          );

        window.history.replaceState(
          {},
          document.title,
          currentUrl.pathname,
        );

        const supabase =
          createBrowserClient(
            supabaseUrl,
            supabaseAnonKey,
          );

        const accessToken =
          hashParameters.get(
            "access_token",
          );

        const refreshToken =
          hashParameters.get(
            "refresh_token",
          );

        if (
          accessToken &&
          refreshToken
        ) {
          const { error } =
            await supabase.auth.setSession({
              access_token:
                accessToken,
              refresh_token:
                refreshToken,
            });

          if (error) {
            throw error;
          }
        } else {
          const tokenHash =
            queryParameters.get(
              "token_hash",
            );

          const verificationType =
            queryParameters.get("type");

          if (
            tokenHash &&
            [
              "invite",
              "email",
              "magiclink",
            ].includes(
              verificationType ?? "",
            )
          ) {
            const { error } =
              await supabase.auth.verifyOtp({
                token_hash: tokenHash,
                type:
                  verificationType as
                    | "invite"
                    | "email"
                    | "magiclink",
              });

            if (error) {
              throw error;
            }
          } else {
            const code =
              queryParameters.get("code");

            if (code) {
              const { error } =
                await supabase.auth
                  .exchangeCodeForSession(
                    code,
                  );

              if (error) {
                throw error;
              }
            } else {
              const {
                data: { session },
              } =
                await supabase.auth
                  .getSession();

              if (!session) {
                throw new Error(
                  "O link não contém uma sessão válida. Solicite um novo convite.",
                );
              }
            }
          }
        }

        const {
          data: { user },
          error: userError,
        } =
          await supabase.auth.getUser();

        if (userError || !user) {
          throw new Error(
            "Não foi possível confirmar o usuário convidado.",
          );
        }

        const invitationResponse = await fetch(
          "/api/auth/invitation-session",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              token: invitationToken,
            }),
          },
        );

        if (!invitationResponse.ok) {
          throw new Error("invalid team invitation");
        }

        window.location.replace(
          nextPath,
        );
      } catch {
        if (!isMounted) {
          return;
        }

        setState("error");

        setMessage(
          "O convite não está disponível. Solicite um novo link ao administrador.",
        );
      }
    }

    void establishSession();

    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F2E9] px-5 py-10 text-[#122B4A]">
      <Card className="w-full max-w-xl text-center">
        {state === "processing" ? (
          <>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
              <LoaderCircle className="h-8 w-8 animate-spin" />
            </div>

            <p className="mt-7 text-xs font-extrabold uppercase tracking-[0.18em] text-[#9B7C39]">
              Convite do Meu Chamado
            </p>

            <h1 className="mt-3 text-3xl font-black text-[#0B1D36]">
              Preparando seu acesso
            </h1>

            <p className="mt-4 leading-7 text-[#122B4A]/65">
              {message}
            </p>

            <div className="mt-6 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9] px-4 py-3 text-left">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

              <p className="text-xs leading-5 text-[#122B4A]/60">
                Não feche esta página enquanto o convite
                estiver sendo validado.
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-700">
              <CircleAlert className="h-8 w-8" />
            </div>

            <p className="mt-7 text-xs font-extrabold uppercase tracking-[0.18em] text-red-700">
              Convite não validado
            </p>

            <h1 className="mt-3 text-3xl font-black text-[#0B1D36]">
              Precisamos de um novo link
            </h1>

            <p className="mt-4 leading-7 text-[#122B4A]/65">
              {message}
            </p>

            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <Button
                href="/entrar"
                variant="outline"
                fullWidth
              >
                Ir para o login
              </Button>

              <Button
                href="/"
                fullWidth
              >
                Voltar ao site
              </Button>
            </div>

            <p className="mt-5 text-xs leading-5 text-[#122B4A]/45">
              Peça ao administrador para enviar novamente
              o acesso pelo painel da equipe.
            </p>
          </>
        )}
      </Card>
    </main>
  );
}
