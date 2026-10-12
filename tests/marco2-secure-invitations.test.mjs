import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function source(relativePath) {
  return readFile(path.join(projectRoot, relativePath), "utf8");
}

test("admin resolves tenant context and creates a membership-bound invitation", async () => {
  const route = await source("src/app/api/admin/team/route.ts");

  assert.match(route, /resolveCurrentChurchContext\(supabase\)/);
  assert.match(route, /prepare_team_invitation/);
  assert.match(route, /input_actor_membership_id: context\.membership\.id/);
  assert.match(route, /input_actor_auth_user_id: context\.user\.id/);
  assert.match(route, /new URL\("\/auth\/invite", request\.nextUrl\.origin\)/);
  assert.doesNotMatch(route, /searchParams\.set\("next"/);
  assert.doesNotMatch(route, /churchId\s*=\s*body\./);
  assert.doesNotMatch(route, /resetPasswordForEmail/);
});

test("person resolution is tenant-scoped, eligibility-aware and fail-closed", async () => {
  const migration = await source(
    "supabase/migrations/202607160003_secure_team_invitations.sql",
  );

  assert.match(migration, /person\.church_id = actor_membership\.church_id/);
  assert.match(migration, /person\.email_normalized = normalized_email/);
  assert.match(migration, /person\.situation in \('active', 'visitor', 'member'\)/);
  assert.match(migration, /eligible_person_count > 1[\s\S]*?message = 'invalid invitation'/);
  assert.doesNotMatch(migration, /order by person\.created_at, person\.id[\s\S]*?limit 1/);
  assert.match(migration, /person_id = target_person_id/);
  assert.match(migration, /'person_resolution'/);
});

test("administrator cannot grant administrator and owner remains explicit", async () => {
  const route = await source("src/app/api/admin/team/route.ts");

  assert.match(route, /context\.membership\.role !== "owner"[\s\S]*?role === "administrator"/);
});

test("team directory reads the current church only after page authorization", async () => {
  const page = await source("src/app/admin/page.tsx");

  assert.match(page, /createAdminSupabaseClient/);
  assert.match(
    page,
    /!contextResult\.ok \|\|\s*!canManageTeam[\s\S]*?const \{ context \} = contextResult;[\s\S]*?const teamAdmin = createAdminSupabaseClient\(\)/,
  );
  assert.match(
    page,
    /teamAdmin[\s\S]*?\.from\("church_memberships"\)[\s\S]*?\.eq\(\s*"church_id",\s*context\.churchId,\s*\)/,
  );
});

test("known accepted memberships receive a scoped conflict before invitation preparation", async () => {
  const route = await source("src/app/api/admin/team/route.ts");

  assert.match(
    route,
    /\.from\("church_memberships"\)[\s\S]*?\.eq\("church_id", context\.membership\.church_id\)[\s\S]*?\.eq\("auth_user_id", authUserId\)[\s\S]*?\.maybeSingle\(\)/,
  );
  assert.match(
    route,
    /existingMembership\?\.accepted_at[\s\S]*?status: 409/,
  );
  assert.match(route, /prepare_team_invitation/);
});

test("accept endpoint delegates exactly one atomic invitation and returns generic failures", async () => {
  const route = await source("src/app/api/auth/accept-invite/route.ts");

  assert.match(route, /accept_team_invitation/);
  assert.match(route, /input_token_digest: tokenDigest/);
  assert.match(route, /input_auth_user_id: user\.id/);
  assert.doesNotMatch(route, /\.from\("church_memberships"\)/);
  assert.doesNotMatch(route, /\.is\("accepted_at", null\)/);
  assert.match(route, /Convite inválido ou indisponível\./);
  assert.match(route, /Cache-Control": "no-store"/);
});

test("definitive invitation failures clear the hardened cookie", async () => {
  const [route, page, callback] = await Promise.all([
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/aceitar-convite/page.tsx"),
    source("src/app/auth/invite/route.ts"),
  ]);

  assert.match(route, /function clearInvitationCookie/);
  assert.match(route, /\.\.\.getTeamInvitationCookieOptions\(\)[\s\S]*?maxAge: 0/);
  assert.match(route, /userError \|\| !user\) return genericFailure\(401, true\)/);
  assert.match(route, /!isValidTeamInvitationToken\(invitationToken\)[\s\S]*?genericFailure\(400, true\)/);
  assert.match(route, /if \(!state\) return genericFailure\(400, true\)/);
  assert.match(route, /error\?\.code === "P0001"/);
  assert.match(route, /!accepted\?\.accepted_membership_id[\s\S]*?genericFailure\(400, true\)/);
  assert.match(route, /return clearInvitationCookie\(response\)/);
  assert.match(page, /redirect\("\/auth\/invite"\)/);
  assert.match(callback, /rejectInvitation[\s\S]*?maxAge: 0/);
});

test("correctable and transient failures preserve the invitation cookie", async () => {
  const [route, page] = await Promise.all([
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/aceitar-convite/page.tsx"),
  ]);

  assert.match(route, /displayName\.length < 3\) return genericFailure\(\)/);
  assert.match(route, /password\.length < 8\) return genericFailure\(\)/);
  assert.match(route, /if \(passwordError\) return genericFailure\(\)/);
  assert.match(route, /if \(stateError\) return genericFailure\(503\)/);
  assert.match(
    route,
    /isDefinitiveInvitationError\(acceptError\) \? 400 : 503[\s\S]*?isDefinitiveInvitationError\(acceptError\)/,
  );
  assert.match(page, /invitationStateUnavailable = true/);
  assert.match(page, /Seu convite foi preservado\./);
});

test("invalid acceptance state clears through one server redirect without a loop", async () => {
  const [page, callback, unavailablePage] = await Promise.all([
    source("src/app/aceitar-convite/page.tsx"),
    source("src/app/auth/invite/route.ts"),
    source("src/app/auth/invite/indisponivel/page.tsx"),
  ]);

  assert.match(page, /redirect\("\/auth\/invite"\)/);
  assert.match(callback, /NextResponse\.redirect\(destination, 303\)/);
  assert.match(callback, /"\/auth\/invite\/indisponivel"/);
  assert.doesNotMatch(callback, /destination\.searchParams/);
  assert.doesNotMatch(unavailablePage, /redirect\(/);
  assert.doesNotMatch(unavailablePage, /invitation_token|TEAM_INVITATION_COOKIE/);
});

test("existing users keep their password while new users may define one", async () => {
  const [adminRoute, acceptRoute, form] = await Promise.all([
    source("src/app/api/admin/team/route.ts"),
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/aceitar-convite/AcceptInviteForm.tsx"),
  ]);

  assert.match(adminRoute, /requiresPassword = false/);
  assert.match(acceptRoute, /if \(state\.requires_password\)/);
  assert.match(acceptRoute, /supabase\.auth\.updateUser/);
  assert.match(form, /\{requiresPassword && \(/);
  assert.doesNotMatch(adminRoute, /resetPasswordForEmail/);
});

test("existing-user email failures preserve the invitation and report it accurately", async () => {
  const route = await source("src/app/api/admin/team/route.ts");

  assert.match(route, /invitationCreated: true/);
  assert.match(route, /emailSent: false/);
  assert.match(route, /status: 503/);
  assert.match(route, /Cache-Control": "no-store"/);
  assert.doesNotMatch(route, /revoke_team_invitation/);
});

test("retries retain only one open invitation per pending membership", async () => {
  const migration = await source(
    "supabase/migrations/202607160003_secure_team_invitations.sql",
  );

  assert.match(
    migration,
    /create unique index church_team_invitations_one_open_per_membership_idx[\s\S]*?where consumed_at is null and revoked_at is null/,
  );
  assert.match(
    migration,
    /update public\.church_team_invitations invitation[\s\S]*?set revoked_at = now\(\)[\s\S]*?insert into public\.church_team_invitations/,
  );
});

test("invite callback consumes the raw invitation token only on the server", async () => {
  const callback = await source("src/app/auth/invite/route.ts");

  assert.doesNotMatch(callback, /"use client"/);
  assert.match(callback, /request\.nextUrl\.searchParams\.get\("invitation_token"\)/);
  assert.match(callback, /NextResponse\.redirect\(destination, 303\)/);
  assert.match(callback, /"\/aceitar-convite"/);
  assert.match(callback, /"\/auth\/invite\/indisponivel"/);
  assert.doesNotMatch(callback, /searchParams\.get\("next"\)/);
  assert.doesNotMatch(callback, /NextResponse\.json/);
  assert.doesNotMatch(callback, /console\.(?:log|error|warn)/);
});

test("opaque invitation cookie is server-only and hardened", async () => {
  const [helper, callback] = await Promise.all([
    source("src/lib/auth/team-invitation-token.ts"),
    source("src/app/auth/invite/route.ts"),
  ]);

  assert.match(helper, /import "server-only"/);
  assert.match(helper, /randomBytes\(32\)/);
  assert.match(helper, /createHash\("sha256"\)/);
  assert.match(helper, /httpOnly: true/);
  assert.match(helper, /sameSite: "lax"/);
  assert.match(helper, /secure: process\.env\.NODE_ENV === "production"/);
  assert.match(callback, /response\.cookies\.set\(/);
  assert.match(callback, /TEAM_INVITATION_COOKIE/);
  assert.match(callback, /getTeamInvitationCookieOptions\(\)/);
  assert.match(callback, /Referrer-Policy", "no-referrer"/);
  assert.match(callback, /Cache-Control", "no-store, max-age=0"/);
  assert.doesNotMatch(callback, /body:\s*JSON\.stringify/);
});

test("team invitations use the documented 72-hour lifetime", async () => {
  const [helper, adminRoute] = await Promise.all([
    source("src/lib/auth/team-invitation-token.ts"),
    source("src/app/api/admin/team/route.ts"),
  ]);

  assert.match(helper, /TEAM_INVITATION_EXPIRES_HOURS = 72/);
  assert.match(
    adminRoute,
    /TEAM_INVITATION_EXPIRES_HOURS \* 60 \* 60 \* 1000/,
  );
});

test("raw invitation token never reaches a Client Component or a JSON response", async () => {
  const clientFiles = [
    "src/app/aceitar-convite/AcceptInviteForm.tsx",
    "src/app/recuperar-senha/page.tsx",
    "src/app/redefinir-senha/ResetPasswordForm.tsx",
  ];

  for (const clientFile of clientFiles) {
    const contents = await source(clientFile);
    assert.doesNotMatch(contents, /invitation_token/);
    assert.doesNotMatch(contents, /TEAM_INVITATION_COOKIE/);
  }

  const callback = await source("src/app/auth/invite/route.ts");
  assert.match(callback, /redirectToCleanPath\(request, "\/aceitar-convite"\)/);
  assert.doesNotMatch(callback, /NextResponse\.json/);
});

test("server-rendered acceptance exposes only sanitized invitation state", async () => {
  const page = await source("src/app/aceitar-convite/page.tsx");

  assert.match(page, /get_team_invitation_state/);
  assert.match(page, /church_name/);
  assert.match(page, /invited_role/);
  assert.doesNotMatch(page, /user\.email/);
  assert.match(
    page,
    /<AcceptInviteForm[\s\S]*?defaultDisplayName=[\s\S]*?requiresPassword=[\s\S]*?\/>/,
  );
  assert.doesNotMatch(page, /<AcceptInviteForm[\s\S]*?(?:membershipId|churchId|authUserId|email)=/);
});

test("password recovery is separate and never mutates invitations or memberships", async () => {
  const [requestRoute, updateRoute, recoveryCallback] = await Promise.all([
    source("src/app/api/auth/recover-password/route.ts"),
    source("src/app/api/auth/update-password/route.ts"),
    source("src/app/auth/recovery/route.ts"),
  ]);
  const combined = `${requestRoute}\n${updateRoute}\n${recoveryCallback}`;

  assert.match(requestRoute, /resetPasswordForEmail/);
  assert.match(requestRoute, /Se existir uma conta/);
  assert.match(recoveryCallback, /!== "recovery"/);
  assert.match(
    updateRoute,
    /supabase\.auth\.updateUser\(\{\s*password,\s*\}\)/,
  );
  assert.doesNotMatch(combined, /church_memberships/);
  assert.doesNotMatch(combined, /accepted_at/);
  assert.doesNotMatch(combined, /team_invitation_accepted/);
  assert.doesNotMatch(combined, /accept_team_invitation/);
});

test("pending membership remains blocked by the shared server and proxy gates", async () => {
  const [proxy, context] = await Promise.all([
    source("src/proxy.ts"),
    source("src/lib/auth/require-current-church-context.ts"),
  ]);

  assert.match(proxy, /\.not\("accepted_at", "is", null\)/);
  assert.match(context, /\.not\("accepted_at", "is", null\)/);
});

test("service role secret and raw tokens cannot enter client components", async () => {
  const clientFiles = [
    "src/app/aceitar-convite/AcceptInviteForm.tsx",
    "src/app/recuperar-senha/page.tsx",
    "src/app/redefinir-senha/ResetPasswordForm.tsx",
  ];

  for (const clientFile of clientFiles) {
    const contents = await source(clientFile);
    assert.doesNotMatch(contents, /SUPABASE_(?:SECRET_KEY|SERVICE_ROLE_KEY)/);
    assert.doesNotMatch(contents, /createAdminSupabaseClient/);
    assert.doesNotMatch(contents, /console\.(?:log|error|warn)/);
  }
});
