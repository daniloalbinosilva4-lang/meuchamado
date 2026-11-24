import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  digestOnboardingToken,
  evaluateOnboardingLinkAvailability,
  isValidOnboardingToken,
  type OnboardingLinkRecord,
} from "./token";
import {
  executeIdempotentChurchOnboardingImport,
  loadInitialOnboardingPayloadForChurch,
  type OnboardingAdminClientLike,
} from "./import-service";
import type { OnboardingImportSummary, OnboardingSessionView } from "./types";
import { sanitizeDraftPayload, validateFlexibleOnboardingPayload } from "./validation";

export type OnboardingRouteDependencies = {
  adminClient?: OnboardingAdminClientLike | null;
  now?: Date;
};

function getAdminClient(deps: OnboardingRouteDependencies): OnboardingAdminClientLike | null {
  if (deps.adminClient !== undefined) return deps.adminClient;
  try {
    return createAdminSupabaseClient() as unknown as OnboardingAdminClientLike;
  } catch {
    return null;
  }
}

async function resolveLinkByToken(
  admin: OnboardingAdminClientLike,
  rawToken: string,
  now?: Date,
): Promise<
  | { ok: true; link: OnboardingLinkRecord; effectiveStatus: "active" | "completed" }
  | { ok: false; status: number; error: string; reason: string }
> {
  if (!isValidOnboardingToken(rawToken)) {
    return {
      ok: false,
      status: 404,
      reason: "invalid_token",
      error: "Link de onboarding inválido ou malformado.",
    };
  }

  const tokenHash = digestOnboardingToken(rawToken);
  const { data, error } = await admin
    .from("church_onboarding_links")
    .select(
      "id, church_id, status, label, expires_at, revoked_at, draft_payload, last_draft_saved_at, last_imported_at, completed_at, last_import_summary",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      status: 500,
      reason: "database_error",
      error: "Não foi possível validar este link de onboarding no momento.",
    };
  }

  const link = (data as OnboardingLinkRecord | null) ?? null;
  const availability = evaluateOnboardingLinkAvailability(link, now);

  if (!availability.available) {
    const statusMap: Record<"not_found" | "revoked" | "expired", { status: number; message: string }> = {
      not_found: { status: 404, message: "Link de onboarding não encontrado." },
      revoked: { status: 410, message: "Este link de onboarding foi revogado pela equipe responsável." },
      expired: { status: 410, message: "Este link de onboarding expirou. Solicite um novo link." },
    };
    const info = statusMap[availability.reason];
    return {
      ok: false,
      status: info.status,
      reason: availability.reason,
      error: info.message,
    };
  }

  if (!link) {
    return {
      ok: false,
      status: 404,
      reason: "not_found",
      error: "Link de onboarding não encontrado.",
    };
  }

  return {
    ok: true,
    link,
    effectiveStatus: availability.effectiveStatus,
  };
}

export async function handleGetOnboardingSession(
  rawToken: string,
  deps: OnboardingRouteDependencies = {},
): Promise<NextResponse> {
  const admin = getAdminClient(deps);
  if (!admin) {
    return NextResponse.json(
      { error: "Configuração administrativa indisponível no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const resolved = await resolveLinkByToken(admin, rawToken, deps.now);
  if (!resolved.ok) {
    return NextResponse.json(
      { error: resolved.error, reason: resolved.reason },
      { status: resolved.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { link, effectiveStatus } = resolved;
  const initialPayload = await loadInitialOnboardingPayloadForChurch(
    admin,
    link.church_id,
    link.draft_payload,
  );

  const session: OnboardingSessionView = {
    linkId: link.id,
    churchId: link.church_id,
    status: effectiveStatus,
    label: link.label ?? null,
    expiresAt: link.expires_at,
    lastDraftSavedAt: link.last_draft_saved_at ?? null,
    lastImportedAt: link.last_imported_at ?? null,
    lastImportSummary:
      link.last_import_summary &&
      typeof link.last_import_summary === "object" &&
      "importedAt" in (link.last_import_summary as Record<string, unknown>)
        ? (link.last_import_summary as OnboardingImportSummary)
        : null,
    payload: initialPayload,
  };

  return NextResponse.json(
    { ok: true, session },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleSaveOnboardingDraft(
  request: NextRequest,
  rawToken: string,
  deps: OnboardingRouteDependencies = {},
): Promise<NextResponse> {
  const admin = getAdminClient(deps);
  if (!admin) {
    return NextResponse.json(
      { error: "Configuração administrativa indisponível no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const resolved = await resolveLinkByToken(admin, rawToken, deps.now);
  if (!resolved.ok) {
    return NextResponse.json(
      { error: resolved.error, reason: resolved.reason },
      { status: resolved.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const payload =
    body && typeof body === "object" && "payload" in body
      ? (body as { payload: unknown }).payload
      : body;

  const sanitized = sanitizeDraftPayload(payload);
  const savedAt = (deps.now ?? new Date()).toISOString();

  const { error: updateError } = await admin
    .from("church_onboarding_links")
    .update({
      draft_payload: sanitized,
      last_draft_saved_at: savedAt,
      updated_at: savedAt,
    })
    .eq("id", resolved.link.id)
    .eq("church_id", resolved.link.church_id);

  if (updateError) {
    return NextResponse.json(
      { error: "Falha ao salvar o rascunho no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { ok: true, lastDraftSavedAt: savedAt, payload: sanitized },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleImportOnboardingData(
  request: NextRequest,
  rawToken: string,
  deps: OnboardingRouteDependencies = {},
): Promise<NextResponse> {
  const admin = getAdminClient(deps);
  if (!admin) {
    return NextResponse.json(
      { error: "Configuração administrativa indisponível no servidor." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const resolved = await resolveLinkByToken(admin, rawToken, deps.now);
  if (!resolved.ok) {
    return NextResponse.json(
      { error: resolved.error, reason: resolved.reason },
      { status: resolved.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawPayload =
    body && typeof body === "object" && "payload" in body
      ? (body as { payload: unknown }).payload
      : body;

  const validation = validateFlexibleOnboardingPayload(rawPayload);
  if (!validation.hasAnyImportableData) {
    return NextResponse.json(
      {
        error: "Preencha ao menos o nome da igreja ou uma linha válida em Ministérios, Grupos ou Pessoas antes de importar.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const { summary, normalizedPayload } =
      await executeIdempotentChurchOnboardingImport(
        admin,
        resolved.link.church_id,
        validation.normalized,
      );

    await admin
      .from("church_onboarding_links")
      .update({
        status: "completed",
        draft_payload: normalizedPayload,
        last_draft_saved_at: summary.importedAt,
        last_imported_at: summary.importedAt,
        completed_at: resolved.link.completed_at ?? summary.importedAt,
        last_import_summary: summary,
        updated_at: summary.importedAt,
      })
      .eq("id", resolved.link.id)
      .eq("church_id", resolved.link.church_id);

    return NextResponse.json(
      {
        ok: true,
        summary,
        warnings: validation.warnings,
        payload: normalizedPayload,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Não foi possível concluir a importação dos dados.";
    return NextResponse.json(
      { error: message },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
