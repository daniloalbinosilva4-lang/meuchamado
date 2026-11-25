"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  LoaderCircle,
  Mail,
  QrCode,
  ShieldCheck,
} from "lucide-react";

interface CheckoutInvoiceResult {
  id: string;
  externalReference: string;
  amountCents: number;
  formattedAmount: string;
  planTierCode: string;
  planTierName: string;
  engagedPeopleCount: number;
  method: "pix" | "checkout_pro";
  status: string;
  checkoutUrl: string | null;
  pixQrCode: string | null;
  pixQrCodeBase64: string | null;
  pixExpiresAt: string | null;
  dueAt: string;
}

interface SubscriptionCheckoutClientProps {
  defaultEmail: string;
  requiresCustomQuote: boolean;
  formattedMonthlyPrice: string;
  planTierName: string;
  engagedPeopleCount: number;
  payerDocumentLast4: string | null;
  payerDocumentType: string | null;
}

function formatCpfCnpjInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return digits
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

export function SubscriptionCheckoutClient({
  defaultEmail,
  requiresCustomQuote,
  formattedMonthlyPrice,
  planTierName,
  engagedPeopleCount,
  payerDocumentLast4,
  payerDocumentType,
}: SubscriptionCheckoutClientProps) {
  const [method, setMethod] = useState<"pix" | "checkout_pro">("pix");
  const [payerDocument, setPayerDocument] = useState("");
  const [payerEmail, setPayerEmail] = useState(defaultEmail);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [customQuoteMessage, setCustomQuoteMessage] = useState<string | null>(null);
  const [invoiceResult, setInvoiceResult] = useState<CheckoutInvoiceResult | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setCustomQuoteMessage(null);
    setInvoiceResult(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method,
          payerDocument,
          payerEmail,
        }),
      });

      const payload = await response.json().catch(() => null);

      if (response.status === 422 && payload?.customQuoteRequired) {
        setCustomQuoteMessage(
          payload.message ||
            "Sua igreja superou 2.000 pessoas engajadas. Fale com nossa equipe comercial.",
        );
        return;
      }

      if (!response.ok || !payload?.invoice) {
        setErrorMessage(
          payload?.error || "Não foi possível gerar o pagamento. Verifique os dados e tente novamente.",
        );
        return;
      }

      setInvoiceResult(payload.invoice as CheckoutInvoiceResult);
    } catch {
      setErrorMessage("Erro de conexão ao gerar cobrança. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCopyPixCode() {
    if (!invoiceResult?.pixQrCode) return;
    try {
      await navigator.clipboard.writeText(invoiceResult.pixQrCode);
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2500);
    } catch {
      setErrorMessage("Não foi possível copiar automaticamente. Selecione o código manualmente.");
    }
  }

  if (requiresCustomQuote) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6">
        <h3 className="text-lg font-black text-[#0B1D36]">
          Plano Sob Consulta (Acima de 2.000 Pessoas Engajadas)
        </h3>
        <p className="mt-2 text-sm leading-6 text-slate-700">
          Sua igreja conta atualmente com{" "}
          <strong className="text-[#0B1D36]">{engagedPeopleCount}</strong> pessoas engajadas
          em pequenos grupos, ministérios ou departamentos. Nossa equipe comercial configura uma
          faixa dedicada sob medida para sua congregação.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a
            href="mailto:comercial@meuchamado.org?subject=Plano%20Personalizado%20Meu%20Chamado"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B1D36] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#122B4A]"
          >
            <Mail className="h-4 w-4 text-[#D4AF37]" />
            Solicitar Proposta Comercial
          </a>
          <span className="text-xs font-semibold text-slate-600">
            comercial@meuchamado.org
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            1. Forma de Pagamento (Mercado Pago)
          </p>
          <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMethod("pix")}
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                method === "pix"
                  ? "border-[#0B1D36] bg-[#0B1D36]/5 ring-1 ring-[#0B1D36]"
                  : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <QrCode className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-black text-[#0B1D36]">Pix Instantâneo</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  QR Code e Copia e Cola com confirmação automática em segundos.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMethod("checkout_pro")}
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                method === "checkout_pro"
                  ? "border-[#0B1D36] bg-[#0B1D36]/5 ring-1 ring-[#0B1D36]"
                  : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                <CreditCard className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-black text-[#0B1D36]">
                  Cartão / Pagamento Digital
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Checkout seguro do Mercado Pago com cartão de crédito ou saldo.
                </p>
              </div>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="billing-payer-document"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              CPF do Responsável (ou CNPJ)
            </label>
            <input
              id="billing-payer-document"
              name="payerDocument"
              type="text"
              inputMode="numeric"
              required
              value={payerDocument}
              onChange={(e) => setPayerDocument(formatCpfCnpjInput(e.target.value))}
              placeholder="000.000.000-00"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#0B1D36] focus:ring-2 focus:ring-[#0B1D36]/15"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Enviado com segurança ao Mercado Pago. Salvamos apenas os 4 últimos dígitos
              {payerDocumentLast4 && payerDocumentType
                ? ` (último usado: ${payerDocumentType} ••••${payerDocumentLast4}).`
                : "."}
            </p>
          </div>

          <div>
            <label
              htmlFor="billing-payer-email"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              E-mail para Comprovante
            </label>
            <input
              id="billing-payer-email"
              name="payerEmail"
              type="email"
              required
              value={payerEmail}
              onChange={(e) => setPayerEmail(e.target.value)}
              placeholder="financeiro@igreja.org"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0B1D36] outline-none transition focus:border-[#0B1D36] focus:ring-2 focus:ring-[#0B1D36]/15"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Valor apurado no servidor: <strong>{formattedMonthlyPrice}</strong> ({planTierName}).
            </p>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800"
          >
            {errorMessage}
          </div>
        )}

        {customQuoteMessage && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">
            {customQuoteMessage}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Processamento seguro via Mercado Pago</span>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B1D36] px-5 py-2.5 text-sm font-black text-white shadow-xs transition hover:bg-[#122B4A] disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin text-[#D4AF37]" />
                <span>Gerando cobrança...</span>
              </>
            ) : method === "pix" ? (
              <>
                <QrCode className="h-4 w-4 text-[#D4AF37]" />
                <span>Gerar Pix ({formattedMonthlyPrice})</span>
              </>
            ) : (
              <>
                <CreditCard className="h-4 w-4 text-[#D4AF37]" />
                <span>Ir para Checkout Pro ({formattedMonthlyPrice})</span>
              </>
            )}
          </button>
        </div>
      </form>

      {invoiceResult && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                Cobrança Gerada com Sucesso
              </p>
              <p className="text-sm font-black text-[#0B1D36]">
                {invoiceResult.planTierName} · {invoiceResult.formattedAmount}
              </p>
            </div>
            <span className="rounded-full bg-white border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-800">
              Ref: {invoiceResult.externalReference.slice(0, 18)}…
            </span>
          </div>

          {invoiceResult.method === "pix" && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[200px_1fr] items-start">
              {invoiceResult.pixQrCodeBase64 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`data:image/png;base64,${invoiceResult.pixQrCodeBase64}`}
                    alt="QR Code Pix para pagamento da assinatura Meu Chamado"
                    className="h-44 w-44 object-contain"
                  />
                </div>
              )}

              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-700">
                  Escaneie o QR Code no aplicativo do seu banco ou copie o código{" "}
                  <strong>Pix Copia e Cola</strong> abaixo. A ativação ocorre automaticamente
                  assim que o Mercado Pago confirmar o pagamento.
                </p>

                {invoiceResult.pixQrCode && (
                  <div className="space-y-2">
                    <textarea
                      readOnly
                      rows={3}
                      value={invoiceResult.pixQrCode}
                      aria-label="Código Pix Copia e Cola"
                      className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyPixCode()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-800 cursor-pointer"
                    >
                      {copiedPix ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Código Pix copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copiar código Pix</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {invoiceResult.pixExpiresAt && (
                  <p className="text-[11px] font-semibold text-slate-500">
                    Validade do QR Code:{" "}
                    {new Date(invoiceResult.pixExpiresAt).toLocaleString("pt-BR")}
                  </p>
                )}
              </div>
            </div>
          )}

          {invoiceResult.method === "checkout_pro" && invoiceResult.checkoutUrl && (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-700">
                Clique abaixo para concluir o pagamento no ambiente seguro do Mercado Pago
                (Cartão de Crédito ou Pagamento Digital).
              </p>
              <a
                href={invoiceResult.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#0B1D36] px-5 py-2.5 text-sm font-black text-white transition hover:bg-[#122B4A]"
              >
                <span>Abrir Checkout Mercado Pago</span>
                <ExternalLink className="h-4 w-4 text-[#D4AF37]" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
