import "server-only";

import { NextResponse } from "next/server";

export const PrivateApiResponse = {
  json(
    body: unknown,
    init: ResponseInit = {},
  ) {
    const headers = new Headers(init.headers);

    headers.set("Cache-Control", "no-store");
    headers.set("Vary", "Cookie");

    return NextResponse.json(body, {
      ...init,
      headers,
    });
  },
};
