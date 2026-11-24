import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  dispatchTransactionalNotification,
  isResendLiveEnabled,
} from "@/lib/notifications/service";

export const dynamic = "force-dynamic";

function isCronAuthorized(req: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) return false;

  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const customHeader = req.headers.get("x-cron-secret")?.trim() ?? "";

  return bearer === configuredSecret || customHeader === configuredSecret;
}

async function handleCronSlaAlerts(req: NextRequest) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  const now = new Date();
  const fourHoursAhead = new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString();

  // Varre próximos passos abertos próximos do vencimento (<4h) ou vencidos
  const { data: urgentSteps, error: stepsError } = await admin
    .from("next_steps")
    .select("id, church_id, person_id, responsible_person_id, title, due_at, status")
    .in("status", ["pending", "in_progress"])
    .not("due_at", "is", null)
    .lte("due_at", fourHoursAhead)
    .order("due_at", { ascending: true })
    .limit(100);

  if (stepsError) {
    return NextResponse.json({ error: stepsError.message }, { status: 500 });
  }

  const steps = urgentSteps ?? [];
  if (steps.length === 0) {
    return NextResponse.json({
      ok: true,
      scanned: 0,
      alertsDispatched: 0,
      dryRun: !isResendLiveEnabled(),
    });
  }

  const churchIds = Array.from(new Set(steps.map((s) => s.church_id)));
  const personIds = Array.from(
    new Set(
      steps
        .flatMap((s) => [s.person_id, s.responsible_person_id])
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [churchesRes, peopleRes] = await Promise.all([
    admin.from("churches").select("id, name").in("id", churchIds),
    personIds.length > 0
      ? admin.from("people").select("id, full_name, email").in("id", personIds)
      : Promise.resolve({ data: [] }),
  ]);

  const churchMap = new Map((churchesRes.data ?? []).map((c: any) => [c.id, c.name]));
  const personMap = new Map((peopleRes.data ?? []).map((p: any) => [p.id, p]));
  const isDryRun = !isResendLiveEnabled();
  const hourBucket = now.toISOString().slice(0, 13);

  let alertsDispatched = 0;

  for (const step of steps) {
    const responsible = step.responsible_person_id
      ? personMap.get(step.responsible_person_id)
      : null;
    if (!responsible?.email) continue;

    const visitor = personMap.get(step.person_id);
    const isOverdue = new Date(step.due_at!).getTime() < now.getTime();
    const deadlineLabel = isOverdue ? "SLA Vencido" : "Vence em <4h";
    const churchName = churchMap.get(step.church_id) ?? "Igreja";

    const result = await dispatchTransactionalNotification(
      {
        churchId: step.church_id,
        churchName,
        type: "sla_alert",
        channel: "email",
        recipient: {
          personId: responsible.id,
          name: responsible.full_name,
          email: responsible.email,
        },
        data: {
          visitorName: visitor?.full_name ?? "Visitante",
          deadlineLabel,
          stepTitle: step.title,
        },
        idempotencyKey: `sla-${step.id}-${hourBucket}`.slice(0, 64),
      },
      { isDryRun },
    );

    if (result.success) alertsDispatched++;

    try {
      await admin.from("notification_logs").insert({
        church_id: step.church_id,
        recipient_email: responsible.email,
        recipient_person_id: responsible.id,
        notification_type: "sla_alert",
        channel: "email",
        status: result.success ? (isDryRun ? "queued" : "sent") : "failed",
        idempotency_key: result.idempotencyKey,
        payload: {
          nextStepId: step.id,
          deadlineLabel,
          dryRun: isDryRun,
        },
        error_message: result.error ?? null,
        sent_at: result.success ? result.sentAt : null,
      });
    } catch {
      // Silencia se notification_logs ainda não aplicada no banco
    }
  }

  return NextResponse.json({
    ok: true,
    scanned: steps.length,
    alertsDispatched,
    dryRun: isDryRun,
  });
}

export async function GET(req: NextRequest) {
  return handleCronSlaAlerts(req);
}

export async function POST(req: NextRequest) {
  return handleCronSlaAlerts(req);
}
