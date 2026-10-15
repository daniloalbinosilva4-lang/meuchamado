import { type NextRequest } from "next/server";
import { handleAcceptInvite } from "./logic";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return handleAcceptInvite(request);
}
