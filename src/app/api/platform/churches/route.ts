import { NextRequest } from "next/server";
import { handleCreatePlatformChurch, handleListPlatformChurches } from "./logic";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return handleCreatePlatformChurch(request);
}

export async function GET(request: NextRequest) {
  return handleListPlatformChurches(request);
}
