"use client";

import {
  type FormEvent,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  LoaderCircle,
  LockKeyhole,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

type AcceptInviteFormProps = {
  defaultDisplayName: string;
  requiresPassword: boolean;
};

type AcceptInviteResponse = {
  success?: boolean;
  message?: string;
};

export function AcceptInviteForm({
  defaultDisplayName,
  requiresPassword,
}: AcceptInviteFormProps) {
  const router = useRouter();

  const [displayName, setDisplayName] =
    useState(defaultDisplayName);

  const [password, setPassword] =
    useState("");

  const [passwordConfirmation, setPasswordConfirmation] =
    useState("");

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);

  const [completed, setCompleted] =
    useState(false);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setErrorMessage(null);

    if (displayName.trim().length < 3) {
      setErrorMessage(
        "Informe seu nome completo.",
      );
      return;
    }

    if (requiresPassword && password.length < 8) {
      setErrorMessage(
        "A senha deve ter pelo menos 8 caracteres.",
      );
      return;
    }

    if (requiresPassword && password !== passwordConfirmation) {
      setErrorMessage(
        "As senhas informadas são diferentes.",
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(
        "/api/auth/accept-invite",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            displayName:
              displayName.trim(),
            password: requiresPassword
              ? password
              : undefined,
          }),
        },
      );

      const result =
        (await response.json()) as
          AcceptInviteResponse;

      if (!response.ok) {
        throw new Error(
          result.message ??
            "Não foi possível finalizar o convite.",
        );
      }

      setCompleted(true);

      setTimeout(() => {
        router.push(
          "/central-pastoral",
        );
        router.refresh();
      }, 1000);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível finalizar o convite.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (completed) {
    return (
      <div className="mt-7 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-700" />

        <h2 className="mt-4 text-xl font-black text-emerald-950">
          Acesso concluído
        </h2>

        <p className="mt-2 text-sm text-emerald-800/75">
          Abrindo a Central Pastoral...
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-7 space-y-5"
    >
      <div>
        <label
          htmlFor="inviteDisplayName"
          className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.12em] text-[#0B1B32]/70"
        >
          <UserRound className="h-4 w-4 text-[#C89B3C]" />
          Nome completo
        </label>

        <input
          id="inviteDisplayName"
          value={displayName}
          onChange={(event) =>
            setDisplayName(
              event.target.value,
            )
          }
          maxLength={140}
          required
          disabled={isSubmitting}
          className="mt-2 min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25 disabled:opacity-60"
        />
      </div>

      {requiresPassword && (
        <>
          <div>
            <label
              htmlFor="invitePassword"
              className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.12em] text-[#0B1B32]/70"
            >
              <LockKeyhole className="h-4 w-4 text-[#C89B3C]" />
              Criar senha
            </label>

            <input
              id="invitePassword"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
              disabled={isSubmitting}
              autoComplete="new-password"
              className="mt-2 min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25 disabled:opacity-60"
              placeholder="Mínimo de 8 caracteres"
            />
          </div>

          <div>
            <label
              htmlFor="invitePasswordConfirmation"
              className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#0B1B32]/70"
            >
              Confirmar senha
            </label>

            <input
              id="invitePasswordConfirmation"
              type="password"
              value={passwordConfirmation}
              onChange={(event) => setPasswordConfirmation(event.target.value)}
              minLength={8}
              required
              disabled={isSubmitting}
              autoComplete="new-password"
              className="mt-2 min-h-12 w-full rounded-xl border border-[#0B1B32]/20 bg-white px-4 text-sm font-semibold text-[#0B1B32] outline-none transition focus:border-[#C89B3C] focus:ring-2 focus:ring-[#C89B3C]/25 disabled:opacity-60"
            />
          </div>
        </>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {errorMessage}
        </div>
      )}

      <Button
        type="submit"
        fullWidth
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="h-5 w-5 animate-spin" />
            Finalizando acesso...
          </>
        ) : (
          <>
            <CheckCircle2 className="h-5 w-5" />
            Finalizar acesso
          </>
        )}
      </Button>
    </form>
  );
}
