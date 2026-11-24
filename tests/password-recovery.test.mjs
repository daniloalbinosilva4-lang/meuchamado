import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

async function source(relativePath) {
  return readFile(
    path.join(projectRoot, relativePath),
    "utf8",
  );
}

test("login exposes the dedicated recovery entry point", async () => {
  const login = await source(
    "src/app/entrar/LoginForm.tsx",
  );

  assert.match(
    login,
    /href="\/recuperar-senha"/,
  );
  assert.match(login, /Esqueci minha senha/);
});

test("recovery request stays generic for every account state", async () => {
  const route = await source(
    "src/app/api/auth/recover-password/route.ts",
  );

  assert.match(route, /function genericResponse/);
  assert.match(route, /Se existir uma conta/);
  assert.match(route, /resetPasswordForEmail/);
  assert.doesNotMatch(
    route,
    /user not found|email not found|does not exist/i,
  );
});

test("recovery credentials are consumed only by a server route", async () => {
  const route = await source(
    "src/app/auth/recovery/route.ts",
  );
  const removedClientPage = await readFile(
    path.join(
      projectRoot,
      "src/app/auth/recovery/page.tsx",
    ),
    "utf8",
  ).catch(() => null);

  assert.equal(removedClientPage, null);
  assert.doesNotMatch(route, /"use client"/);
  assert.doesNotMatch(
    route,
    /window\.|location\.|localStorage|sessionStorage/,
  );
  assert.match(route, /exchangeCodeForSession/);
  assert.match(route, /type: "recovery"/);
  assert.match(
    route,
    /NextResponse\.redirect\([\s\S]*?303/,
  );
  assert.doesNotMatch(
    route,
    /NextResponse\.json|console\.(?:log|error|warn)/,
  );
});

test("invalid, expired or non-recovery credentials fail cleanly", async () => {
  const [route, requestPage, helper] = await Promise.all([
    source("src/app/auth/recovery/route.ts"),
    source("src/app/recuperar-senha/page.tsx"),
    source(
      "src/lib/auth/password-recovery.ts",
    ),
  ]);

  assert.match(
    route,
    /verificationType !== "recovery"/,
  );
  assert.match(route, /return rejectRecovery\(\)/);
  assert.match(route, /"\/recuperar-senha"/);
  assert.match(
    route,
    /destination\.searchParams\.set\([\s\S]*?"erro"[\s\S]*?"link-invalido"/,
  );
  assert.match(requestPage, /window\.location\.hash/);
  assert.match(requestPage, /Solicite um novo link abaixo/);
  assert.match(requestPage, /window\.history\.replaceState/);
  assert.match(
    helper,
    /RECOVERY_REQUEST_MAX_AGE_MS/,
  );
  assert.match(
    helper,
    /age <= RECOVERY_REQUEST_MAX_AGE_MS/,
  );
  assert.match(helper, /timingSafeEqual/);
});

test("password recovery uses the canonical public host before PKCE starts", async () => {
  const [requestRoute, requestPage, proxy] = await Promise.all([
    source("src/app/api/auth/recover-password/route.ts"),
    source("src/app/recuperar-senha/page.tsx"),
    source("src/proxy.ts"),
  ]);

  assert.match(
    requestRoute,
    /CANONICAL_PRODUCTION_ORIGIN[\s\S]*?https:\/\/www\.meuchamado\.org/,
  );
  assert.match(requestRoute, /getRecoveryRedirectUrl/);
  assert.match(requestRoute, /x-forwarded-host/);
  assert.match(requestRoute, /: request\.nextUrl\.origin/);
  assert.match(requestPage, /LEGACY_PRODUCTION_HOST = "meuchamado\.org"/);
  assert.match(requestPage, /window\.location\.replace/);
  assert.match(
    requestPage,
    /async function handleSubmit[\s\S]*?if \(redirectLegacyProductionOrigin\(\)\)[\s\S]*?return;[\s\S]*?await fetch/,
  );
  assert.match(proxy, /LEGACY_PRODUCTION_HOST = "meuchamado\.org"/);
  assert.match(proxy, /CANONICAL_PRODUCTION_HOST[\s\S]*?www\.meuchamado\.org/);
  assert.match(proxy, /passwordRecoveryRoutes\.has\(pathname\)/);
  assert.match(proxy, /NextResponse\.redirect\(canonicalUrl, 308\)/);
});

test("password update requires a short server-only recovery marker", async () => {
  const [route, page, helper] =
    await Promise.all([
      source(
        "src/app/api/auth/update-password/route.ts",
      ),
      source(
        "src/app/redefinir-senha/page.tsx",
      ),
      source(
        "src/lib/auth/password-recovery.ts",
      ),
    ]);

  assert.match(
    route,
    /isPasswordRecoveryAuthorized/,
  );
  assert.match(
    page,
    /isPasswordRecoveryAuthorized/,
  );
  assert.match(
    route,
    /supabase\.auth\.updateUser/,
  );
  assert.match(
    route,
    /supabase\.auth\.signOut/,
  );
  assert.match(helper, /httpOnly: true/);
  assert.match(helper, /sameSite: "lax"/);
  assert.match(
    helper,
    /secure: process\.env\.NODE_ENV === "production"/,
  );
  assert.match(helper, /15 \* 60/);
});

test("password validation remains aligned at eight characters", async () => {
  const [route, form] = await Promise.all([
    source(
      "src/app/api/auth/update-password/route.ts",
    ),
    source(
      "src/app/redefinir-senha/ResetPasswordForm.tsx",
    ),
  ]);

  assert.match(route, /password\.length < 8/);
  assert.match(form, /password\.length < 8/);
  assert.match(form, /minLength=\{8\}/);
});

test("recovery never mutates memberships or invitations", async () => {
  const files = await Promise.all([
    source(
      "src/app/api/auth/recover-password/route.ts",
    ),
    source(
      "src/app/api/auth/update-password/route.ts",
    ),
    source("src/app/auth/recovery/route.ts"),
    source("src/app/redefinir-senha/page.tsx"),
    source(
      "src/lib/auth/password-recovery.ts",
    ),
  ]);
  const combined = files.join("\n");

  assert.doesNotMatch(
    combined,
    /church_memberships|accepted_at/,
  );
  assert.doesNotMatch(
    combined,
    /church_team_invitations|accept_team_invitation/,
  );
  assert.doesNotMatch(
    combined,
    /team_invitation_accepted|church_id/,
  );
});

test("external redirects are blocked and callback parameters are stripped", async () => {
  const [requestRoute, callback] =
    await Promise.all([
      source(
        "src/app/api/auth/recover-password/route.ts",
      ),
      source("src/app/auth/recovery/route.ts"),
    ]);

  assert.match(requestRoute, /isSameOrigin/);
  assert.match(
    requestRoute,
    /if \(!origin\) return false/,
  );
  assert.match(requestRoute, /getRecoveryRedirectUrl\(request\)/);
  assert.doesNotMatch(
    requestRoute,
    /body\.(?:redirect|next|return)/,
  );
  assert.match(
    callback,
    /const destination = new URL\([\s\S]*?pathname,[\s\S]*?request\.nextUrl\.origin/,
  );
  assert.match(
    callback,
    /destination\.searchParams\.set\([\s\S]*?"erro"[\s\S]*?"link-invalido"/,
  );
  assert.doesNotMatch(callback, /query\.get\("error/);
});

test("sensitive responses are no-store and no-referrer", async () => {
  const files = await Promise.all([
    source(
      "src/app/api/auth/recover-password/route.ts",
    ),
    source(
      "src/app/api/auth/update-password/route.ts",
    ),
    source("src/app/auth/recovery/route.ts"),
    source("src/proxy.ts"),
  ]);
  const combined = files.join("\n");

  assert.match(combined, /Cache-Control/);
  assert.match(
    combined,
    /no-store, max-age=0/,
  );
  assert.match(combined, /Referrer-Policy/);
  assert.match(combined, /no-referrer/);
});

test("tokens stay out of clients, JSON and logs", async () => {
  const [callback, requestPage, resetForm] =
    await Promise.all([
      source("src/app/auth/recovery/route.ts"),
      source(
        "src/app/recuperar-senha/page.tsx",
      ),
      source(
        "src/app/redefinir-senha/ResetPasswordForm.tsx",
      ),
    ]);

  assert.doesNotMatch(
    requestPage,
    /token_hash|access_token|refresh_token/,
  );
  assert.doesNotMatch(
    resetForm,
    /token_hash|access_token|refresh_token/,
  );
  assert.doesNotMatch(
    callback,
    /NextResponse\.json|console\.(?:log|error|warn)/,
  );
});

test("the invitation flow remains distinct and operational", async () => {
  const [inviteRoute, acceptRoute, acceptLogic] =
    await Promise.all([
      source("src/app/auth/invite/route.ts"),
      source(
        "src/app/api/auth/accept-invite/route.ts",
      ),
      source(
        "src/app/api/auth/accept-invite/logic.ts",
      ),
    ]);

  assert.match(inviteRoute, /TEAM_INVITATION_COOKIE/);
  assert.match(inviteRoute, /isValidTeamInvitationToken/);
  assert.match(acceptLogic, /get_team_invitation_state/);
  assert.match(
    acceptLogic,
    /accept_team_invitation/,
  );
  assert.doesNotMatch(
    inviteRoute,
    /PASSWORD_RECOVERY_COOKIE/,
  );
  assert.doesNotMatch(
    acceptRoute + acceptLogic,
    /PASSWORD_RECOVERY_COOKIE/,
  );
});
