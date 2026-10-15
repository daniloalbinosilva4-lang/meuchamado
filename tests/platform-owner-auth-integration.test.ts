import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";

import { createOwnerAuthLinkGenerator } from "../src/lib/platform/owner-auth-adapter";
import { createTeamInvitationToken, digestTeamInvitationToken } from "../src/lib/auth/team-invitation-token";

const JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const GOTRUE_URL = "http://localhost:9999";
const PG_CONN_STRING = "postgres://postgres:postgres@localhost:54399/postgres";

function createServiceRoleJwt(secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      role: "service_role",
      iss: "supabase",
      iat: now,
      exp: now + 3600 * 24 * 365,
    })
  ).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

function getAdminClient() {
  const serviceKey = createServiceRoleJwt(JWT_SECRET);
  const adminClient = createClient(GOTRUE_URL, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  adminClient.auth.url = GOTRUE_URL;
  adminClient.auth.admin.url = GOTRUE_URL;
  return adminClient;
}

function createCleanClient() {
  const c = createClient(GOTRUE_URL, "anon-dummy-key", {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  c.auth.url = GOTRUE_URL;
  return c;
}

const pool = new Pool({ connectionString: PG_CONN_STRING });

test.after(async () => {
  await pool.end();
});

test("1. GoTrue real: createUser sem senha e com email_confirm: false cria usuario pendente", async () => {
  const admin = getAdminClient();
  const email = `test.create.${Date.now()}@igreja.local`;

  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
  });

  assert.equal(error, null);
  assert.ok(data?.user);
  assert.equal(typeof data.user.id, "string");
  assert.equal(data.user.email, email);

  // Consulta direta ao PostgreSQL local
  const pgRes = await pool.query(
    "SELECT id, email, encrypted_password, confirmed_at FROM auth.users WHERE id = $1",
    [data.user.id]
  );
  assert.equal(pgRes.rows.length, 1);
  assert.equal(pgRes.rows[0].email, email);
  assert.equal(pgRes.rows[0].confirmed_at, null);
  assert.equal(typeof pgRes.rows[0].encrypted_password, "string");
});

test("2. GoTrue real: generateLink(type: 'invite') para conta ja criada funciona sem duplicacao", async () => {
  const admin = getAdminClient();
  const email = `test.invite.${Date.now()}@igreja.local`;

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
  });
  assert.equal(createErr, null);
  const expectedUserId = created.user.id;

  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
  });

  assert.equal(linkErr, null);
  assert.ok(linkData?.properties);
  assert.equal(linkData.properties.verification_type, "invite");
  assert.equal(typeof linkData.properties.hashed_token, "string");
  assert.ok(linkData.properties.hashed_token.length > 0);
  assert.equal(linkData.user?.id, expectedUserId);

  // Comprovar ausencia de duplicacao de usuario no banco
  const countRes = await pool.query(
    "SELECT count(*) as total FROM auth.users WHERE lower(email) = lower($1)",
    [email]
  );
  assert.equal(parseInt(countRes.rows[0].total, 10), 1);
});

test("3. GoTrue real: verifyOtp em cliente limpo autentica o usuario esperado", async () => {
  const admin = getAdminClient();
  const email = `test.verify.${Date.now()}@igreja.local`;

  const { data: created } = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
  });
  const expectedUserId = created.user.id;

  const { data: linkData } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
  });
  const tokenHash = linkData.properties!.hashed_token!;

  // Cliente limpo sem sessao ou verifier preexistente
  const cleanClient = createCleanClient();
  const { data: otpData, error: otpErr } = await cleanClient.auth.verifyOtp({
    token_hash: tokenHash,
    type: "invite",
  });

  assert.equal(otpErr, null);
  assert.ok(otpData?.session);
  assert.equal(otpData.session.user.id, expectedUserId);
  assert.equal(otpData.session.user.email, email);
});

test("4. GoTrue real: definicao de senha via updateUser na sessao autenticada e login posterior", async () => {
  const admin = getAdminClient();
  const email = `test.pwd.${Date.now()}@igreja.local`;
  const chosenPassword = "SenhaForteSegura_1234!";

  const { data: created } = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
  });
  const userId = created.user.id;

  const { data: linkData } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
  });

  const userClient = createCleanClient();
  await userClient.auth.verifyOtp({
    token_hash: linkData.properties!.hashed_token!,
    type: "invite",
  });

  // Atualizar senha na sessao ativa
  const { data: updateData, error: updateErr } = await userClient.auth.updateUser({
    password: chosenPassword,
  });
  assert.equal(updateErr, null);
  assert.equal(updateData.user.id, userId);

  // Inspecionar no PostgreSQL que encrypted_password foi gerada (hash bcrypt)
  const pwdRes = await pool.query(
    "SELECT encrypted_password FROM auth.users WHERE id = $1",
    [userId]
  );
  assert.ok(pwdRes.rows[0].encrypted_password.startsWith("$2a$") || pwdRes.rows[0].encrypted_password.startsWith("$2b$"));

  // Login posterior em outro cliente limpo com a senha escolhida
  const loginClient = createCleanClient();
  const { data: loginData, error: loginErr } = await loginClient.auth.signInWithPassword({
    email,
    password: chosenPassword,
  });
  assert.equal(loginErr, null);
  assert.ok(loginData?.session);
  assert.equal(loginData.session.user.id, userId);
});

test("5. Fluxo integrado: geracao de link com adaptador, OTP, aquisicao de senha, confirmacao e aceite no PostgreSQL", async () => {
  const admin = getAdminClient();
  const email = `test.e2e.${Date.now()}@igreja.local`;
  const chosenPassword = "SenhaIntegradaE2E_987!";

  const { data: created } = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
  });
  const userId = created.user.id;

  // Criar fixture no PostgreSQL local (igreja, membership, convite, operador)
  const churchId = crypto.randomUUID();
  const membershipId = crypto.randomUUID();
  const invitationId = crypto.randomUUID();
  const operatorUserId = crypto.randomUUID();
  const operatorEmail = `operador.e2e.${Date.now()}@plataforma.local`.toLowerCase();
  const rawInvitationToken = createTeamInvitationToken();
  const tokenDigest = digestTeamInvitationToken(rawInvitationToken);

  await pool.query(
    "INSERT INTO auth.users (id, email) VALUES ($1, $2)",
    [operatorUserId, operatorEmail]
  );
  await pool.query(
    "INSERT INTO public.platform_operators (auth_user_id, status) VALUES ($1, 'active')",
    [operatorUserId]
  );
  await pool.query("INSERT INTO public.churches (id, name, status) VALUES ($1, 'Igreja E2E Local', 'active')", [churchId]);
  await pool.query(
    "INSERT INTO public.church_memberships (id, church_id, auth_user_id, role, status, is_primary) VALUES ($1, $2, $3, 'owner', 'invited', true)",
    [membershipId, churchId, userId]
  );
  await pool.query(
    `INSERT INTO public.church_team_invitations (
      id, church_id, membership_id, invited_email, invited_email_normalized,
      invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id, requires_password
    ) VALUES ($1, $2, $3, $4, $4, $5, $6, now() + interval '3 days', $7, true)`,
    [invitationId, churchId, membershipId, email.toLowerCase(), userId, tokenDigest, operatorUserId]
  );

  // Adaptador configurado com cliente real e modo comprovado
  const linkGenerator = createOwnerAuthLinkGenerator({
    adminClient: admin,
    expectedAuthUserId: userId,
  });

  const generated = await linkGenerator({
    email,
    requiresPassword: true,
    invitationToken: rawInvitationToken,
    origin: "https://meuchamado.org",
    expectedAuthUserId: userId,
  });

  assert.ok(generated?.inviteUrl);
  const parsedUrl = new URL(generated.inviteUrl);
  assert.equal(parsedUrl.searchParams.get("invitation_token"), rawInvitationToken);
  assert.equal(parsedUrl.searchParams.get("type"), "invite");
  const tokenHash = parsedUrl.searchParams.get("token_hash")!;
  assert.ok(tokenHash.length > 0);

  // Simular verifyOtp no cliente
  const client = createCleanClient();
  const { data: otpRes, error: otpErr } = await client.auth.verifyOtp({
    token_hash: tokenHash,
    type: "invite",
  });
  assert.equal(otpErr, null);
  assert.equal(otpRes.session?.user.id, userId);

  // Aquisição de tentativa no PostgreSQL
  const acquireRes = await pool.query(
    "SELECT attempt_id, state, allowed FROM public.platform_acquire_initial_password_attempt($1, $2, $3, 60)",
    [membershipId, tokenDigest, userId]
  );
  assert.equal(acquireRes.rows[0].allowed, true);
  const attemptId = acquireRes.rows[0].attempt_id;

  // Atualizar senha no GoTrue
  const { error: updErr } = await client.auth.updateUser({ password: chosenPassword });
  assert.equal(updErr, null);

  // Confirmação da tentativa no PostgreSQL
  const confirmRes = await pool.query(
    "SELECT confirmed, state FROM public.platform_confirm_initial_password_attempt($1, $2, $3)",
    [membershipId, userId, attemptId]
  );
  assert.equal(confirmRes.rows[0].confirmed, true);

  // Concluir aceite no PostgreSQL
  const acceptRes = await pool.query(
    "SELECT accepted_church_id, accepted_membership_id FROM public.accept_team_invitation($1, $2, 'Pastor E2E Local')",
    [tokenDigest, userId]
  );
  assert.equal(acceptRes.rows[0].accepted_church_id, churchId);
  assert.equal(acceptRes.rows[0].accepted_membership_id, membershipId);

  // Verificar membership ativa e aceita
  const memCheck = await pool.query("SELECT status, accepted_at FROM public.church_memberships WHERE id = $1", [membershipId]);
  assert.equal(memCheck.rows[0].status, "active");
  assert.ok(memCheck.rows[0].accepted_at !== null);

  // Verificar login posterior
  const loginCheck = await createCleanClient().auth.signInWithPassword({ email, password: chosenPassword });
  assert.equal(loginCheck.error, null);
  assert.equal(loginCheck.data.session?.user.id, userId);
});

test("6. GoTrue real: reenvio invalida o link anterior e mantem apenas o mais recente", async () => {
  const admin = getAdminClient();
  const email = `test.resend.${Date.now()}@igreja.local`;

  await admin.auth.admin.createUser({ email, email_confirm: false });

  // Primeiro link
  const { data: link1 } = await admin.auth.admin.generateLink({ type: "invite", email });
  const hash1 = link1.properties!.hashed_token!;

  // Segundo link (reenvio)
  const { data: link2 } = await admin.auth.admin.generateLink({ type: "invite", email });
  const hash2 = link2.properties!.hashed_token!;

  // Tentativa com link 1 DEVE ser rejeitada pelo GoTrue (invalidado)
  const client1 = createCleanClient();
  const { error: err1 } = await client1.auth.verifyOtp({ token_hash: hash1, type: "invite" });
  assert.ok(err1 !== null);
  assert.equal(err1.status, 403);

  // Tentativa com link 2 DEVE ser aceita
  const client2 = createCleanClient();
  const { data: otp2, error: err2 } = await client2.auth.verifyOtp({ token_hash: hash2, type: "invite" });
  assert.equal(err2, null);
  assert.ok(otp2.session);
});

test("7. Sessao divergente no GoTrue: usuario autenticado B tentando usar convite de A eh rejeitado", async () => {
  const admin = getAdminClient();
  const emailA = `test.usera.${Date.now()}@igreja.local`.toLowerCase();
  const emailB = `test.userb.${Date.now()}@igreja.local`.toLowerCase();

  const { data: userA } = await admin.auth.admin.createUser({ email: emailA, email_confirm: false });
  const { data: userB } = await admin.auth.admin.createUser({ email: emailB, email_confirm: false });

  // Criar convite para A no PostgreSQL
  const churchId = crypto.randomUUID();
  const membershipId = crypto.randomUUID();
  const invitationId = crypto.randomUUID();
  const rawToken = createTeamInvitationToken();
  const tokenDigest = digestTeamInvitationToken(rawToken);

  await pool.query("INSERT INTO public.churches (id, name, status) VALUES ($1, 'Igreja Divergente', 'active')", [churchId]);
  await pool.query(
    "INSERT INTO public.church_memberships (id, church_id, auth_user_id, role, status) VALUES ($1, $2, $3, 'owner', 'invited')",
    [membershipId, churchId, userA.user.id]
  );
  await pool.query(
    `INSERT INTO public.church_team_invitations (
      id, church_id, membership_id, invited_email, invited_email_normalized,
      invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id, requires_password
    ) VALUES ($1, $2, $3, $4, $4, $5, $6, now() + interval '3 days', $7, false)`,
    [invitationId, churchId, membershipId, emailA, userA.user.id, tokenDigest, userA.user.id]
  );

  // Autenticar como B via magiclink
  const { data: mlB } = await admin.auth.admin.generateLink({ type: "magiclink", email: emailB });
  const clientB = createCleanClient();
  await clientB.auth.verifyOtp({ token_hash: mlB.properties!.hashed_token!, type: "magiclink" });

  // Tentativa de aceite de B com token de A no PostgreSQL DEVE falhar com P0001 (destinatario divergente)
  let caught = false;
  try {
    await pool.query(
      "SELECT accepted_church_id FROM public.accept_team_invitation($1, $2, 'Invasor B')",
      [tokenDigest, userB.user.id]
    );
  } catch (e: unknown) {
    if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P0001") {
      caught = true;
    }
  }
  assert.equal(caught, true);

  // Membership continua no estado original 'invited', nao aceita
  const checkMem = await pool.query("SELECT status, accepted_at FROM public.church_memberships WHERE id = $1", [membershipId]);
  assert.equal(checkMem.rows[0].status, "invited");
  assert.equal(checkMem.rows[0].accepted_at, null);
});
