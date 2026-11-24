import type { NextRequest } from "next/server";
import {
  handleCreatePlatformOnboardingLink,
  handleRevokePlatformOnboardingLinks,
} from "@/lib/onboarding/platform-link-service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ churchId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  const { churchId } = await context.params;
  return handleCreatePlatformOnboardingLink(request, churchId);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { churchId } = await context.params;
  return handleRevokePlatformOnboardingLinks(request, churchId);
}
