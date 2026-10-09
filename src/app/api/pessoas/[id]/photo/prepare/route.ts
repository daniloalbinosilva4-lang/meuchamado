import { type NextRequest } from "next/server";
import { executePrepareLogic } from "../logic";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return executePrepareLogic(request, await params, null, null);
}
