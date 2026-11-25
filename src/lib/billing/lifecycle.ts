/**
 * MEU CHAMADO — RÉGUA DE ASSINATURA, TRIAL E GUARDS DE ACESSO (UI/API)
 *
 * Status oficiais:
 *   - trial: 30 dias grátis com acesso completo a partir da criação/ativação da igreja
 *   - active: assinatura regularizada com acesso completo
 *   - past_due: inadimplência inicial com acesso preservado e aviso APENAS para owner/administrator
 *   - restricted: somente leitura (mutações/criações bloqueadas com HTTP 402)
 *   - suspended: foco em regularização financeira (acesso operacional bloqueado, exceto billing/auth)
 */

export const SUBSCRIPTION_STATUSES = [
  "trial",
  "active",
  "past_due",
  "restricted",
  "suspended",
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const BILLING_ADMIN_ROLES = ["owner", "administrator"] as const;

export const TRIAL_DURATION_DAYS = 30;
export const DEFAULT_PAST_DUE_GRACE_DAYS = 7;
export const DEFAULT_RESTRICTED_GRACE_DAYS = 7;
export const DEFAULT_TRIAL_WARNING_THRESHOLD_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface BillingDunningPolicy {
  trialDurationDays: number;
  pastDueGraceDays: number;
  restrictedGraceDays: number;
  trialWarningThresholdDays: number;
}

export const DEFAULT_BILLING_DUNNING_POLICY: BillingDunningPolicy = {
  trialDurationDays: TRIAL_DURATION_DAYS,
  pastDueGraceDays: DEFAULT_PAST_DUE_GRACE_DAYS,
  restrictedGraceDays: DEFAULT_RESTRICTED_GRACE_DAYS,
  trialWarningThresholdDays: DEFAULT_TRIAL_WARNING_THRESHOLD_DAYS,
};

export interface SubscriptionLifecycleSnapshot {
  status: SubscriptionStatus;
  trialStartsAt: Date | string;
  trialEndsAt: Date | string;
  currentPeriodEnd?: Date | string | null;
  pastDueSince?: Date | string | null;
  restrictedAt?: Date | string | null;
  suspendedAt?: Date | string | null;
}

export interface EvaluatedSubscriptionLifecycle {
  effectiveStatus: SubscriptionStatus;
  persistedStatus: SubscriptionStatus;
  statusChanged: boolean;
  daysRemainingInTrial: number;
  daysOverdue: number;
  trialEndsAt: Date;
  nextDueAt: Date | null;
}

export interface BillingAccessPolicy {
  status: SubscriptionStatus;
  isBillingAdmin: boolean;
  canReadApp: boolean;
  canMutateApp: boolean;
  canAccessBilling: boolean;
  showTrialBanner: boolean;
  showPastDueBanner: boolean;
  showRestrictedBanner: boolean;
  requiresRegularizationFocus: boolean;
  httpBlockStatus: 402 | null;
  blockReasonCode: "subscription_restricted" | "subscription_suspended" | null;
}

function toDate(value: Date | string): Date {
  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new RangeError(`Data inválida na assinatura: ${String(value)}`);
  }
  return parsed;
}

export function isBillingAdminRole(role: string): boolean {
  return (BILLING_ADMIN_ROLES as readonly string[]).includes(role);
}

/**
 * Gera janela inicial de 30 dias grátis a partir da criação/ativação da igreja.
 */
export function createInitialTrialWindow(
  activatedAt: Date | string,
  trialDurationDays: number = TRIAL_DURATION_DAYS,
): { trialStartsAt: Date; trialEndsAt: Date } {
  const start = toDate(activatedAt);
  const end = new Date(start.getTime() + trialDurationDays * MS_PER_DAY);
  return {
    trialStartsAt: start,
    trialEndsAt: end,
  };
}

/**
 * Avalia o status efetivo da assinatura segundo a régua de inadimplência
 * a partir das datas de trial, período vigente e atraso.
 */
export function evaluateSubscriptionLifecycle(
  snapshot: SubscriptionLifecycleSnapshot,
  nowInput: Date | string = new Date(),
  policyOverrides: Partial<BillingDunningPolicy> = {},
): EvaluatedSubscriptionLifecycle {
  const policy: BillingDunningPolicy = {
    ...DEFAULT_BILLING_DUNNING_POLICY,
    ...policyOverrides,
  };

  const now = toDate(nowInput);
  const trialEndsAt = toDate(snapshot.trialEndsAt);
  const currentPeriodEnd = snapshot.currentPeriodEnd
    ? toDate(snapshot.currentPeriodEnd)
    : null;
  const pastDueSince = snapshot.pastDueSince
    ? toDate(snapshot.pastDueSince)
    : null;

  // Se já foi suspensa explicitamente, permanece suspensa até regularização/pagamento
  if (snapshot.status === "suspended") {
    const overdueOrigin = pastDueSince ?? currentPeriodEnd ?? trialEndsAt;
    const daysOverdue = Math.max(
      0,
      Math.ceil((now.getTime() - overdueOrigin.getTime()) / MS_PER_DAY),
    );
    return {
      effectiveStatus: "suspended",
      persistedStatus: snapshot.status,
      statusChanged: false,
      daysRemainingInTrial: 0,
      daysOverdue,
      trialEndsAt,
      nextDueAt: currentPeriodEnd ?? trialEndsAt,
    };
  }

  // Trial vigente (acesso completo até trialEndsAt inclusive)
  if (snapshot.status === "trial" && now.getTime() <= trialEndsAt.getTime()) {
    const remainingMs = trialEndsAt.getTime() - now.getTime();
    const daysRemainingInTrial = Math.max(0, Math.ceil(remainingMs / MS_PER_DAY));
    return {
      effectiveStatus: "trial",
      persistedStatus: snapshot.status,
      statusChanged: false,
      daysRemainingInTrial,
      daysOverdue: 0,
      trialEndsAt,
      nextDueAt: trialEndsAt,
    };
  }

  // Assinatura ativa dentro do período pago (inclusive na data-limite)
  if (
    snapshot.status === "active" &&
    currentPeriodEnd !== null &&
    now.getTime() <= currentPeriodEnd.getTime()
  ) {
    return {
      effectiveStatus: "active",
      persistedStatus: snapshot.status,
      statusChanged: false,
      daysRemainingInTrial: 0,
      daysOverdue: 0,
      trialEndsAt,
      nextDueAt: currentPeriodEnd,
    };
  }

  // Fora do trial ou período vencido: aplica régua past_due -> restricted -> suspended
  const overdueOrigin =
    pastDueSince ??
    (snapshot.status === "trial"
      ? trialEndsAt
      : currentPeriodEnd ?? trialEndsAt);

  const overdueMs = Math.max(0, now.getTime() - overdueOrigin.getTime());
  const daysOverdue = overdueMs === 0 ? 0 : Math.ceil(overdueMs / MS_PER_DAY);

  const pastDueCutoff = policy.pastDueGraceDays;
  const restrictedCutoff = policy.pastDueGraceDays + policy.restrictedGraceDays;

  let effectiveStatus: SubscriptionStatus;
  if (daysOverdue <= pastDueCutoff) {
    // Se já estava em restricted manualmente, não regride para past_due sem pagamento
    effectiveStatus =
      snapshot.status === "restricted" ? "restricted" : "past_due";
  } else if (daysOverdue <= restrictedCutoff) {
    effectiveStatus = "restricted";
  } else {
    effectiveStatus = "suspended";
  }

  return {
    effectiveStatus,
    persistedStatus: snapshot.status,
    statusChanged: effectiveStatus !== snapshot.status,
    daysRemainingInTrial: 0,
    daysOverdue,
    trialEndsAt,
    nextDueAt: currentPeriodEnd ?? trialEndsAt,
  };
}

/**
 * Resolve a política de acesso de UI/API considerando o status efetivo e o papel do usuário.
 */
export function evaluateBillingAccessPolicy(
  status: SubscriptionStatus,
  role: string,
  options?: {
    daysRemainingInTrial?: number;
    trialWarningThresholdDays?: number;
  },
): BillingAccessPolicy {
  const isBillingAdmin = isBillingAdminRole(role);
  const trialWarningThreshold =
    options?.trialWarningThresholdDays ?? DEFAULT_TRIAL_WARNING_THRESHOLD_DAYS;
  const daysRemainingInTrial = options?.daysRemainingInTrial;

  const showTrialBanner =
    status === "trial" &&
    isBillingAdmin &&
    (daysRemainingInTrial === undefined ||
      daysRemainingInTrial <= trialWarningThreshold);

  switch (status) {
    case "trial":
    case "active":
      return {
        status,
        isBillingAdmin,
        canReadApp: true,
        canMutateApp: true,
        canAccessBilling: isBillingAdmin,
        showTrialBanner,
        showPastDueBanner: false,
        showRestrictedBanner: false,
        requiresRegularizationFocus: false,
        httpBlockStatus: null,
        blockReasonCode: null,
      };

    case "past_due":
      return {
        status,
        isBillingAdmin,
        canReadApp: true,
        canMutateApp: true,
        canAccessBilling: isBillingAdmin,
        showTrialBanner: false,
        // Regra comercial #3: aviso em past_due APENAS para owner/administrator
        showPastDueBanner: isBillingAdmin,
        showRestrictedBanner: false,
        requiresRegularizationFocus: false,
        httpBlockStatus: null,
        blockReasonCode: null,
      };

    case "restricted":
      return {
        status,
        isBillingAdmin,
        canReadApp: true,
        // Regra comercial #3: somente leitura nas mutações/criações
        canMutateApp: false,
        canAccessBilling: isBillingAdmin,
        showTrialBanner: false,
        showPastDueBanner: false,
        showRestrictedBanner: true,
        requiresRegularizationFocus: false,
        httpBlockStatus: 402,
        blockReasonCode: "subscription_restricted",
      };

    case "suspended":
      return {
        status,
        isBillingAdmin,
        // Regra comercial #3: foco em regularização financeira
        canReadApp: false,
        canMutateApp: false,
        canAccessBilling: isBillingAdmin,
        showTrialBanner: false,
        showPastDueBanner: false,
        showRestrictedBanner: false,
        requiresRegularizationFocus: true,
        httpBlockStatus: 402,
        blockReasonCode: "subscription_suspended",
      };
  }
}

export type MercadoPagoPaymentStatus =
  | "pending"
  | "in_process"
  | "authorized"
  | "approved"
  | "rejected"
  | "cancelled"
  | "refunded"
  | "charged_back";

export interface WebhookSubscriptionTransition {
  nextSubscriptionStatus: SubscriptionStatus;
  nextInvoiceStatus: "pending" | "paid" | "failed" | "cancelled" | "refunded";
  nextPeriodStart: Date | null;
  nextPeriodEnd: Date | null;
  clearDunningTimestamps: boolean;
}

/**
 * Mapeia o status retornado pela API do Mercado Pago para transição idempotente
 * de assinatura e fatura.
 */
export function resolveMercadoPagoPaymentTransition(
  currentStatus: SubscriptionStatus,
  mpStatus: MercadoPagoPaymentStatus,
  paidAtInput: Date | string = new Date(),
  billingCycleDays: number = 30,
): WebhookSubscriptionTransition {
  const paidAt = toDate(paidAtInput);

  if (mpStatus === "approved") {
    return {
      nextSubscriptionStatus: "active",
      nextInvoiceStatus: "paid",
      nextPeriodStart: paidAt,
      nextPeriodEnd: new Date(paidAt.getTime() + billingCycleDays * MS_PER_DAY),
      clearDunningTimestamps: true,
    };
  }

  if (mpStatus === "refunded" || mpStatus === "charged_back") {
    return {
      nextSubscriptionStatus:
        currentStatus === "active" ? "past_due" : currentStatus,
      nextInvoiceStatus: "refunded",
      nextPeriodStart: null,
      nextPeriodEnd: null,
      clearDunningTimestamps: false,
    };
  }

  if (mpStatus === "cancelled") {
    return {
      nextSubscriptionStatus: currentStatus,
      nextInvoiceStatus: "cancelled",
      nextPeriodStart: null,
      nextPeriodEnd: null,
      clearDunningTimestamps: false,
    };
  }

  if (mpStatus === "rejected") {
    return {
      nextSubscriptionStatus: currentStatus,
      nextInvoiceStatus: "failed",
      nextPeriodStart: null,
      nextPeriodEnd: null,
      clearDunningTimestamps: false,
    };
  }

  // pending, in_process, authorized
  return {
    nextSubscriptionStatus: currentStatus,
    nextInvoiceStatus: "pending",
    nextPeriodStart: null,
    nextPeriodEnd: null,
    clearDunningTimestamps: false,
  };
}
