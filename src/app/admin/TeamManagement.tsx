"use client";

import {
  type FormEvent,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  MailPlus,
  RotateCcw,
  Save,
  ShieldCheck,
  UserRoundCheck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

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

type TeamManagementProps = {
  churchName: string;
  currentAuthUserId: string;
  currentRole: string;
  members: TeamMember[];
};

type TeamApiResponse = {
  message?: string;
  success?: boolean;
};

const allAssignableRoles = [
  "administrator",
  "pastor",
  "leader",
  "discipler",
  "ministry_leader",
] as const;

function getRoleLabel(role: string): string {
  const labels: Record<string, string> = {
    owner: "Proprietário",
    administrator: "Administrador",
    pastor: "Pastor",
    leader: "Líder",
    discipler: "Discipulador",
    ministry_leader: "Líder de Life",
  };

  return labels[role] ?? role;
}

function getStatusLabel(
  member: TeamMember,
): string {
  if (member.status === "suspended") {
    return "Suspenso";
  }

  if (!member.acceptedAt) {
    return "Convite pendente";
  }

  return "Ativo";
}

function formatDate(
  value: string | null,
): string {
  if (!value) {
    return "Não informado";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

export function TeamManagement({
  churchName,
  currentAuthUserId,
  currentRole,
  members,
}: TeamManagementProps) {
  const router = useRouter();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const [role, setRole] = useState(
    currentRole === "owner"
      ? "administrator"
      : "pastor",
  );

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [busyMembershipId, setBusyMembershipId] =
    useState<string | null>(null);

  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);

  const [successMessage, setSuccessMessage] =
    useState<string | null>(null);

  useEffect(() => {
    if (successMessage) {
      const timer = setTimeout(() => {
        setSuccessMessage(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [successMessage]);

  const [roleSelections, setRoleSelections] =
    useState<Record<string, string>>({});

  const [, startTransition] = useTransition();

  const assignableRoles = useMemo(
    () =>
      allAssignableRoles.filter(
        (availableRole) =>
          currentRole === "owner" ||
          availableRole !==
            "administrator",
      ),
    [currentRole],
  );

  async function requestTeamChange(
    method: "POST" | "PATCH",
    body: Record<string, unknown>,
  ): Promise<TeamApiResponse> {
    const response = await fetch(
      "/api/admin/team",
      {
        method,
        headers: {
          "Content-Type":
            "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    const result =
      (await response.json()) as
        TeamApiResponse;

    if (!response.ok) {
      throw new Error(
        result.message ??
          "Não foi possível concluir a alteração.",
      );
    }

    return result;
  }

  async function handleInvite(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setErrorMessage(null);
    setSuccessMessage(null);

    if (name.trim().length < 3) {
      setErrorMessage(
        "Informe o nome completo do líder.",
      );
      return;
    }

    if (!email.includes("@")) {
      setErrorMessage(
        "Informe um e-mail válido.",
      );
      return;
    }

    setIsSubmitting(true);

    try {
      await requestTeamChange(
        "POST",
        {
          name: name.trim(),
          email: email.trim(),
          role,
        },
      );

      setSuccessMessage(
        `Convite enviado com sucesso para ${email.trim()}.`
      );

      setName("");
      setEmail("");

      startTransition(() => {
        router.refresh();
      });
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível enviar o convite.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleMemberAction(
    member: TeamMember,
    action:
      | "role"
      | "suspend"
      | "reactivate",
  ) {
    setErrorMessage(null);
    setSuccessMessage(null);

    const selectedRole =
      roleSelections[
        member.membershipId
      ] ?? member.role;

    const confirmation =
      action === "suspend"
        ? `Suspender o acesso de ${member.name}?`
        : action === "reactivate"
          ? `Reativar o acesso de ${member.name}?`
          : `Alterar a função de ${member.name} para ${getRoleLabel(
              selectedRole,
            )}?`;

    if (!window.confirm(confirmation)) {
      return;
    }

    setBusyMembershipId(
      member.membershipId,
    );

    try {
      const result = await requestTeamChange(
        "PATCH",
        {
          membershipId:
            member.membershipId,
          action,
          role:
            action === "role"
              ? selectedRole
              : undefined,
        },
      );

      setSuccessMessage(
        result.message ??
          "Alteração realizada.",
      );

      startTransition(() => {
        router.refresh();
      });
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Não foi possível atualizar o acesso.",
      );
    } finally {
      setBusyMembershipId(null);
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
      <Card>
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#122B4A] text-white">
          <MailPlus className="h-6 w-6" />
        </div>

        <p className="mt-6 text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
          Novo acesso
        </p>

        <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
          Convidar para a equipe
        </h2>

        <p className="mt-3 text-sm leading-6 text-[#122B4A]/60">
          A pessoa receberá um link individual para acessar {churchName}.
          Contas existentes mantêm a senha atual.
        </p>

        <form
          onSubmit={handleInvite}
          className="mt-6 space-y-5"
        >
          <div>
            <label
              htmlFor="teamMemberName"
              className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/50"
            >
              Nome completo
            </label>

            <input
              id="teamMemberName"
              value={name}
              onChange={(event) =>
                setName(event.target.value)
              }
              maxLength={140}
              required
              className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              placeholder="Nome do líder"
            />
          </div>

          <div>
            <label
              htmlFor="teamMemberEmail"
              className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/50"
            >
              E-mail
            </label>

            <input
              id="teamMemberEmail"
              type="email"
              value={email}
              onChange={(event) =>
                setEmail(event.target.value)
              }
              maxLength={240}
              required
              className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
              placeholder="lider@igreja.com"
            />
          </div>

          <div>
            <label
              htmlFor="teamMemberRole"
              className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#122B4A]/50"
            >
              Função
            </label>

            <select
              id="teamMemberRole"
              value={role}
              onChange={(event) =>
                setRole(event.target.value)
              }
              className="mt-2 min-h-12 w-full rounded-xl border border-[#122B4A]/15 bg-white px-4 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
            >
              {assignableRoles.map(
                (availableRole) => (
                  <option
                    key={availableRole}
                    value={availableRole}
                  >
                    {getRoleLabel(
                      availableRole,
                    )}
                  </option>
                ),
              )}
            </select>
          </div>

          <Button
            type="submit"
            fullWidth
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <LoaderCircle className="h-5 w-5 animate-spin" />
                Enviando convite...
              </>
            ) : (
              <>
                <MailPlus className="h-5 w-5" />
                Enviar convite
              </>
            )}
          </Button>
        </form>

        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#122B4A]/10 bg-[#F6F2E9] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7C39]" />

          <p className="text-xs leading-5 text-[#122B4A]/60">
            A chave administrativa nunca é enviada
            ao navegador.
          </p>
        </div>
      </Card>

      <Card>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#9B7C39]">
              Acessos da igreja
            </p>

            <h2 className="mt-2 text-2xl font-black text-[#0B1D36]">
              Equipe cadastrada
            </h2>
          </div>

          <span className="rounded-full bg-[#F6F2E9] px-3 py-1.5 text-xs font-extrabold text-[#122B4A]/60">
            {members.length}{" "}
            {members.length === 1
              ? "acesso"
              : "acessos"}
          </span>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            {successMessage}
          </div>
        )}

        <div className="mt-6 divide-y divide-[#122B4A]/10">
          {members.map((member) => {
            const isCurrentUser =
              member.authUserId ===
              currentAuthUserId;

            const isOwner =
              member.role === "owner";

            const actorCanManageTarget =
              !isOwner &&
              !isCurrentUser &&
              (currentRole === "owner" ||
                member.role !==
                  "administrator");

            const isBusy =
              busyMembershipId ===
              member.membershipId;

            const statusLabel =
              getStatusLabel(member);

            return (
              <article
                key={member.membershipId}
                className="grid gap-5 py-6 first:pt-0 last:pb-0 lg:grid-cols-[1fr_260px] lg:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-black text-[#0B1D36]">
                      {member.name}
                    </h3>

                    {isCurrentUser && (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-emerald-700">
                        Você
                      </span>
                    )}

                    {isOwner && (
                      <span className="rounded-full bg-[#C4A35A]/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#8B7139]">
                        Proprietário
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-sm text-[#122B4A]/55">
                    {member.email}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${
                        member.status ===
                        "suspended"
                          ? "bg-red-50 text-red-700"
                          : !member.acceptedAt
                            ? "bg-amber-50 text-amber-700"
                            : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {member.status ===
                      "suspended" ? (
                        <Ban className="h-3.5 w-3.5" />
                      ) : !member.acceptedAt ? (
                        <Clock3 className="h-3.5 w-3.5" />
                      ) : (
                        <UserRoundCheck className="h-3.5 w-3.5" />
                      )}

                      {statusLabel}
                    </span>

                    <span className="rounded-full bg-[#F6F2E9] px-3 py-1 text-xs font-extrabold text-[#122B4A]/60">
                      {getRoleLabel(
                        member.role,
                      )}
                    </span>
                  </div>

                  <p className="mt-3 text-xs text-[#122B4A]/40">
                    Convite:{" "}
                    {formatDate(
                      member.invitedAt ??
                        member.acceptedAt,
                    )}
                  </p>
                </div>

                {actorCanManageTarget ? (
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <select
                        value={
                          roleSelections[
                            member.membershipId
                          ] ?? member.role
                        }
                        onChange={(event) =>
                          setRoleSelections(
                            (current) => ({
                              ...current,
                              [member.membershipId]:
                                event.target.value,
                            }),
                          )
                        }
                        disabled={isBusy}
                        className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#122B4A]/15 bg-white px-3 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#C4A35A] focus:ring-2 focus:ring-[#C4A35A]/20"
                      >
                        {assignableRoles.map(
                          (availableRole) => (
                            <option
                              key={
                                availableRole
                              }
                              value={
                                availableRole
                              }
                            >
                              {getRoleLabel(
                                availableRole,
                              )}
                            </option>
                          ),
                        )}
                      </select>

                      <button
                        type="button"
                        disabled={
                          isBusy ||
                          roleSelections[
                            member.membershipId
                          ] === member.role
                        }
                        onClick={() =>
                          void handleMemberAction(
                            member,
                            "role",
                          )
                        }
                        className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#122B4A]/15 bg-white text-[#122B4A] transition hover:border-[#C4A35A] disabled:cursor-not-allowed disabled:opacity-35"
                        aria-label="Salvar nova função"
                      >
                        {isBusy ? (
                          <LoaderCircle className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    {member.status ===
                    "suspended" ? (
                      <Button
                        type="button"
                        variant="outline"
                        fullWidth
                        disabled={isBusy}
                        onClick={() =>
                          void handleMemberAction(
                            member,
                            "reactivate",
                          )
                        }
                      >
                        <RotateCcw className="h-4 w-4" />
                        Reativar acesso
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        fullWidth
                        disabled={isBusy}
                        onClick={() =>
                          void handleMemberAction(
                            member,
                            "suspend",
                          )
                        }
                      >
                        <Ban className="h-4 w-4" />
                        Suspender acesso
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#F6F2E9] px-4 py-3 text-xs font-semibold leading-5 text-[#122B4A]/55">
                    {isOwner
                      ? "O proprietário não pode ser suspenso ou rebaixado."
                      : isCurrentUser
                        ? "Você não pode alterar o próprio acesso."
                        : "Somente o proprietário pode alterar este administrador."}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
