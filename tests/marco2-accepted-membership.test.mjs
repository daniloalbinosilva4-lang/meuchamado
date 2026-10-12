import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { selectCurrentMembership } from "../src/lib/auth/current-church-context-selection.ts";
import {
  ACTIVE_CHURCH_COOKIE,
  getActiveChurchCookieOptions,
} from "../src/lib/auth/active-church-cookie.ts";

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

test("switches between two active and accepted churches based on preference", () => {
  const churchA = membership({
    id: "membership-a",
    church_id: "church-a",
    role: "owner",
    is_primary: true,
  });
  const churchB = membership({
    id: "membership-b",
    church_id: "church-b",
    role: "administrator",
    is_primary: false,
  });

  // Default without preference selects sole primary (church A)
  const defaultSelected = selectCurrentMembership([churchA, churchB]);
  assert.equal(defaultSelected.ok, true);
  assert.equal(defaultSelected.membership.church_id, "church-a");
  assert.equal(defaultSelected.membership.role, "owner");

  // Preference for church B selects church B with its respective role
  const switchedToB = selectCurrentMembership([churchA, churchB], "church-b");
  assert.equal(switchedToB.ok, true);
  assert.equal(switchedToB.membership.church_id, "church-b");
  assert.equal(switchedToB.membership.role, "administrator");

  // Preference for church A selects church A with its respective role
  const switchedToA = selectCurrentMembership([churchA, churchB], "church-a");
  assert.equal(switchedToA.ok, true);
  assert.equal(switchedToA.membership.church_id, "church-a");
  assert.equal(switchedToA.membership.role, "owner");
});

test("rejects preference pointing to pending, suspended, or unassociated church", () => {
  const validPrimary = membership({
    id: "membership-a",
    church_id: "church-a",
    is_primary: true,
  });
  const pending = membership({
    id: "membership-pending",
    church_id: "church-pending",
    is_primary: false,
    accepted_at: null,
  });
  const suspended = membership({
    id: "membership-suspended",
    church_id: "church-suspended",
    is_primary: false,
    status: "suspended",
  });

  // Preference pointing to pending church is rejected; falls back to primary
  const selectedPending = selectCurrentMembership(
    [validPrimary, pending, suspended],
    "church-pending",
  );
  assert.equal(selectedPending.ok, true);
  assert.equal(selectedPending.membership.church_id, "church-a");

  // Preference pointing to suspended church is rejected; falls back to primary
  const selectedSuspended = selectCurrentMembership(
    [validPrimary, pending, suspended],
    "church-suspended",
  );
  assert.equal(selectedSuspended.ok, true);
  assert.equal(selectedSuspended.membership.church_id, "church-a");

  // Preference pointing to foreign/unassociated church is rejected; falls back to primary
  const selectedForeign = selectCurrentMembership(
    [validPrimary, pending, suspended],
    "church-foreign-uuid",
  );
  assert.equal(selectedForeign.ok, true);
  assert.equal(selectedForeign.membership.church_id, "church-a");

  // If user has NO eligible memberships, even with preference returns membership_missing
  const missingWithPref = selectCurrentMembership(
    [pending, suspended],
    "church-pending",
  );
  assert.deepEqual(missingWithPref, {
    ok: false,
    reason: "membership_missing",
  });
});

test("invalid cookie falls back to previous rule without arbitrarily resolving ambiguity", () => {
  // Sole primary case: fallback selects primary
  const primaryA = membership({ id: "a", church_id: "church-a", is_primary: true });
  const secondaryB = membership({ id: "b", church_id: "church-b", is_primary: false });

  const fallbackPrimary = selectCurrentMembership(
    [primaryA, secondaryB],
    "invalid-cookie-uuid",
  );
  assert.equal(fallbackPrimary.ok, true);
  assert.equal(fallbackPrimary.membership.id, "a");

  // Ambiguous case (two non-primary active accepted memberships):
  // fallback MUST return membership_ambiguous, not pick arbitrarily
  const nonPrimary1 = membership({ id: "np1", church_id: "church-1", is_primary: false });
  const nonPrimary2 = membership({ id: "np2", church_id: "church-2", is_primary: false });

  const ambiguousFallback = selectCurrentMembership(
    [nonPrimary1, nonPrimary2],
    "invalid-cookie-uuid",
  );
  assert.deepEqual(ambiguousFallback, {
    ok: false,
    reason: "membership_ambiguous",
  });

  // Dual primary case: fallback MUST also return membership_ambiguous
  const primary1 = membership({ id: "p1", church_id: "church-p1", is_primary: true });
  const primary2 = membership({ id: "p2", church_id: "church-p2", is_primary: true });
  const dualPrimaryFallback = selectCurrentMembership(
    [primary1, primary2],
    "invalid-cookie-uuid",
  );
  assert.deepEqual(dualPrimaryFallback, {
    ok: false,
    reason: "membership_ambiguous",
  });
});

test("active church cookie options are strictly HttpOnly, SameSite=Lax, path=/", () => {
  assert.equal(ACTIVE_CHURCH_COOKIE, "_mc_active_church");
  const options = getActiveChurchCookieOptions();
  assert.equal(options.httpOnly, true);
  assert.equal(options.sameSite, "lax");
  assert.equal(options.path, "/");
});

test("proxy and server resolve context using identical rules and cookie name", async () => {
  const proxy = await source("src/proxy.ts");
  const serverHelper = await source("src/lib/auth/require-current-church-context.ts");
  const cookieModule = await source("src/lib/auth/active-church-cookie.ts");

  // Cookie name definition
  assert.match(cookieModule, /export const ACTIVE_CHURCH_COOKIE = "_mc_active_church"/);
  assert.match(cookieModule, /httpOnly:\s*true/);
  assert.match(cookieModule, /sameSite:\s*"lax"/);
  assert.match(cookieModule, /path:\s*"\/"/);

  // Both proxy and server helper import and read the active church cookie
  assert.match(proxy, /ACTIVE_CHURCH_COOKIE/);
  assert.match(proxy, /selectCurrentMembership\([\s\S]*?memberships[\s\S]*?preferredChurchId[\s\S]*?\)/);
  assert.match(proxy, /request\.cookies\.has\(ACTIVE_CHURCH_COOKIE\)/);

  assert.match(serverHelper, /ACTIVE_CHURCH_COOKIE/);
  assert.match(serverHelper, /cookieStore\.get\(ACTIVE_CHURCH_COOKIE\)\?\.value/);
  assert.match(serverHelper, /selectCurrentMembership\([\s\S]*?membershipsResult\.data[\s\S]*?preferredChurchId[\s\S]*?\)/);
  assert.match(serverHelper, /export async function getEligibleChurches/);
});

test("permissions enforce the role of the selected church", () => {
  const memberships = [
    membership({
      id: "membership-a",
      church_id: "church-a",
      role: "owner",
      is_primary: true,
    }),
    membership({
      id: "membership-b",
      church_id: "church-b",
      role: "leader",
      is_primary: false,
    }),
  ];

  const adminRoles = ["owner", "administrator"];

  // Selected church A has owner role -> authorized for admin
  const selectionA = selectCurrentMembership(memberships, "church-a");
  assert.equal(selectionA.ok, true);
  assert.equal(adminRoles.includes(selectionA.membership.role), true);

  // Selected church B has leader role -> NOT authorized for admin
  const selectionB = selectCurrentMembership(memberships, "church-b");
  assert.equal(selectionB.ok, true);
  assert.equal(adminRoles.includes(selectionB.membership.role), false);
});

test("select-church API route validates origin, session, profile, UUID, membership and sets no-store", async () => {
  const route = await source("src/app/api/auth/select-church/route.ts");

  assert.match(route, /function isSameOrigin/);
  assert.match(route, /supabase\.auth\.getUser\(\)/);
  assert.match(route, /\.from\("user_profiles"\)/);
  assert.match(route, /profileResult\.data\.status !== "active"/);
  assert.match(route, /isValidUUID/);
  assert.match(route, /\.eq\("status", "active"\)/);
  assert.match(route, /\.not\("accepted_at", "is", null\)/);
  assert.match(route, /status:\s*403/);
  assert.match(route, /"Cache-Control":\s*"no-store"/);
  assert.match(route, /response\.cookies\.set\(\s*ACTIVE_CHURCH_COOKIE/);
  assert.match(route, /export async function DELETE/);
});
