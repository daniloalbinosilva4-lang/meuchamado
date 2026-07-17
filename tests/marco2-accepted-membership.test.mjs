import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { selectCurrentMembership } from "../src/lib/auth/current-church-context-selection.ts";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function membership(overrides = {}) {
  return {
    id: "membership-a",
    church_id: "church-a",
    person_id: "person-a",
    role: "pastor",
    status: "active",
    is_primary: true,
    accepted_at: "2026-07-16T00:00:00.000Z",
    ...overrides,
  };
}

async function source(relativePath) {
  return readFile(path.join(projectRoot, relativePath), "utf8");
}

test("selects one active and accepted membership", () => {
  const selected = selectCurrentMembership([membership()]);

  assert.equal(selected.ok, true);
  assert.equal(selected.ok && selected.membership.church_id, "church-a");
});

test("rejects pending, suspended and absent memberships", () => {
  assert.deepEqual(
    selectCurrentMembership([membership({ accepted_at: null })]),
    { ok: false, reason: "membership_missing" },
  );
  assert.deepEqual(
    selectCurrentMembership([membership({ status: "suspended" })]),
    { ok: false, reason: "membership_missing" },
  );
  assert.deepEqual(selectCurrentMembership([]), {
    ok: false,
    reason: "membership_missing",
  });
});

test("prefers the sole primary association and fails closed on ambiguity", () => {
  const primary = membership({ id: "primary", church_id: "church-a" });
  const secondary = membership({
    id: "secondary",
    church_id: "church-b",
    is_primary: false,
  });

  const selected = selectCurrentMembership([secondary, primary]);
  assert.equal(selected.ok && selected.membership.id, "primary");

  assert.deepEqual(
    selectCurrentMembership([
      membership({ id: "a", is_primary: false }),
      membership({ id: "b", church_id: "church-b", is_primary: false }),
    ]),
    { ok: false, reason: "membership_ambiguous" },
  );
});

test("server context requires an active profile and accepted membership", async () => {
  const helper = await source(
    "src/lib/auth/require-current-church-context.ts",
  );

  assert.match(helper, /profileResult\.data\.status !== "active"/);
  assert.match(helper, /\.eq\("status", "active"\)/);
  assert.match(helper, /\.not\("accepted_at", "is", null\)/);
  assert.match(helper, /selectCurrentMembership/);
});

test("proxy applies the same accepted and unambiguous membership gate", async () => {
  const proxy = await source("src/proxy.ts");

  assert.match(proxy, /selectCurrentMembership/);
  assert.match(proxy, /\.not\("accepted_at", "is", null\)/);
  assert.match(proxy, /profile\?\.status === "active"/);
  assert.match(proxy, /"\/admin\/:path\*"/);
  assert.doesNotMatch(proxy, /\.limit\(1\)\s*\.maybeSingle\(\)/);
});

test("pastoral pages resolve context before tenant-scoped reads", async () => {
  const pages = [
    "src/app/central-pastoral/page.tsx",
    "src/app/pessoas/page.tsx",
    "src/app/pessoas/[id]/page.tsx",
    "src/app/pessoas/[id]/proximo-passo/page.tsx",
  ];

  for (const page of pages) {
    const contents = await source(page);
    const contextPosition = contents.indexOf(
      "await resolveCurrentChurchContext(supabase)",
    );
    const peopleReadPosition = contents.indexOf('.from("people")');

    assert.ok(contextPosition >= 0, `${page} must resolve server context`);
    assert.ok(
      peopleReadPosition > contextPosition,
      `${page} must resolve context before reading people`,
    );
    assert.match(contents, /\.eq\("church_id", context\.churchId\)/);
  }
});

test("person UUID routes scope the lookup and return a generic not-found state", async () => {
  for (const page of [
    "src/app/pessoas/[id]/page.tsx",
    "src/app/pessoas/[id]/proximo-passo/page.tsx",
  ]) {
    const contents = await source(page);

    assert.match(contents, /\.eq\("id", id\)[\s\S]*?\.eq\("church_id", context\.churchId\)/);
    assert.match(contents, /notFound\(\)/);
  }
});

test("internal mutation APIs require the accepted server context", async () => {
  const routes = [
    "src/app/api/admin/team/route.ts",
    "src/app/api/next-steps/route.ts",
    "src/app/api/next-steps/status/route.ts",
    "src/app/api/journey/responsible/route.ts",
    "src/app/api/journey/milestones/complete/route.ts",
  ];

  for (const route of routes) {
    const contents = await source(route);
    assert.match(contents, /resolveCurrentChurchContext\(supabase\)/);
    assert.match(contents, /status: contextResult\.reason === "unauthenticated" \? 401 : 403|\["owner", "administrator"\]/);
  }
});
