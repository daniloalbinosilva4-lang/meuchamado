import type { NextRequest } from "next/server";
import {
  handleGetOnboardingSession,
  handleImportOnboardingData,
  handleSaveOnboardingDraft,
} from "@/lib/onboarding/server-handlers";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ token: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  return handleGetOnboardingSession(token);
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  return handleSaveOnboardingDraft(request, token);
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  return handleImportOnboardingData(request, token);
}
