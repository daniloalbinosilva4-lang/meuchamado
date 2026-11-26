import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  DEFAULT_BILLING_PLAN_TIERS,
  evaluateSubscriptionLifecycle,
  resolveBillingPlanTier,
  type BillingPlanTier,
  type SubscriptionStatus,
} from "@/lib/billing";

export interface AdminSubscriptionInvoiceSummary {
  id: string;
  externalReference: string;
  amountCents: number;
  status: string;
  paymentMethod: string | null;
  dueAt: string;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminChurchSubscriptionItem {
  churchId: string;
  churchName: string;
  churchSlug: string | null;
  createdAt: string;
  ownerEmail: string | null;
  engagedPeopleCount: number;
  planTierCode: string;
  planTierName: string;
  customMonthlyPriceCents: number | null;
  effectiveMonthlyPriceCents: number | null;
  formattedMonthlyPrice: string;
  requiresCustomQuote: boolean;
  persistedStatus: SubscriptionStatus;
  effectiveStatus: SubscriptionStatus;
  trialStartsAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  dueAt: string | null;
  daysRemainingInTrial: number;
  daysOverdue: number;
  recentInvoices: AdminSubscriptionInvoiceSummary[];
}

export interface AdminSubscriptionsSummary {
  totalChurches: number;
  trialCount: number;
  activeCount: number;
  overdueOrExpiredCount: number;
  estimatedMrrCents: number;
}

export interface AdminSubscriptionsOverview {
  summary: AdminSubscriptionsSummary;
  churches: AdminChurchSubscriptionItem[];
  generatedAt: string;
}

export async function loadAdminSubscriptionsOverview(
  adminOverride?: ReturnType<typeof createAdminSupabaseClient>,
  now: Date = new Date(),
): Promise<AdminSubscriptionsOverview> {
  const admin = adminOverride ?? createAdminSupabaseClient();

  const [churchesRes, subsRes, tiersRes, invoicesRes, ownersRes] = await Promise.all([
    admin.from("churches").select("id, name, slug, created_at").order("created_at", { ascending: false }),
    admin
      .from("church_subscriptions")
      .select(
        "id, church_id, status, plan_tier_code, custom_monthly_price_cents, trial_starts_at, trial_ends_at, current_period_end, past_due_since, restricted_at, suspended_at, engaged_people_snapshot, payer_email",
      ),
    admin
      .from("billing_plan_tiers")
      .select("code, name, min_engaged_people, max_engaged_people, monthly_price_cents, currency, is_custom_quote, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    admin
      .from("billing_invoices")
      .select(
        "id, church_id, external_reference, amount_cents, status, payment_method, due_at, paid_at, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(500),
    admin
      .from("church_memberships")
      .select("church_id, auth_user_id, person_id, role")
      .in("role", ["owner", "administrator"])
      .eq("status", "active"),
  ]);

  if (churchesRes.error) {
    throw new Error(`Erro ao carregar igrejas: ${churchesRes.error.message}`);
  }

  const churches = (churchesRes.data ?? []) as Array<{
    id: string;
    name: string;
    slug: string | null;
    created_at: string;
  }>;

  const subsMap = new Map<string, Record<string, unknown>>(
    ((subsRes.data ?? []) as Array<Record<string, unknown>>).map((s) => [
      String(s.church_id),
      s,
    ]),
  );

  const tiers: BillingPlanTier[] =
    tiersRes.data && tiersRes.data.length > 0
      ? (tiersRes.data as Array<Record<string, unknown>>).map((t) => ({
          code: t.code as BillingPlanTier["code"],
          name: String(t.name),
          minEngagedPeople: Number(t.min_engaged_people ?? 0),
          maxEngagedPeople:
            t.max_engaged_people === null || t.max_engaged_people === undefined
              ? null
              : Number(t.max_engaged_people),
          monthlyPriceCents:
            t.monthly_price_cents === null || t.monthly_price_cents === undefined
              ? null
              : Number(t.monthly_price_cents),
          currency: "BRL",
          isCustomQuote: Boolean(t.is_custom_quote),
          sortOrder: Number(t.sort_order ?? 0),
        }))
      : [...DEFAULT_BILLING_PLAN_TIERS];

  const invoicesByChurch = new Map<string, AdminSubscriptionInvoiceSummary[]>();
  for (const inv of (invoicesRes.data ?? []) as Array<Record<string, unknown>>) {
    const cid = String(inv.church_id ?? "");
    if (!cid) continue;
    const list = invoicesByChurch.get(cid) ?? [];
    if (list.length < 5) {
      list.push({
        id: String(inv.id),
        externalReference: String(inv.external_reference ?? ""),
        amountCents: Number(inv.amount_cents ?? 0),
        status: String(inv.status ?? "pending"),
        paymentMethod: inv.payment_method ? String(inv.payment_method) : null,
        dueAt: String(inv.due_at ?? inv.created_at ?? ""),
        paidAt: inv.paid_at ? String(inv.paid_at) : null,
        createdAt: String(inv.created_at ?? ""),
      });
      invoicesByChurch.set(cid, list);
    }
  }

  const memberships = (ownersRes.data ?? []) as Array<{
    church_id: string;
    auth_user_id: string;
    person_id: string | null;
    role: string;
  }>;

  const personIds = Array.from(
    new Set(memberships.map((m) => m.person_id).filter((id): id is string => Boolean(id))),
  );
  const peopleRes =
    personIds.length > 0
      ? await admin.from("people").select("id, email").in("id", personIds)
      : { data: [] };

  const personEmailMap = new Map<string, string>(
    (peopleRes.data ?? [])
      .filter((p: { id: string; email?: string | null }) => Boolean(p.email))
      .map((p: { id: string; email: string }) => [p.id, p.email]),
  );

  const authEmailCache = new Map<string, string | null>();
  async function resolveResponsibleEmail(
    churchId: string,
    payerEmail: string | null,
  ): Promise<string | null> {
    if (payerEmail && payerEmail.includes("@")) return payerEmail;
    const churchOwners = memberships
      .filter((m) => m.church_id === churchId)
      .sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : 0));

    for (const m of churchOwners) {
      if (m.person_id) {
        const email = personEmailMap.get(m.person_id);
        if (email) return email;
      }
      if (m.auth_user_id) {
        if (!authEmailCache.has(m.auth_user_id)) {
          try {
            const { data } = await admin.auth.admin.getUserById(m.auth_user_id);
            authEmailCache.set(m.auth_user_id, data?.user?.email ?? null);
          } catch {
            authEmailCache.set(m.auth_user_id, null);
          }
        }
        const email = authEmailCache.get(m.auth_user_id);
        if (email) return email;
      }
    }
    return null;
  }

  const engagedCountResults = await Promise.all(
    churches.map(async (church) => {
      try {
        const { data, error } = await admin.rpc("get_church_engaged_people_count", {
          target_church_id: church.id,
        });
        if (!error && typeof data === "number") {
          return [church.id, data] as const;
        }
      } catch {
        // Fallback para snapshot salvo em church_subscriptions
      }
      const sub = subsMap.get(church.id);
      return [church.id, Number(sub?.engaged_people_snapshot ?? 0)] as const;
    }),
  );
  const engagedCountMap = new Map<string, number>(engagedCountResults);

  const items: AdminChurchSubscriptionItem[] = [];

  for (const church of churches) {
    const sub = subsMap.get(church.id);
    const engagedPeopleCount = engagedCountMap.get(church.id) ?? 0;
    const customMonthlyPriceCents =
      typeof sub?.custom_monthly_price_cents === "number"
        ? sub.custom_monthly_price_cents
        : null;

    const resolvedPlan = resolveBillingPlanTier(engagedPeopleCount, {
      tiers,
      customMonthlyPriceCents,
    });

    const persistedStatus = (sub?.status as SubscriptionStatus | undefined) ?? "trial";
    const trialStartsAt = sub?.trial_starts_at
      ? String(sub.trial_starts_at)
      : church.created_at;
    const trialEndsAt = sub?.trial_ends_at
      ? String(sub.trial_ends_at)
      : new Date(new Date(church.created_at).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const currentPeriodEnd = sub?.current_period_end ? String(sub.current_period_end) : null;

    const lifecycle = evaluateSubscriptionLifecycle(
      {
        status: persistedStatus,
        trialStartsAt,
        trialEndsAt,
        currentPeriodEnd,
        pastDueSince: sub?.past_due_since ? String(sub.past_due_since) : null,
        restrictedAt: sub?.restricted_at ? String(sub.restricted_at) : null,
        suspendedAt: sub?.suspended_at ? String(sub.suspended_at) : null,
      },
      now,
    );

    const ownerEmail = await resolveResponsibleEmail(
      church.id,
      sub?.payer_email ? String(sub.payer_email) : null,
    );

    items.push({
      churchId: church.id,
      churchName: church.name,
      churchSlug: church.slug ?? null,
      createdAt: church.created_at,
      ownerEmail,
      engagedPeopleCount,
      planTierCode: resolvedPlan.tier.code,
      planTierName: resolvedPlan.tier.name,
      customMonthlyPriceCents,
      effectiveMonthlyPriceCents: resolvedPlan.effectiveMonthlyPriceCents,
      formattedMonthlyPrice: resolvedPlan.formattedMonthlyPrice,
      requiresCustomQuote: resolvedPlan.requiresCustomQuote,
      persistedStatus,
      effectiveStatus: lifecycle.effectiveStatus,
      trialStartsAt,
      trialEndsAt,
      currentPeriodEnd,
      dueAt:
        lifecycle.effectiveStatus === "trial"
          ? trialEndsAt
          : currentPeriodEnd ?? trialEndsAt,
      daysRemainingInTrial: lifecycle.daysRemainingInTrial,
      daysOverdue: lifecycle.daysOverdue,
      recentInvoices: invoicesByChurch.get(church.id) ?? [],
    });
  }

  const summary: AdminSubscriptionsSummary = {
    totalChurches: items.length,
    trialCount: items.filter((i) => i.effectiveStatus === "trial").length,
    activeCount: items.filter((i) => i.effectiveStatus === "active").length,
    overdueOrExpiredCount: items.filter((i) =>
      i.effectiveStatus === "past_due" ||
      i.effectiveStatus === "restricted" ||
      i.effectiveStatus === "suspended",
    ).length,
    estimatedMrrCents: items
      .filter((i) => i.effectiveStatus === "active" && i.effectiveMonthlyPriceCents !== null)
      .reduce((acc, i) => acc + (i.effectiveMonthlyPriceCents ?? 0), 0),
  };

  return {
    summary,
    churches: items,
    generatedAt: now.toISOString(),
  };
}
