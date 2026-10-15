import { NextRequest } from "next/server";
import { handleResendOwnerInvitation } from "./logic";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ churchId: string }> | { churchId: string } }
) {
  return handleResendOwnerInvitation(request, context.params);
}
