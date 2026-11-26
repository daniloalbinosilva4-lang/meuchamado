import "server-only";

import crypto from "node:crypto";
import type { MercadoPagoPaymentStatus } from "./lifecycle";

const MERCADOPAGO_API_BASE = "https://api.mercadopago.com";

export interface NormalizedTaxDocument {
  type: "CPF" | "CNPJ";
  digits: string;
  last4: string;
}

function isValidCpfDigits(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(cpf[i]) * (10 - i);
  }
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(cpf[i]) * (11 - i);
  }
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(cpf[10]);
}

function isValidCnpjDigits(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj)) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(cnpj[i]) * weights1[i];
  }
  let rem = sum % 11;
  const check1 = rem < 2 ? 0 : 11 - rem;
  if (check1 !== Number(cnpj[12])) return false;

  sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += Number(cnpj[i]) * weights2[i];
  }
  rem = sum % 11;
  const check2 = rem < 2 ? 0 : 11 - rem;
  return check2 === Number(cnpj[13]);
}

/**
 * Valida e normaliza CPF (11 dígitos) ou CNPJ (14 dígitos) apenas no servidor.
 * Nunca persista `digits` em banco — salve somente `type` e `last4`.
 */
export function normalizeTaxDocument(raw: unknown): NormalizedTaxDocument | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && isValidCpfDigits(digits)) {
    return { type: "CPF", digits, last4: digits.slice(-4) };
  }
  if (digits.length === 14 && isValidCnpjDigits(digits)) {
    return { type: "CNPJ", digits, last4: digits.slice(-4) };
  }
  return null;
}

export interface VerifyMercadoPagoSignatureInput {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
  secret?: string | null;
}

export interface VerifyMercadoPagoSignatureResult {
  valid: boolean;
  reason?: string;
  ts?: string;
}

/**
 * Verifica assinatura HMAC-SHA256 oficial do Mercado Pago (fail-closed).
 * Manifest oficial: `id:<dataId>;request-id:<xRequestId>;ts:<ts>;`
 */
export function verifyMercadoPagoWebhookSignature(
  input: VerifyMercadoPagoSignatureInput,
): VerifyMercadoPagoSignatureResult {
  const secret = (input.secret ?? process.env.MERCADOPAGO_WEBHOOK_SECRET ?? "").trim();
  if (!secret) {
    return { valid: false, reason: "webhook_secret_missing" };
  }

  const rawHeader = (input.xSignature ?? "").trim();
  if (!rawHeader) {
    return { valid: false, reason: "signature_header_missing" };
  }

  let ts = "";
  let v1 = "";
  for (const part of rawHeader.split(",")) {
    const [rawKey, ...rest] = part.split("=");
    const key = rawKey?.trim().toLowerCase();
    const val = rest.join("=").trim();
    if (key === "ts") ts = val;
    if (key === "v1") v1 = val.toLowerCase();
  }

  if (!ts || !/^\d+$/.test(ts) || !v1 || !/^[0-9a-f]{64}$/.test(v1)) {
    return { valid: false, reason: "signature_header_malformed" };
  }

  const manifestParts: string[] = [];
  const dataId = (input.dataId ?? "").trim();
  const requestId = (input.xRequestId ?? "").trim();

  if (dataId) {
    manifestParts.push(`id:${dataId.toLowerCase()}`);
  }
  if (requestId) {
    manifestParts.push(`request-id:${requestId}`);
  }
  manifestParts.push(`ts:${ts}`);

  const manifest = `${manifestParts.join(";")};`;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(manifest)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const receivedBuf = Buffer.from(v1, "hex");

  if (
    expectedBuf.length !== receivedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return { valid: false, reason: "signature_mismatch", ts };
  }

  return { valid: true, ts };
}

export function getMercadoPagoAccessToken(overrideToken?: string | null): string | null {
  const token = (overrideToken ?? process.env.MERCADOPAGO_ACCESS_TOKEN ?? "").trim();
  return token.length > 0 ? token : null;
}

export interface MercadoPagoClientDeps {
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

export interface CreatePixPaymentParams {
  amountCents: number;
  description: string;
  externalReference: string;
  payerEmail: string;
  payerDocument: NormalizedTaxDocument;
  payerFirstName?: string;
  notificationUrl?: string;
}

export interface CreatedPixPaymentResult {
  providerPaymentId: string;
  status: MercadoPagoPaymentStatus;
  pixQrCode: string | null;
  pixQrCodeBase64: string | null;
  pixExpiresAt: string | null;
}

export async function createMercadoPagoPixPayment(
  params: CreatePixPaymentParams,
  deps: MercadoPagoClientDeps = {},
): Promise<CreatedPixPaymentResult> {
  const accessToken = getMercadoPagoAccessToken(deps.accessToken);
  if (!accessToken) {
    throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.");
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const transactionAmount = Number((params.amountCents / 100).toFixed(2));

  const payload: Record<string, unknown> = {
    transaction_amount: transactionAmount,
    description: params.description,
    payment_method_id: "pix",
    external_reference: params.externalReference,
    payer: {
      email: params.payerEmail,
      first_name: params.payerFirstName || undefined,
      identification: {
        type: params.payerDocument.type,
        number: params.payerDocument.digits,
      },
    },
  };

  if (params.notificationUrl) {
    payload.notification_url = params.notificationUrl;
  }

  const response = await fetchImpl(`${MERCADOPAGO_API_BASE}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": params.externalReference,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data || data.id === undefined || data.id === null) {
    const providerMessage =
      typeof data?.message === "string" ? data.message : `HTTP ${response.status}`;
    throw new Error(`Falha ao gerar cobrança Pix no Mercado Pago: ${providerMessage}`);
  }

  const pointOfInteraction =
    (data.point_of_interaction as Record<string, unknown> | undefined) ?? {};
  const transactionData =
    (pointOfInteraction.transaction_data as Record<string, unknown> | undefined) ?? {};

  return {
    providerPaymentId: String(data.id),
    status: normalizeMpStatus(data.status),
    pixQrCode:
      typeof transactionData.qr_code === "string" ? transactionData.qr_code : null,
    pixQrCodeBase64:
      typeof transactionData.qr_code_base64 === "string"
        ? transactionData.qr_code_base64
        : null,
    pixExpiresAt:
      typeof data.date_of_expiration === "string" ? data.date_of_expiration : null,
  };
}

export interface CreateCheckoutPreferenceParams {
  amountCents: number;
  title: string;
  description: string;
  externalReference: string;
  payerEmail: string;
  payerDocument: NormalizedTaxDocument;
  backUrlBase: string;
  notificationUrl?: string;
}

export interface CreatedCheckoutPreferenceResult {
  providerPreferenceId: string;
  checkoutUrl: string;
}

export async function createMercadoPagoCheckoutPreference(
  params: CreateCheckoutPreferenceParams,
  deps: MercadoPagoClientDeps = {},
): Promise<CreatedCheckoutPreferenceResult> {
  const accessToken = getMercadoPagoAccessToken(deps.accessToken);
  if (!accessToken) {
    throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.");
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const unitPrice = Number((params.amountCents / 100).toFixed(2));
  const cleanBase = params.backUrlBase.replace(/\/+$/, "");

  const payload: Record<string, unknown> = {
    items: [
      {
        title: params.title,
        description: params.description,
        quantity: 1,
        currency_id: "BRL",
        unit_price: unitPrice,
      },
    ],
    payer: {
      email: params.payerEmail,
      identification: {
        type: params.payerDocument.type,
        number: params.payerDocument.digits,
      },
    },
    external_reference: params.externalReference,
    statement_descriptor: "MEU CHAMADO",
    back_urls: {
      success: `${cleanBase}/assinatura?checkout=success`,
      pending: `${cleanBase}/assinatura?checkout=pending`,
      failure: `${cleanBase}/assinatura?checkout=failure`,
    },
    auto_return: "approved",
  };

  if (params.notificationUrl) {
    payload.notification_url = params.notificationUrl;
  }

  const response = await fetchImpl(`${MERCADOPAGO_API_BASE}/checkout/preferences`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const checkoutUrl =
    typeof data?.init_point === "string"
      ? data.init_point
      : typeof data?.sandbox_init_point === "string"
        ? data.sandbox_init_point
        : null;

  if (!response.ok || !data || !data.id || !checkoutUrl) {
    const providerMessage =
      typeof data?.message === "string" ? data.message : `HTTP ${response.status}`;
    throw new Error(`Falha ao criar Checkout Pro no Mercado Pago: ${providerMessage}`);
  }

  return {
    providerPreferenceId: String(data.id),
    checkoutUrl,
  };
}

export interface FetchedMercadoPagoPayment {
  id: string;
  status: MercadoPagoPaymentStatus;
  transactionAmount: number;
  externalReference: string | null;
  paymentMethodId: string | null;
  dateApproved: string | null;
}

export async function fetchMercadoPagoPayment(
  paymentId: string,
  deps: MercadoPagoClientDeps = {},
): Promise<FetchedMercadoPagoPayment> {
  const accessToken = getMercadoPagoAccessToken(deps.accessToken);
  if (!accessToken) {
    throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.");
  }

  const cleanId = paymentId.trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanId)) {
    throw new Error("Identificador de pagamento Mercado Pago inválido.");
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const response = await fetchImpl(`${MERCADOPAGO_API_BASE}/v1/payments/${cleanId}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data || data.id === undefined || data.id === null) {
    throw new Error(`Não foi possível consultar pagamento ${cleanId} no Mercado Pago (HTTP ${response.status}).`);
  }

  return {
    id: String(data.id),
    status: normalizeMpStatus(data.status),
    transactionAmount:
      typeof data.transaction_amount === "number"
        ? data.transaction_amount
        : Number(data.transaction_amount ?? 0),
    externalReference:
      typeof data.external_reference === "string" ? data.external_reference : null,
    paymentMethodId:
      typeof data.payment_method_id === "string" ? data.payment_method_id : null,
    dateApproved:
      typeof data.date_approved === "string" ? data.date_approved : null,
  };
}

function normalizeMpStatus(raw: unknown): MercadoPagoPaymentStatus {
  const str = typeof raw === "string" ? raw.toLowerCase() : "pending";
  switch (str) {
    case "approved":
    case "pending":
    case "in_process":
    case "authorized":
    case "rejected":
    case "cancelled":
    case "refunded":
    case "charged_back":
      return str;
    default:
      return "pending";
  }
}
