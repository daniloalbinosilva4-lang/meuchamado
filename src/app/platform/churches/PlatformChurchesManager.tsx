"use client";

import { useState, useCallback, useId } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

export type PlatformChurchItem = {
  churchId: string;
  churchName: string;
  membershipId: string;
  membershipStatus: string;
  acceptedAt: string | null;
  invitedEmail: string;
  displayName: string;
  requiresPassword: boolean;
  createdAt: string;
  dispatch: {
    status: string;
    lastAttemptAt: string | null;
    cooldownUntil: string | null;
    leaseExpiresAt: string | null;
  } | null;
};

type CreationResult =
  | {
      type: "success";
      churchId: string;
      churchName: string;
      dispatchStatus: string;
      message: string;
      idempotentReplay: boolean;
    }
  | {
      type: "partial_dispatch_failure";
      churchId: string;
      churchName: string;
      dispatchStatus: string;
      reason: string;
      message: string;
    }
  | {
      type: "failure";
      message: string;
    }
  | null;

function generateIdempotencyKey(): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Math.random().toString(36).substring(2) + Date.now().toString(36);
  return `onboard_${Date.now()}_${randomPart}`.slice(0, 64);
}

function getStatusBadge(dispatchStatus?: string) {
  if (dispatchStatus === "accepted_by_provider") {
    return (
      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-100 text-emerald-800">
        Aceito pelo Provedor
      </span>
    );
  }
  if (
    dispatchStatus === "unknown_outcome" ||
    dispatchStatus === "persistence_unconfirmed"
  ) {
    return (
      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-100 text-amber-800">
        Não Confirmado
      </span>
    );
  }
  if (
    dispatchStatus === "dispatch_in_flight" ||
    dispatchStatus === "prepared"
  ) {
    return (
      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-blue-100 text-blue-800">
        Em Andamento
      </span>
    );
  }
  if (
    dispatchStatus === "confirmed_failure" ||
    dispatchStatus === "rate_limited"
  ) {
    return (
      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-rose-100 text-rose-800">
        Falha no Envio
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-gray-100 text-gray-700">
      {dispatchStatus || "Desconhecido"}
    </span>
  );
}

export function PlatformChurchesManager({
  operatorEmail,
  initialChurches,
}: {
  operatorEmail?: string;
  initialChurches: PlatformChurchItem[];
}) {
  const [churches, setChurches] = useState<PlatformChurchItem[]>(initialChurches);
  const [churchName, setChurchName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [invitedEmail, setInvitedEmail] = useState("");
  // Preserva estritamente a mesma chave de idempotência entre retentativas
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [creationResult, setCreationResult] = useState<CreationResult>(null);

  const [resendingId, setResendingId] = useState<string | null>(null);
  const [generatingOnboardingId, setGeneratingOnboardingId] = useState<string | null>(null);
  const [onboardingLinkResult, setOnboardingLinkResult] = useState<{
    churchName: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [resendFeedback, setResendFeedback] = useState<{
    churchId: string;
    ok: boolean;
    message: string;
  } | null>(null);

  const formId = useId();

  const handleCreateChurch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setCreationResult(null);
    setResendFeedback(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/platform/churches", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          churchName,
          displayName,
          invitedEmail,
          idempotencyKey, // Chave preservada em caso de timeout ou falha de transporte
        }),
      });

      const data = await res.json();

      if (res.ok && data.ok) {
        setCreationResult({
          type: "success",
          churchId: data.church?.id,
          churchName: data.church?.name,
          dispatchStatus: data.dispatch?.status,
          message: data.dispatch?.message || "Convite aceito pelo provedor.",
          idempotentReplay: Boolean(data.church?.idempotentReplay),
        });

        // Atualizar lista local adicionando a igreja se não for replay já presente
        if (data.church?.id) {
          setChurches((prev) => {
            const exists = prev.some((c) => c.churchId === data.church.id);
            if (exists) return prev;
            return [
              {
                churchId: data.church.id,
                churchName: data.church.name,
                membershipId: data.church.membershipId,
                membershipStatus: "invited",
                acceptedAt: null,
                invitedEmail: invitedEmail.trim().toLowerCase(),
                displayName: displayName.trim(),
                requiresPassword: true,
                createdAt: new Date().toISOString(),
                dispatch: {
                  status: data.dispatch?.status || "accepted_by_provider",
                  lastAttemptAt: new Date().toISOString(),
                  cooldownUntil: null,
                  leaseExpiresAt: null,
                },
              },
              ...prev,
            ];
          });
        }

        // Somente após sucesso confirmado gera uma nova chave para uma próxima criação
        setIdempotencyKey(generateIdempotencyKey());
        setChurchName("");
        setDisplayName("");
        setInvitedEmail("");
      } else if (data.churchCreated) {
        // Falha parcial: a igreja foi criada no banco, mas o despacho falhou ou é incerto
        setCreationResult({
          type: "partial_dispatch_failure",
          churchId: data.church?.id,
          churchName: data.church?.name,
          dispatchStatus: data.dispatch?.status || "unconfirmed",
          reason: data.dispatch?.reason || "unknown_outcome",
          message:
            data.error ||
            "Igreja criada, mas o envio do convite não pôde ser confirmado.",
        });

        if (data.church?.id) {
          setChurches((prev) => {
            const exists = prev.some((c) => c.churchId === data.church.id);
            if (exists) return prev;
            return [
              {
                churchId: data.church.id,
                churchName: data.church.name,
                membershipId: data.church.membershipId,
                membershipStatus: "invited",
                acceptedAt: null,
                invitedEmail: invitedEmail.trim().toLowerCase(),
                displayName: displayName.trim(),
                requiresPassword: true,
                createdAt: new Date().toISOString(),
                dispatch: {
                  status: data.dispatch?.reason || "unknown_outcome",
                  lastAttemptAt: new Date().toISOString(),
                  cooldownUntil: null,
                  leaseExpiresAt: null,
                },
              },
              ...prev,
            ];
          });
        }
      } else {
        // Falha de onboarding: igreja não criada. A chave de idempotência é PRESERVADA para retry.
        setCreationResult({
          type: "failure",
          message:
            data.message || data.error || "Falha ao processar criação da igreja.",
        });
      }
    } catch {
      // Exceção de rede: a chave de idempotência permanece idêntica
      setCreationResult({
        type: "failure",
        message:
          "Erro de comunicação de rede. A mesma chave de idempotência foi preservada para reenvio seguro.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = useCallback(async (church: PlatformChurchItem) => {
    setResendingId(church.churchId);
    setResendFeedback(null);

    try {
      const res = await fetch(
        `/api/platform/churches/${encodeURIComponent(church.churchId)}/owner-invitation/resend`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      const data = await res.json();

      if (res.ok && data.ok) {
        setResendFeedback({
          churchId: church.churchId,
          ok: true,
          message:
            "Reenvio aceito pelo provedor de e-mail (a aceitação pelo provedor não comprova entrega final ao destinatário).",
        });

        // Atualizar status do despacho local
        setChurches((prev) =>
          prev.map((c) =>
            c.churchId === church.churchId
              ? {
                  ...c,
                  dispatch: {
                    status: "accepted_by_provider",
                    lastAttemptAt: new Date().toISOString(),
                    cooldownUntil: null,
                    leaseExpiresAt: null,
                  },
                }
              : c
          )
        );
      } else {
        setResendFeedback({
          churchId: church.churchId,
          ok: false,
          message:
            data.message || data.error || "Não foi possível reenviar o convite.",
        });

        if (data.error === "already_accepted") {
          setChurches((prev) =>
            prev.map((c) =>
              c.churchId === church.churchId
                ? {
                    ...c,
                    membershipStatus: "active",
                    acceptedAt: c.acceptedAt || new Date().toISOString(),
                  }
                : c
            )
          );
        }
      }
    } catch {
      setResendFeedback({
        churchId: church.churchId,
        ok: false,
        message: "Erro de rede ao solicitar reenvio.",
      });
    } finally {
      setResendingId(null);
    }
  }, []);

  const handleGenerateOnboardingLink = useCallback(async (church: PlatformChurchItem) => {
    setGeneratingOnboardingId(church.churchId);
    setResendFeedback(null);
    setOnboardingLinkResult(null);

    try {
      const res = await fetch(
        `/api/platform/churches/${encodeURIComponent(church.churchId)}/onboarding-link`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label: "Implantação Inicial" }),
        },
      );
      const data = await res.json();
      if (res.ok && data.ok && data.onboardingUrl) {
        setOnboardingLinkResult({
          churchName: church.churchName,
          url: data.onboardingUrl,
          expiresAt: data.expiresAt,
        });
      } else {
        setResendFeedback({
          churchId: church.churchId,
          ok: false,
          message: data.error || "Não foi possível gerar o link de onboarding.",
        });
      }
    } catch {
      setResendFeedback({
        churchId: church.churchId,
        ok: false,
        message: "Erro de rede ao gerar link de onboarding.",
      });
    } finally {
      setGeneratingOnboardingId(null);
    }
  }, []);

  return (
    <main className="min-h-screen bg-[#F6F2E9] p-4 sm:p-8 text-[#0B1D36]">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Cabeçalho do Painel da Plataforma */}
        <header className="border-b border-[#122B4A]/10 pb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#122B4A] text-white uppercase tracking-wider mb-2">
              Plataforma • Operador
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#122B4A]">
              Gestão de Igrejas e Primeiros Owners
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Crie novas igrejas, convide seus primeiros responsáveis e acompanhe o estado seguro dos envios.
            </p>
          </div>
          {operatorEmail && (
            <div className="text-xs sm:text-sm text-gray-500 bg-white/70 px-3 py-2 rounded-lg border border-[#122B4A]/10 self-start sm:self-auto">
              Operador conectado: <strong className="text-[#122B4A]">{operatorEmail}</strong>
            </div>
          )}
        </header>

        {/* Feedback / Banners de Resultado */}
        {creationResult && (
          <div
            className={`p-4 rounded-xl border text-sm ${
              creationResult.type === "success"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : creationResult.type === "partial_dispatch_failure"
                ? "bg-amber-50 border-amber-300 text-amber-900"
                : "bg-rose-50 border-rose-300 text-rose-900"
            }`}
          >
            {creationResult.type === "success" && (
              <div>
                <p className="font-bold text-base">
                  ✓ Igreja criada com sucesso!
                </p>
                <p className="mt-1">
                  <strong>Igreja:</strong> {creationResult.churchName} (ID:{" "}
                  <code className="text-xs bg-white/60 px-1 py-0.5 rounded">{creationResult.churchId}</code>)
                </p>
                <p className="mt-1">
                  <strong>Estado do Despacho:</strong>{" "}
                  <span className="font-medium text-emerald-800">
                    {creationResult.dispatchStatus === "replay_skipped"
                      ? "Replay de operação já executada (envio repetido pulado)"
                      : "Envio aceito pelo provedor de e-mail"}
                  </span>
                </p>
                <p className="mt-2 text-xs text-emerald-800/80 italic">
                  * A aceitação pelo provedor não comprova entrega final à caixa de entrada do destinatário.
                </p>
              </div>
            )}

            {creationResult.type === "partial_dispatch_failure" && (
              <div>
                <p className="font-bold text-base">
                  ⚠ Atenção: Igreja criada, mas o envio do convite requer ação.
                </p>
                <p className="mt-1">
                  <strong>Igreja:</strong> {creationResult.churchName} (ID:{" "}
                  <code className="text-xs bg-white/60 px-1 py-0.5 rounded">{creationResult.churchId}</code>)
                </p>
                <p className="mt-1">
                  <strong>Estado do Envio:</strong>{" "}
                  <span className="font-semibold text-amber-900">
                    {creationResult.dispatchStatus === "unconfirmed"
                      ? "Envio não confirmado (resultado incerto ou timeout no provedor)"
                      : creationResult.dispatchStatus === "in_progress_or_blocked"
                      ? "Envio em andamento ou bloqueado por coordenação"
                      : "Falha de envio pelo provedor"}
                  </span>
                </p>
                <p className="mt-1 text-xs">
                  Motivo: <code>{creationResult.reason}</code>. O reenvio poderá ser acionado na listagem abaixo quando o período de lease ou cooldown expirar.
                </p>
              </div>
            )}

            {creationResult.type === "failure" && (
              <div>
                <p className="font-bold text-base">✕ Falha na criação da igreja</p>
                <p className="mt-1">{creationResult.message}</p>
                <p className="mt-2 text-xs text-rose-800/80">
                  Nota: A chave de idempotência foi mantida para que você possa tentar novamente de forma segura sem risco de duplicidade acidental.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Formulário de Criação de Igreja e Primeiro Owner */}
        <Card variant="default">
          <h2 className="text-xl font-bold text-[#122B4A] mb-1">
            Cadastrar Nova Igreja e Primeiro Gestor
          </h2>
          <p className="text-xs text-gray-600 mb-6">
            O primeiro gestor receberá um convite por e-mail para autenticação e definição inicial de senha. Igrejas podem ter nomes idênticos no sistema.
          </p>

          <form onSubmit={handleCreateChurch} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor={`${formId}-churchName`}
                  className="block text-xs font-semibold uppercase tracking-wider text-[#122B4A] mb-1.5"
                >
                  Nome da Igreja *
                </label>
                <input
                  id={`${formId}-churchName`}
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={churchName}
                  onChange={(e) => setChurchName(e.target.value)}
                  placeholder="Ex: Igreja Batista da Esperança"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#122B4A] bg-white text-sm"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Mínimo 3, máximo 140 caracteres. Nomes idênticos são aceitos.
                </p>
              </div>

              <div>
                <label
                  htmlFor={`${formId}-displayName`}
                  className="block text-xs font-semibold uppercase tracking-wider text-[#122B4A] mb-1.5"
                >
                  Nome do Primeiro Gestor *
                </label>
                <input
                  id={`${formId}-displayName`}
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex: Pastor Carlos Silva"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#122B4A] bg-white text-sm"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Mínimo 3, máximo 140 caracteres.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor={`${formId}-invitedEmail`}
                className="block text-xs font-semibold uppercase tracking-wider text-[#122B4A] mb-1.5"
              >
                E-mail do Primeiro Gestor *
              </label>
              <input
                id={`${formId}-invitedEmail`}
                type="email"
                required
                maxLength={320}
                value={invitedEmail}
                onChange={(e) => setInvitedEmail(e.target.value)}
                placeholder="pastor@igreja.org"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#122B4A] bg-white text-sm"
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Destinatário exclusivo do link de ativação e definição de senha.
              </p>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-gray-200">
              <span className="text-[11px] text-gray-400 font-mono truncate max-w-xs">
                Chave: {idempotencyKey.slice(0, 24)}...
              </span>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isSubmitting}
                className="w-full sm:w-auto"
              >
                {isSubmitting ? "Criando e Enviando..." : "Criar Igreja e Enviar Convite"}
              </Button>
            </div>
          </form>
        </Card>

        {/* Feedback de Reenvio */}
        {resendFeedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs ${
              resendFeedback.ok
                ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                : "bg-rose-50 border-rose-300 text-rose-800"
            }`}
          >
            <strong>{resendFeedback.ok ? "✓ Sucesso: " : "✕ Falha no Reenvio: "}</strong>
            {resendFeedback.message}
          </div>
        )}

        {onboardingLinkResult && (
          <div className="p-4 rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/10 text-xs space-y-2">
            <div className="font-bold text-[#122B4A]">
              Link de Onboarding Único gerado para {onboardingLinkResult.churchName}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={onboardingLinkResult.url}
                className="flex-1 min-w-[240px] rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(onboardingLinkResult.url);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#122B4A] text-white font-semibold hover:bg-[#0B1D36]"
              >
                Copiar Link
              </button>
            </div>
            <div className="text-[11px] text-gray-600">
              Válido até {new Date(onboardingLinkResult.expiresAt).toLocaleString("pt-BR")}
            </div>
          </div>
        )}

        {/* Tabela / Listagem de Igrejas Onboarded */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#122B4A]">
              Igrejas Criadas pela Plataforma ({churches.length})
            </h2>
            <span className="text-xs text-gray-500">
              Apenas igrejas geradas via onboarding de plataforma
            </span>
          </div>

          {churches.length === 0 ? (
            <Card variant="soft" className="text-center py-10 text-gray-500 text-sm">
              Nenhuma igreja foi criada por este operador ainda.
            </Card>
          ) : (
            <div className="bg-white rounded-2xl border border-[#122B4A]/10 shadow-sm overflow-hidden">
              {/* Visão Mobile: Cards Verticais Otimizados para Toque */}
              <div className="block sm:hidden divide-y divide-gray-100">
                {churches.map((church) => {
                  const isAccepted = church.membershipStatus === "active";
                  const isResending = resendingId === church.churchId;

                  return (
                    <div key={`mobile-${church.churchId}`} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm text-[#122B4A]">
                            {church.churchName}
                          </div>
                          <div className="text-[10px] text-gray-400 font-mono">
                            ID: {church.churchId}
                          </div>
                        </div>
                        {isAccepted ? (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                            Ativo
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-yellow-100 text-yellow-800">
                            Pendente
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-gray-600 bg-gray-50/70 p-2.5 rounded-lg border border-gray-100 space-y-1">
                        <div>
                          <strong className="text-gray-700">Primeiro Gestor:</strong> {church.displayName}
                        </div>
                        <div className="text-gray-500 truncate">
                          {church.invitedEmail}
                        </div>
                        <div className="flex items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-gray-500">Despacho:</span>
                          {getStatusBadge(church.dispatch?.status)}
                        </div>
                        <div className="text-[10px] text-gray-400 pt-0.5">
                          Criado em: {new Date(church.createdAt).toLocaleDateString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        {isAccepted ? (
                          <span className="block text-center text-xs text-gray-400 italic py-1">
                            Convite já aceito pelo gestor
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isResending}
                            onClick={() => handleResend(church)}
                            aria-label={`Reenviar convite para primeiro gestor de ${church.churchName}`}
                            className="w-full py-2 px-3 rounded-lg text-xs font-semibold bg-[#122B4A]/10 text-[#122B4A] hover:bg-[#122B4A]/20 disabled:opacity-50 transition"
                          >
                            {isResending ? "Reenviando..." : "Reenviar Convite"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={generatingOnboardingId === church.churchId}
                          onClick={() => void handleGenerateOnboardingLink(church)}
                          className="w-full py-2 px-3 rounded-lg text-xs font-semibold border border-[#122B4A]/20 bg-white text-[#122B4A] hover:bg-gray-50 disabled:opacity-50 transition"
                        >
                          {generatingOnboardingId === church.churchId
                            ? "Gerando Link..."
                            : "Gerar Link Onboarding"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Visão Desktop: Tabela Completa */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-[#122B4A]/5 text-[#122B4A] font-semibold uppercase tracking-wider text-[11px] border-b border-[#122B4A]/10">
                    <tr>
                      <th className="px-4 py-3">Igreja</th>
                      <th className="px-4 py-3">Primeiro Gestor</th>
                      <th className="px-4 py-3">Vínculo</th>
                      <th className="px-4 py-3">Estado do Envio</th>
                      <th className="px-4 py-3">Data</th>
                      <th className="px-4 py-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {churches.map((church) => {
                      const isAccepted = church.membershipStatus === "active";
                      const isResending = resendingId === church.churchId;

                      return (
                        <tr key={church.churchId} className="hover:bg-gray-50/50">
                          <td className="px-4 py-3 font-medium text-[#122B4A]">
                            <div>{church.churchName}</div>
                            <div className="text-[10px] text-gray-400 font-mono">
                              {church.churchId}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div>{church.displayName}</div>
                            <div className="text-xs text-gray-500">
                              {church.invitedEmail}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {isAccepted ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                Ativo / Aceito
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-yellow-100 text-yellow-800">
                                Pendente
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">{getStatusBadge(church.dispatch?.status)}</td>
                          <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                            {new Date(church.createdAt).toLocaleDateString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              {isAccepted ? (
                                <span className="text-[11px] text-gray-400 italic">
                                  Já ativado
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isResending}
                                  onClick={() => handleResend(church)}
                                  aria-label={`Reenviar convite para primeiro gestor de ${church.churchName}`}
                                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#122B4A]/10 text-[#122B4A] hover:bg-[#122B4A]/20 disabled:opacity-50 transition"
                                >
                                  {isResending ? "Reenviando..." : "Reenviar Convite"}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={generatingOnboardingId === church.churchId}
                                onClick={() => void handleGenerateOnboardingLink(church)}
                                className="px-3 py-1 rounded-lg text-xs font-semibold border border-[#122B4A]/25 bg-white text-[#122B4A] hover:bg-gray-50 disabled:opacity-50 transition"
                              >
                                {generatingOnboardingId === church.churchId
                                  ? "Gerando..."
                                  : "Link Onboarding"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
