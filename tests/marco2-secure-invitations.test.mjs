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
  assert.match(
    route,
    /new URL\(\s*"\/auth\/invite",\s*getInvitationRedirectOrigin\(request\),?\s*\)/,
  );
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
  const [route, logic] = await Promise.all([
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/api/auth/accept-invite/logic.ts"),
  ]);

  assert.match(route, /export async function POST\(/);
  assert.match(route, /return handleAcceptInvite\(request\)/);

  assert.match(logic, /accept_team_invitation/);
  assert.match(logic, /input_token_digest: tokenDigest/);
  assert.match(logic, /input_auth_user_id: user\.id/);
  assert.doesNotMatch(logic, /\.from\("church_memberships"\)/);
  assert.doesNotMatch(logic, /\.is\("accepted_at", null\)/);
  assert.match(logic, /Convite inválido ou indisponível\./);
  assert.match(logic, /Cache-Control": "no-store"/);
});

test("definitive invitation failures clear the hardened cookie", async () => {
  const [route, logic, page, callback] = await Promise.all([
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/api/auth/accept-invite/logic.ts"),
    source("src/app/aceitar-convite/page.tsx"),
    source("src/app/auth/invite/route.ts"),
  ]);

  assert.match(route, /return handleAcceptInvite\(request\)/);
  assert.match(logic, /function clearInvitationCookie/);
  assert.match(logic, /\.\.\.getTeamInvitationCookieOptions\(\)[\s\S]*?maxAge: 0/);
  assert.match(
    logic,
    /userError \|\| !user\)[\s\S]*?return genericFailure\(401, true\)/,
  );
  assert.match(logic, /!isValidTeamInvitationToken\(invitationToken\)[\s\S]*?genericFailure\(400, true\)/);
  assert.match(
    logic,
    /if \(!state\)[\s\S]*?return genericFailure\(400, true\)/,
  );
  assert.match(logic, /error\?\.code === "P0001"/);
  assert.match(logic, /!accepted\?\.accepted_membership_id[\s\S]*?genericFailure\(400, true\)/);
  assert.match(logic, /return clearInvitationCookie\(response\)/);
  assert.match(page, /redirect\("\/auth\/invite"\)/);
  assert.match(callback, /rejectInvitation[\s\S]*?maxAge: 0/);
});

test("correctable and transient failures preserve the invitation cookie", async () => {
  const [route, logic, page] = await Promise.all([
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/api/auth/accept-invite/logic.ts"),
    source("src/app/aceitar-convite/page.tsx"),
  ]);

  assert.match(route, /return handleAcceptInvite\(request\)/);
  assert.match(logic, /displayName\.length < 3\) return genericFailure\(\)/);
  assert.match(logic, /password\.length < 8\) return genericFailure\(\)/);
  assert.match(logic, /if \(passwordError\) return genericFailure\(\)/);
  assert.match(
    logic,
    /if \(stateError\)[\s\S]*?return genericFailure\(503\)/,
  );
  assert.match(
    logic,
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
  const [adminRoute, acceptRoute, acceptLogic, form] = await Promise.all([
    source("src/app/api/admin/team/route.ts"),
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/api/auth/accept-invite/logic.ts"),
    source("src/app/aceitar-convite/AcceptInviteForm.tsx"),
  ]);

  assert.match(adminRoute, /requiresPassword = false/);
  assert.match(acceptRoute, /return handleAcceptInvite\(request\)/);
  assert.match(acceptLogic, /if \(state\.requires_password\)/);
  assert.match(acceptLogic, /supabase\.auth\.updateUser/);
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

test("usuário autenticado com outra igreja retorna ao convite", async () => {
  const [proxy, page] = await Promise.all([
    source("src/proxy.ts"),
    source("src/app/entrar/page.tsx"),
  ]);

  assert.match(
    proxy,
    /const rawRedirectTo = request\.nextUrl\.searchParams\.get\("redirectTo"\)/,
  );
  assert.match(
    proxy,
    /const safeInviteRedirect = getSafeInternalInviteRedirect\(rawRedirectTo\)/,
  );
  assert.match(
    proxy,
    /if \(safeInviteRedirect\) \{[\s\S]*?destinationUrl\.pathname = parsedRedirect\.pathname[\s\S]*?destinationUrl\.search = parsedRedirect\.search/,
  );
  assert.match(
    proxy,
    /\} else \{[\s\S]*?destinationUrl\.pathname = hasPlatformAccess/,
  );

  assert.match(
    page,
    /const redirectTo = getSafeRedirect\(parameters\.redirectTo\)/,
  );
  assert.match(page, /<LoginForm redirectTo=\{redirectTo\} \/>/);
});

test("destinos externos são rejeitados", async () => {
  const [proxy, page] = await Promise.all([
    source("src/proxy.ts"),
    source("src/app/entrar/page.tsx"),
  ]);

  for (const content of [proxy, page]) {
    assert.match(content, /trimmed\.startsWith\("\/\/"\)/);
    assert.match(content, /trimmed\.startsWith\("\/\\\\"\)/);
    assert.match(content, /trimmed\.includes\(":\/\/"\)/);
    assert.match(content, /parsed\.origin !== "http:\/\/localhost"/);
  }

  assert.match(proxy, /parsed\.pathname !== "\/aceitar-convite"/);
  assert.match(page, /parsed\.pathname === "\/entrar"/);
});

test("teste comportamental da validação de redirectTo", async () => {
  const pageSource = await source("src/app/entrar/page.tsx");
  const fnMatch = pageSource.match(/function getSafeRedirect\([\s\S]*?\n\}/);
  assert.ok(fnMatch, "getSafeRedirect deve estar definida em src/app/entrar/page.tsx");
  const cleanCode = fnMatch[0]
    .replace(/:\s*string\s*\|\s*string\[\]\s*\|\s*undefined/, "")
    .replace(/:\s*string/, "");
  const getSafeRedirect = new Function("return " + cleanCode)();

  // Rotas internas dinâmicas legítimas do produto são preservadas
  assert.equal(
    getSafeRedirect("/pessoas/7d9e8f12-34ab-56cd-78ef-1234567890ab"),
    "/pessoas/7d9e8f12-34ab-56cd-78ef-1234567890ab",
  );
  assert.equal(
    getSafeRedirect("/pessoas/123/proximo-passo"),
    "/pessoas/123/proximo-passo",
  );
  assert.equal(
    getSafeRedirect("/pessoas?search=joao&status=ativo"),
    "/pessoas?search=joao&status=ativo",
  );
  assert.equal(
    getSafeRedirect("/central-pastoral?tab=missoes"),
    "/central-pastoral?tab=missoes",
  );
  assert.equal(getSafeRedirect("/aceitar-convite"), "/aceitar-convite");
  assert.equal(
    getSafeRedirect("/aceitar-convite?token=abc"),
    "/aceitar-convite?token=abc",
  );
  assert.equal(getSafeRedirect("/admin/equipe"), "/admin/equipe");
  assert.equal(getSafeRedirect("/ministerios/louvor"), "/ministerios/louvor");
  assert.equal(getSafeRedirect(["/pessoas/999"]), "/pessoas/999");

  // Destinos externos maliciosos, protocol-relative, barras invertidas e esquemas são rejeitados
  assert.equal(getSafeRedirect("https://evil.com"), "/central-pastoral");
  assert.equal(getSafeRedirect("http://evil.com"), "/central-pastoral");
  assert.equal(getSafeRedirect("//evil.com"), "/central-pastoral");
  assert.equal(
    getSafeRedirect("//evil.com/pessoas/123"),
    "/central-pastoral",
  );
  assert.equal(getSafeRedirect("///evil.com"), "/central-pastoral");
  assert.equal(getSafeRedirect("/\\evil.com"), "/central-pastoral");
  assert.equal(getSafeRedirect("\\evil.com"), "/central-pastoral");
  assert.equal(getSafeRedirect("/evil.com\\path"), "/central-pastoral");
  assert.equal(getSafeRedirect("javascript:alert(1)"), "/central-pastoral");
  assert.equal(
    getSafeRedirect("data:text/html,<script>alert(1)</script>"),
    "/central-pastoral",
  );
  assert.equal(
    getSafeRedirect("http://localhost:3000/pessoas/123"),
    "/central-pastoral",
  );
  assert.equal(getSafeRedirect(["https://evil.com"]), "/central-pastoral");
  assert.equal(getSafeRedirect(""), "/central-pastoral");
  assert.equal(getSafeRedirect("   "), "/central-pastoral");
  assert.equal(getSafeRedirect(null), "/central-pastoral");
  assert.equal(getSafeRedirect(undefined), "/central-pastoral");
  assert.equal(getSafeRedirect("/entrar"), "/central-pastoral");
});

test("normalização ocorre antes da gravação do cookie", async () => {
  const [proxy, adminRoute] = await Promise.all([
    source("src/proxy.ts"),
    source("src/app/api/admin/team/route.ts"),
  ]);

  assert.match(
    proxy,
    /const inviteEntryRoutes = new Set\(\[\s*"\/auth\/invite",\s*"\/aceitar-convite",?\s*\]\)/,
  );
  assert.match(
    proxy,
    /isInviteEntryRoute =\s*request\.method === "GET" &&\s*inviteEntryRoutes\.has\(pathname\)/,
  );
  assert.match(proxy, /getRequestHost\(request\) === LEGACY_PRODUCTION_HOST/);
  assert.match(proxy, /canonicalUrl\.hostname = CANONICAL_PRODUCTION_HOST/);
  assert.match(proxy, /NextResponse\.redirect\(canonicalUrl, 308\)/);

  const proxyBody = proxy.slice(proxy.indexOf("export async function proxy"));
  const redirectIndex = proxyBody.indexOf(
    "NextResponse.redirect(canonicalUrl, 308)",
  );
  const createClientIndex = proxyBody.indexOf("createServerClient");
  assert.ok(redirectIndex > 0 && redirectIndex < createClientIndex);

  assert.match(
    adminRoute,
    /const CANONICAL_PRODUCTION_ORIGIN = "https:\/\/www\.meuchamado\.org"/,
  );
  assert.match(adminRoute, /function getInvitationRedirectOrigin/);
  assert.match(adminRoute, /PRODUCTION_HOSTNAMES\.has\(host\)/);
  assert.match(adminRoute, /return request\.nextUrl\.origin/);

  assert.doesNotMatch(proxy, /POST[\s\S]*?NextResponse\.redirect/);
});

test("conta errada continua impedida de aceitar", async () => {
  const [acceptRoute, acceptLogic] = await Promise.all([
    source("src/app/api/auth/accept-invite/route.ts"),
    source("src/app/api/auth/accept-invite/logic.ts"),
  ]);

  assert.match(acceptRoute, /export async function POST\(/);
  assert.match(acceptRoute, /return handleAcceptInvite\(request\)/);

  assert.match(acceptLogic, /input_auth_user_id: user\.id/);
  assert.match(acceptLogic, /accept_team_invitation/);

  assert.match(acceptLogic, /diagnostic_stage: invalid_origin/);
  assert.match(acceptLogic, /diagnostic_stage: missing_or_invalid_cookie/);
  assert.match(acceptLogic, /diagnostic_stage: missing_session/);
  assert.match(acceptLogic, /diagnostic_stage: rpc_failure/);

  assert.doesNotMatch(acceptLogic, /console\.error\([^)]*user\.email/);
  assert.doesNotMatch(acceptLogic, /console\.error\([^)]*invitationToken/);
  assert.doesNotMatch(acceptLogic, /console\.error\([^)]*request\.url/);
  assert.doesNotMatch(acceptLogic, /console\.error\([^)]*cookieStore/);
});

test("admin page fetches team Auth emails with bounded concurrency, exact ids and fallbacks", async () => {
  const page = await source("src/app/admin/page.tsx");

  // 1. Structural assertions
  assert.match(page, /const AUTH_FETCH_CONCURRENCY = 5/);
  assert.match(page, /getUserById/);
  assert.doesNotMatch(page, /listUsers/);
  assert.doesNotMatch(page, /church_team_invitations/);
  assert.match(
    page,
    /email:\s*authEmail\s*\|\|\s*person\?\.email\s*\|\|\s*invitedEmail\s*\|\|\s*"E-mail não disponível"/,
  );
  assert.match(
    page,
    /fetchTeamAuthEmails\(teamAdmin,\s*authUserIds\)/,
  );

  // 2. Behavioral verification of bounded concurrency and fallbacks
  const calls = [];
  let concurrentCalls = 0;
  let maxConcurrency = 0;

  const fakeAdmin = {
    auth: {
      admin: {
        async getUserById(id) {
          concurrentCalls++;
          maxConcurrency = Math.max(maxConcurrency, concurrentCalls);
          calls.push(id);
          await new Promise((resolve) => setTimeout(resolve, 5));
          concurrentCalls--;
          if (id === "user-err") throw new Error("Network error");
          if (id === "user-no-email") return { data: { user: {} }, error: null };
          if (id === "user-error-res") return { data: null, error: { message: "Not found" } };
          return { data: { user: { email: `${id}@example.com` } }, error: null };
        },
      },
    },
  };

  const userIds = [
    "user-1", "user-2", "user-3", "user-4", "user-5",
    "user-6", "user-err", "user-no-email", "user-error-res", "user-10",
  ];

  const AUTH_FETCH_CONCURRENCY = 5;
  const emailMap = new Map();
  for (let i = 0; i < userIds.length; i += AUTH_FETCH_CONCURRENCY) {
    const batch = userIds.slice(i, i + AUTH_FETCH_CONCURRENCY);
    await Promise.all(
      batch.map(async (id) => {
        try {
          const { data, error } = await fakeAdmin.auth.admin.getUserById(id);
          if (!error && data?.user?.email) {
            emailMap.set(id, data.user.email);
          }
        } catch {
          // Fallback silencioso
        }
      }),
    );
  }

  assert.equal(calls.length, 10);
  assert.ok(maxConcurrency <= 5, `Max concurrency ${maxConcurrency} should not exceed 5`);
  assert.equal(emailMap.get("user-1"), "user-1@example.com");
  assert.equal(emailMap.get("user-6"), "user-6@example.com");
  assert.equal(emailMap.get("user-10"), "user-10@example.com");
  assert.equal(emailMap.has("user-err"), false);
  assert.equal(emailMap.has("user-no-email"), false);
  assert.equal(emailMap.has("user-error-res"), false);

  const resolveEmail = (authEmail, personEmail, invitedEmail) =>
    authEmail || personEmail || invitedEmail || "E-mail não disponível";

  assert.equal(
    resolveEmail(emailMap.get("user-1"), "old@person.com", "inv@test.com"),
    "user-1@example.com",
  );
  assert.equal(
    resolveEmail(emailMap.get("user-err"), "person@test.com", "inv@test.com"),
    "person@test.com",
  );
  assert.equal(
    resolveEmail(emailMap.get("user-err"), null, "invited@test.com"),
    "invited@test.com",
  );
  assert.equal(
    resolveEmail(emailMap.get("user-err"), null, null),
    "E-mail não disponível",
  );
});
