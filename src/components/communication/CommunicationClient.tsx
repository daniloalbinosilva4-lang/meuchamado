"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, CheckCircle2, CircleAlert, Mail, ShieldCheck, Loader2 } from "lucide-react";
import {
  sendSegmentedCommunicationAction,
  type CommunicationSegment,
} from "@/app/comunicacao/actions";

interface CommunicationClientProps {
  ministries: Array<{ id: string; name: string }>;
  lifes: Array<{ id: string; name: string }>;
  consentedVisitorsCount: number;
  recentLogs: Array<{
    id: string;
    recipient_email: string;
    notification_type: string;
    status: string;
    created_at: string;
    payload?: { subject?: string; segment?: string; dryRun?: boolean } | null;
  }>;
  liveEnabled: boolean;
}

export function CommunicationClient({
  ministries,
  lifes,
  consentedVisitorsCount,
  recentLogs,
  liveEnabled,
}: CommunicationClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [segment, setSegment] = useState<CommunicationSegment>("ministry");
  const [targetId, setTargetId] = useState(ministries[0]?.id ?? "");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  function handleSegmentChange(nextSegment: CommunicationSegment) {
    setSegment(nextSegment);
    if (nextSegment === "ministry") setTargetId(ministries[0]?.id ?? "");
    else if (nextSegment === "life") setTargetId(lifes[0]?.id ?? "");
    else setTargetId("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const res = await sendSegmentedCommunicationAction({
        segment,
        targetId: segment === "consented_visitors" ? null : targetId,
        subject,
        message,
      });

      if (res?.error) {
        setFeedback({ type: "error", text: res.error });
        return;
      }

      setFeedback({
        type: "success",
        text: `Comunicado processado para ${res.sentCount}/${res.totalEligible} destinatário(s) (${res.isDryRun ? "modo simulação / queued" : "enviado via Resend"}).`,
      });
      setSubject("");
      setMessage("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-slate-600">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            Visitantes são incluídos somente quando há consentimento ativo (`person_contact_consents.status = granted`). Visitantes consentidos com e-mail: <strong>{consentedVisitorsCount}</strong>.
          </span>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-[11px] font-bold ${
            liveEnabled
              ? "bg-emerald-100 text-emerald-800"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          {liveEnabled ? "Resend Live Ativo" : "Modo Seguro (Dry-Run / Queued)"}
        </span>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-3.5 text-xs font-semibold flex items-center gap-2 ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.type === "error" ? (
            <CircleAlert className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xs"
        >
          <h2 className="text-base font-black text-[#0B1D36] flex items-center gap-2">
            <Mail className="h-5 w-5 text-[#9B7C39]" />
            Novo Comunicado Segmentado
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Segmento de Público *
              </label>
              <select
                value={segment}
                onChange={(e) => handleSegmentChange(e.target.value as CommunicationSegment)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#0B1D36]"
              >
                <option value="ministry">Membros de um Ministério</option>
                <option value="life">Participantes de um Life Group</option>
                <option value="consented_visitors">Visitantes Consentidos (LGPD)</option>
              </select>
            </div>

            {segment === "ministry" && (
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Ministério *
                </label>
                <select
                  required
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                >
                  {ministries.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {segment === "life" && (
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Life Group *
                </label>
                <select
                  required
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B1D36]"
                >
                  {lifes.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
              Assunto *
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex.: Orientações para o culto de domingo"
              className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm text-[#0B1D36]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
              Mensagem *
            </label>
            <textarea
              rows={5}
              required
              maxLength={2500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Escreva o comunicado para o grupo selecionado..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-[#0B1D36]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-[#122B4A] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#0B1D36] disabled:opacity-50"
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Disparar Comunicado
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
          <h3 className="text-sm font-black text-[#0B1D36]">Últimos Disparos &amp; Alertas</h3>
          {recentLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Nenhum log registrado nesta igreja até o momento.
            </p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {recentLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0B1D36] truncate">
                      {log.payload?.subject ?? log.notification_type}
                    </span>
                    <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {log.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">{log.recipient_email}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
