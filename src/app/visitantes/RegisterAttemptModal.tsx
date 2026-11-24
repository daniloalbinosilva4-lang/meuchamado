"use client";

import { useState } from "react";
import {
  PhoneCall,
  MessageCircle,
  X,
  LoaderCircle,
  CircleAlert,
  Clock,
  ExternalLink,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { buildWhatsAppContactUrl } from "@/lib/visitors/sla";
import { registerWelcomeAttemptAction } from "./actions";
import type {
  WelcomeAttemptChannel,
  WelcomeAttemptOutcome,
  WelcomeContactAttemptRecord,
} from "@/types/visitor";

interface RegisterAttemptModalProps {
  personId: string;
  personName: string;
  phone: string | null;
  nextStepId: string | null;
  consentStatus: string | undefined;
  channelPreference: string | undefined;
  attempts: WelcomeContactAttemptRecord[];
}

const CHANNEL_LABELS: Record<WelcomeAttemptChannel, string> = {
  whatsapp: "WhatsApp",
  phone_call: "Ligação Telefônica",
  email: "E-mail",
  in_person: "Presencial",
};

const OUTCOME_LABELS: Record<WelcomeAttemptOutcome, string> = {
  contacted: "Contato realizado com sucesso (Conclui SLA)",
  message_sent: "Mensagem enviada (aguardando retorno)",
  no_answer: "Sem resposta / não atendeu",
  needs_callback: "Pediu para retornar em outro horário",
  wrong_phone: "Número incorreto / inexistente",
  pastoral_referral: "Encaminhar com urgência ao Pastor",
  opted_out: "Pediu para não receber contato (Revoga LGPD)",
};

export function RegisterAttemptModal({
  personId,
  personName,
  phone,
  nextStepId,
  consentStatus,
  channelPreference,
  attempts,
}: RegisterAttemptModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialChannel: WelcomeAttemptChannel =
    channelPreference === "phone_call" ||
    channelPreference === "email"
      ? channelPreference
      : "whatsapp";

  const [channel, setChannel] = useState<WelcomeAttemptChannel>(initialChannel);
  const [outcome, setOutcome] = useState<WelcomeAttemptOutcome>("contacted");

  const whatsappUrl = buildWhatsAppContactUrl({
    phone,
    visitorName: personName,
    consentStatus,
    channelPreference,
  });

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const form = e.currentTarget;
    const formData = new FormData(form);
    formData.set("person_id", personId);
    if (nextStepId) {
      formData.set("next_step_id", nextStepId);
    }

    try {
      const res = await registerWelcomeAttemptAction(formData);
      if (res?.error) {
        setError(res.error);
      } else {
        setIsOpen(false);
        form.reset();
        setOutcome("contacted");
      }
    } catch {
      setError("Erro ao registrar tentativa de contato.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="primary"
        size="sm"
        onClick={() => {
          setError(null);
          setIsOpen(true);
        }}
        className="flex items-center gap-1.5"
      >
        <PhoneCall className="h-3.5 w-3.5" />
        Registrar Tentativa
        {attempts.length > 0 && (
          <span className="ml-0.5 rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-black">
            {attempts.length}
          </span>
        )}
      </Button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`attempt-modal-title-${personId}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-xl rounded-2xl bg-white p-4 sm:p-6 shadow-xl max-h-[90vh] overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="rounded-xl bg-[#122B4A]/5 p-2 text-[#122B4A] shrink-0">
                  <PhoneCall className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2
                    id={`attempt-modal-title-${personId}`}
                    className="text-base sm:text-lg font-black text-[#0B1D36] truncate"
                  >
                    Registrar Tentativa de Contato
                  </h2>
                  <p className="text-xs font-semibold text-[#122B4A]/60 truncate">
                    Visitante: {personName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {whatsappUrl && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-emerald-950">
                  <p className="font-bold flex items-center gap-1.5">
                    <MessageCircle className="h-4 w-4 text-emerald-700 shrink-0" />
                    Canal WhatsApp autorizado ({phone})
                  </p>
                  <p className="text-[11px] text-emerald-800/80 mt-0.5">
                    Abrir o WhatsApp não conclui o prazo automaticamente. Após falar ou enviar mensagem, registre o resultado abaixo.
                  </p>
                </div>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition shrink-0"
                >
                  Abrir WhatsApp
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Canal Utilizado *
                  </label>
                  <select
                    name="channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as WelcomeAttemptChannel)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                  >
                    {Object.entries(CHANNEL_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Resultado da Tentativa *
                  </label>
                  <select
                    name="outcome"
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value as WelcomeAttemptOutcome)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:outline-none"
                  >
                    {Object.entries(OUTCOME_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {outcome === "opted_out" && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900 font-medium">
                  Atenção (LGPD): Selecionar esta opção revogará imediatamente o consentimento de contato e cancelará pendências de boas-vindas abertas.
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Próxima Ação Combinada (Opcional)
                </label>
                <input
                  name="next_action"
                  type="text"
                  maxLength={200}
                  className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:outline-none"
                  placeholder="Ex: Tentar ligação amanhã às 19h; Convidar para o Life"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Observações Operacionais (Opcional)
                </label>
                <textarea
                  name="notes"
                  rows={2}
                  maxLength={1000}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:outline-none resize-none"
                  placeholder="Ex: Conversamos por áudio, agradeceu a recepção no culto de domingo."
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-[#122B4A]/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsOpen(false)}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto"
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isSubmitting} className="w-full sm:w-auto">
                  {isSubmitting ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    "Salvar Tentativa"
                  )}
                </Button>
              </div>
            </form>

            {/* HISTÓRICO CRONOLÓGICO DE TENTATIVAS */}
            <div className="mt-5 pt-4 border-t border-[#122B4A]/10">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#122B4A]/60 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" />
                Histórico de Tentativas ({attempts.length})
              </h3>

              {attempts.length === 0 ? (
                <p className="mt-2 text-xs text-[#122B4A]/50 italic">
                  Nenhuma tentativa de contato registrada até o momento.
                </p>
              ) : (
                <div className="mt-2.5 space-y-2 max-h-48 overflow-y-auto pr-1">
                  {attempts.map((att) => (
                    <div
                      key={att.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#0B1D36]">
                          {CHANNEL_LABELS[att.channel] ?? att.channel} —{" "}
                          <span className="text-[#8B7139]">
                            {OUTCOME_LABELS[att.outcome] ?? att.outcome}
                          </span>
                        </span>
                        <span className="text-[11px] text-[#122B4A]/50 flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(att.attemptedAt).toLocaleString("pt-BR", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </span>
                      </div>
                      {att.nextAction && (
                        <p className="mt-1 text-[11px] font-semibold text-[#122B4A]/75">
                          Próxima ação: {att.nextAction}
                        </p>
                      )}
                      {att.notes && (
                        <p className="mt-1 text-[11px] text-[#122B4A]/65">{att.notes}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
