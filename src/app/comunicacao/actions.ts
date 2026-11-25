"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  resolveCurrentChurchContext,
  type CurrentChurchContextResult,
} from "@/lib/auth/require-current-church-context";
import {
  enforceActionWriteBillingGuard,
  type BillingAccessStateRow,
} from "@/lib/billing/guard";
import {
  dispatchTransactionalNotification,
  isResendLiveEnabled,
} from "@/lib/notifications/service";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CommunicationSegment =
  | "ministry"
  | "life"
  | "consented_visitors";

export type CommunicationActionDeps = {
  supabaseClient?: any;
  contextResult?: CurrentChurchContextResult;
  billingAccessState?: BillingAccessStateRow | null;
  revalidate?: (path: string) => void;
  isDryRun?: boolean;
};

export async function sendSegmentedCommunicationAction(
  input: {
    segment: CommunicationSegment;
    targetId?: string | null;
    subject: string;
    message: string;
  },
  deps?: CommunicationActionDeps,
) {
  const subject = (input.subject ?? "").trim();
  const message = (input.message ?? "").trim();
  if (subject.length < 3) {
    return { error: "Informe o assunto do comunicado (mín. 3 caracteres)." };
  }
  if (message.length < 5) {
    return { error: "Informe o conteúdo da mensagem (mín. 5 caracteres)." };
  }

  const supabase = deps?.supabaseClient ?? (await createServerSupabaseClient());
  const ctxRes = deps?.contextResult ?? (await resolveCurrentChurchContext(supabase));
  if (!ctxRes.ok) {
    return { error: "Sessão inválida ou acesso negado." };
  }
  const { context } = ctxRes;
  if (!["owner", "administrator", "pastor", "leader"].includes(context.role)) {
    return { error: "Permissão insuficiente para enviar comunicados." };
  }

  const billingBlock = await enforceActionWriteBillingGuard(context, {
    supabaseClient: deps?.supabaseClient,
    accessStateOverride: deps?.billingAccessState,
  });
  if (billingBlock) {
    return { error: billingBlock.error, code: billingBlock.code };
  }

  let recipientPeople: Array<{ id: string; full_name: string; email: string | null }> = [];

  if (input.segment === "ministry") {
    if (!input.targetId || !UUID_REGEX.test(input.targetId.trim())) {
      return { error: "Selecione um ministério válido." };
    }
    const { data: mm } = await supabase
      .from("ministry_memberships")
      .select("person_id")
      .eq("church_id", context.churchId)
      .eq("ministry_id", input.targetId.trim())
      .eq("status", "active");

    const ids = Array.from(new Set((mm ?? []).map((row: any) => row.person_id).filter(Boolean)));
    if (ids.length > 0) {
      const { data: pList } = await supabase
        .from("people")
        .select("id, full_name, email")
        .eq("church_id", context.churchId)
        .neq("situation", "archived")
        .in("id", ids);
      recipientPeople = (pList ?? []) as any[];
    }
  } else if (input.segment === "life") {
    if (!input.targetId || !UUID_REGEX.test(input.targetId.trim())) {
      return { error: "Selecione um Life / Pequeno Grupo válido." };
    }
    const { data: lm } = await supabase
      .from("life_members")
      .select("person_id")
      .eq("life_id", input.targetId.trim());
    const ids = Array.from(new Set((lm ?? []).map((row: any) => row.person_id).filter(Boolean)));
    if (ids.length > 0) {
      const { data: pList } = await supabase
        .from("people")
        .select("id, full_name, email")
        .eq("church_id", context.churchId)
        .neq("situation", "archived")
        .in("id", ids);
      recipientPeople = (pList ?? []) as any[];
    }
  } else if (input.segment === "consented_visitors") {
    const { data: consents } = await supabase
      .from("person_contact_consents")
      .select("person_id, status")
      .eq("church_id", context.churchId)
      .eq("status", "granted");

    const consentedIds = Array.from(
      new Set((consents ?? []).map((c: any) => c.person_id).filter(Boolean)),
    );
    if (consentedIds.length > 0) {
      const { data: pList } = await supabase
        .from("people")
        .select("id, full_name, email")
        .eq("church_id", context.churchId)
        .eq("situation", "visitor")
        .in("id", consentedIds);
      recipientPeople = (pList ?? []) as any[];
    }
  }

  const validRecipients = recipientPeople.filter(
    (p) => typeof p.email === "string" && p.email.includes("@"),
  );

  if (validRecipients.length === 0) {
    return {
      error:
        "Nenhum destinatário elegível com e-mail válido e consentimento encontrado neste segmento.",
    };
  }

  const { data: churchRow } = await supabase
    .from("churches")
    .select("name")
    .eq("id", context.churchId)
    .maybeSingle();

  const churchName = churchRow?.name ?? "Igreja Local";
  const isDryRun = deps?.isDryRun ?? !isResendLiveEnabled();
  const batchStamp = new Date().toISOString().slice(0, 16);

  let sentCount = 0;
  let failedCount = 0;

  for (const person of validRecipients) {
    const dispatchResult = await dispatchTransactionalNotification(
      {
        churchId: context.churchId,
        churchName,
        type: "broadcast_announcement",
        channel: "email",
        recipient: {
          personId: person.id,
          name: person.full_name,
          email: person.email!,
        },
        data: { subject, message, segment: input.segment },
        idempotencyKey: `broadcast-${input.segment}-${person.id}-${batchStamp}`.slice(0, 64),
      },
      { isDryRun },
    );

    if (dispatchResult.success) sentCount++;
    else failedCount++;

    try {
      await supabase.from("notification_logs").insert({
        church_id: context.churchId,
        recipient_email: person.email!,
        recipient_person_id: person.id,
        notification_type: "broadcast_announcement",
        channel: "email",
        status: dispatchResult.success ? (isDryRun ? "queued" : "sent") : "failed",
        idempotency_key: dispatchResult.idempotencyKey,
        payload: {
          segment: input.segment,
          subject,
          dryRun: isDryRun,
        },
        error_message: dispatchResult.error ?? null,
        sent_at: dispatchResult.success ? dispatchResult.sentAt : null,
      });
    } catch {
      // Silencia apenas se notification_logs não existir antes da migração
    }
  }

  if (deps?.revalidate) deps.revalidate("/comunicacao");
  else {
    try {
      revalidatePath("/comunicacao");
    } catch {
      // outside Next runtime
    }
  }

  return {
    success: true,
    totalEligible: validRecipients.length,
    sentCount,
    failedCount,
    isDryRun,
  };
}
