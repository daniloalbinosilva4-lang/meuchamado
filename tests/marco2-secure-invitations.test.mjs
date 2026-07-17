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
  assert.doesNotMatch(route, /churchId\s*=\s*body\./);
  assert.doesNotMatch(route, /resetPasswordForEmail/);
});

test("administrator cannot grant administrator and owner remains explicit", async () => {
  const route = await source("src/app/api/admin/team/route.ts");

  assert.match(route, /context\.membership\.role !== "owner"[\s\S]*?role === "administrator"/);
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

test("invite callback removes credentials from the address before continuing", async () => {
  const callback = await source("src/app/auth/invite/page.tsx");

  assert.match(callback, /window\.history\.replaceState/);
  assert.match(callback, /\/api\/auth\/invitation-session/);
  assert.doesNotMatch(callback, /"recovery"/);
  assert.doesNotMatch(callback, /console\.(?:log|error|warn)/);
});

test("opaque invitation cookie is server-only and hardened", async () => {
  const [helper, sessionRoute] = await Promise.all([
    source("src/lib/auth/team-invitation-token.ts"),
    source("src/app/api/auth/invitation-session/route.ts"),
  ]);

  assert.match(helper, /import "server-only"/);
  assert.match(helper, /randomBytes\(32\)/);
  assert.match(helper, /createHash\("sha256"\)/);
  assert.match(helper, /httpOnly: true/);
  assert.match(helper, /sameSite: "lax"/);
  assert.match(helper, /secure: process\.env\.NODE_ENV === "production"/);
  assert.match(sessionRoute, /validate_team_invitation/);
  assert.match(sessionRoute, /\{ success: true \}/);
  assert.doesNotMatch(sessionRoute, /token:\s*token/);
  assert.doesNotMatch(sessionRoute, /console\.(?:log|error|warn)/);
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
    source("src/app/auth/recovery/page.tsx"),
  ]);
  const combined = `${requestRoute}\n${updateRoute}\n${recoveryCallback}`;

  assert.match(requestRoute, /resetPasswordForEmail/);
  assert.match(requestRoute, /Se existir uma conta/);
  assert.match(recoveryCallback, /!== "recovery"/);
  assert.match(updateRoute, /supabase\.auth\.updateUser\(\{ password \}\)/);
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
    "src/app/auth/invite/page.tsx",
    "src/app/auth/recovery/page.tsx",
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
