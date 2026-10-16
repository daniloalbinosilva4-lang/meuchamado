import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("next.config não injeta segredos de servidor no bundle", async () => {
  const config = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");

  for (const secret of [
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "RESEND_API_KEY",
  ]) {
    assert.doesNotMatch(config, new RegExp(`\\b${secret}\\b`));
  }
});
