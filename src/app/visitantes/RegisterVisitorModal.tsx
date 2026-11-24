"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  UserPlus,
  X,
  LoaderCircle,
  CircleAlert,
  ShieldCheck,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { registerVisitorAction } from "./actions";
import type {
  VisitorConsentStatus,
  VisitorChannelPreference,
  VisitorOriginType,
} from "@/types/visitor";

export function RegisterVisitorModal() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [consentStatus, setConsentStatus] = useState<VisitorConsentStatus>("granted");
  const [channelPreference, setChannelPreference] =
    useState<VisitorChannelPreference>("whatsapp");
  const [visitOrigin, setVisitOrigin] = useState<VisitorOriginType>("sunday_service");

  function resetState() {
    setError(null);
    setConsentStatus("granted");
    setChannelPreference("whatsapp");
    setVisitOrigin("sunday_service");
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const form = e.currentTarget;
    const formData = new FormData(form);

    const phone = formData.get("phone")?.toString().trim();
    const email = formData.get("email")?.toString().trim();

    if (consentStatus === "granted" && !phone && !email) {
      setError("Para autorizar contato de acolhimento, informe ao menos um telefone ou e-mail.");
      setIsSubmitting(false);
      return;
    }

    try {
      const res = await registerVisitorAction(formData);
      if (res?.error) {
        setError(res.error);
      } else if (!res?.success) {
        setError("Não foi possível confirmar o cadastro do visitante.");
      } else {
        setIsOpen(false);
        form.reset();
        resetState();
        router.refresh();
      }
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : "Erro ao cadastrar visitante.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button onClick={() => { setIsOpen(true); resetState(); }} className="flex items-center gap-2">
        <UserPlus className="h-4 w-4" />
        Novo Visitante
      </Button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-visitor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-xl rounded-2xl bg-white p-4 sm:p-6 shadow-xl max-h-[90vh] overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#122B4A]/10 shrink-0">
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-[#122B4A]/5 p-2 text-[#122B4A]">
                  <UserPlus className="h-5 w-5" />
                </div>
                <h2 id="register-visitor-title" className="text-lg font-black text-[#0B1D36]">
                  Registrar Novo Visitante
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar modal"
                className="rounded-full p-1.5 text-[#122B4A]/40 hover:bg-[#122B4A]/5 hover:text-[#122B4A] transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-2 text-xs text-[#122B4A]/65 leading-relaxed">
              Cadastre o visitante com respeito à privacidade e registro formal de consentimento. Se autorizado, uma tarefa de acolhimento em até 24h será gerada.
            </p>

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800 border border-red-200">
                  <CircleAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              {/* DADOS CADASTRAIS EM GRADE UNIFICADA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Nome Completo *
                  </label>
                  <input
                    name="full_name"
                    type="text"
                    required
                    maxLength={150}
                    className="w-full h-10 px-3 text-sm font-semibold rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                    placeholder="Ex: Maria Clara dos Santos"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Nome Preferido
                  </label>
                  <input
                    name="preferred_name"
                    type="text"
                    maxLength={100}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                    placeholder="Ex: Clara"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Origem da Visita *
                  </label>
                  <select
                    name="visit_origin"
                    value={visitOrigin}
                    onChange={(e) => setVisitOrigin(e.target.value as VisitorOriginType)}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                  >
                    <option value="sunday_service">Culto de Domingo</option>
                    <option value="weekday_service">Culto de Semana</option>
                    <option value="life_group">Pequeno Grupo / Life</option>
                    <option value="event">Evento Especial</option>
                    <option value="referral">Indicação / Convite</option>
                    <option value="other">Outro</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    WhatsApp / Telefone {consentStatus === "granted" && "(Recomendado)"}
                  </label>
                  <input
                    name="phone"
                    type="tel"
                    maxLength={30}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                    placeholder="(11) 98888-7777"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    E-mail
                  </label>
                  <input
                    name="email"
                    type="email"
                    maxLength={255}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                    placeholder="maria@exemplo.com"
                  />
                </div>

                {/* CIDADE E UF EM LINHA ALINHADA */}
                <div className="sm:col-span-2 flex gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                      Cidade
                    </label>
                    <input
                      name="city"
                      type="text"
                      maxLength={100}
                      className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                      placeholder="Ex: São Paulo"
                    />
                  </div>
                  <div className="w-24 sm:w-28 shrink-0">
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                      UF
                    </label>
                    <input
                      name="state"
                      type="text"
                      maxLength={50}
                      className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none uppercase transition"
                      placeholder="SP"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                    Detalhes da Origem (Opcional)
                  </label>
                  <input
                    name="origin_details"
                    type="text"
                    maxLength={150}
                    className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                    placeholder="Ex: Convidado pelo irmão Marcos; Conferência de Mulheres"
                  />
                </div>
              </div>

              {/* SEÇÃO DE CONSENTIMENTO LGPD */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center gap-2 text-[#0B1D36]">
                  <ShieldCheck className="h-4 w-4 text-[#C4A35A]" />
                  <span className="text-xs font-black uppercase tracking-wider">
                    Consentimento de Contato (Privacidade &amp; LGPD)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition select-none ${
                      consentStatus === "granted"
                        ? "border-[#C4A35A] bg-white shadow-xs"
                        : "border-[#122B4A]/10 bg-white/60 hover:bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="consent_status"
                      value="granted"
                      checked={consentStatus === "granted"}
                      onChange={() => setConsentStatus("granted")}
                      className="mt-0.5 shrink-0 text-[#C4A35A] focus:ring-[#C4A35A]"
                    />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-bold text-[#0B1D36] flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        Autoriza contato
                      </span>
                      <p className="text-[11px] text-[#122B4A]/65 mt-1 leading-normal">
                        A igreja poderá enviar boas-vindas e acolhimento pastoral.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition select-none ${
                      consentStatus === "denied"
                        ? "border-red-400 bg-white shadow-xs"
                        : "border-[#122B4A]/10 bg-white/60 hover:bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="consent_status"
                      value="denied"
                      checked={consentStatus === "denied"}
                      onChange={() => setConsentStatus("denied")}
                      className="mt-0.5 shrink-0 text-red-600 focus:ring-red-500"
                    />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-bold text-[#0B1D36] flex items-center gap-1.5">
                        <XCircle className="h-4 w-4 shrink-0 text-red-500" />
                        Não autoriza contato
                      </span>
                      <p className="text-[11px] text-[#122B4A]/65 mt-1 leading-normal">
                        Somente registro da visita. Nenhuma tarefa de contato será gerada.
                      </p>
                    </div>
                  </label>
                </div>

                {consentStatus === "granted" && (
                  <div className="pt-2 border-t border-[#122B4A]/10">
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                      Canal Preferencial de Contato
                    </label>
                    <select
                      name="channel_preference"
                      value={channelPreference}
                      onChange={(e) =>
                        setChannelPreference(e.target.value as VisitorChannelPreference)
                      }
                      className="w-full h-10 px-3 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] bg-white focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none transition"
                    >
                      <option value="whatsapp">WhatsApp (Mensagem de acolhimento)</option>
                      <option value="phone_call">Ligação Telefônica</option>
                      <option value="email">E-mail de Boas-Vindas</option>
                    </select>
                  </div>
                )}

                <p className="text-[11px] text-[#122B4A]/55 italic leading-normal">
                  Garantia de privacidade: Os dados são de uso estritamente pastoral dentro da igreja ativa e o consentimento pode ser revogado a qualquer momento.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#122B4A]/70 mb-1.5">
                  Observações de Recepção (Opcional)
                </label>
                <textarea
                  name="notes"
                  rows={2}
                  maxLength={500}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#122B4A]/20 text-[#0B1D36] placeholder-[#122B4A]/40 focus:border-[#C4A35A] focus:ring-1 focus:ring-[#C4A35A] focus:outline-none resize-none transition"
                  placeholder="Ex: Veio com a família; pediu oração por saúde."
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-4 border-t border-[#122B4A]/10 mt-1 shrink-0">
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
                  ) : consentStatus === "granted" ? (
                    "Cadastrar e Iniciar Acolhimento"
                  ) : (
                    "Cadastrar Visita"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
