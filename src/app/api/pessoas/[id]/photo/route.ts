import { type NextRequest } from "next/server";
import { executePostLogic, executeDeleteLogic } from "./logic";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return executePostLogic(request, await params, null, null);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return executeDeleteLogic(request, await params, null, null);
}
