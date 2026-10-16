import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createBrowserClient } from "@supabase/ssr";
import { createLocalTestGateway } from "./local-test-gateway.mjs";
import { rebuildLocalTestDb } from "./rebuild-local-test-db.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const GATEWAY_URL = "http://127.0.0.1:54321";
const NEXT_PORT = 3457;
const TEST_CONTAINERS = [
  "mc-test-postgrest",
  "mc-test-gotrue",
  "mc-test-postgres",
];

type LocalKeys = {
  anonKey: string;
  serviceKey: string;
};

type RestResult = {
  status: number;
  body: unknown;
};

type TestIds = {
  churchA: string;
  churchB: string;
  personA: string;
  personB: string;
  membershipA: string;
  membershipB: string;
  ministryA: string;
  ministryB: string;
  ministryMembershipA: string;
  ministryMembershipB: string;
  nextStepA: string;
  nextStepB: string;
};

function loadLocalFixtureKeys(): LocalKeys {
  const harness = readFileSync(
    path.join(ROOT, "tests", "platform-authenticated-browser.test.ts"),
    "utf8",
  );
  const anonKey = harness.match(/const LOCAL_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
  const serviceKey = harness.match(/const LOCAL_SERVICE_KEY\s*=\s*"([^"]+)"/)?.[1];

  if (!anonKey || !serviceKey) {
    throw new Error("As credenciais efêmeras do laboratório local não foram encontradas.");
  }

  return { anonKey, serviceKey };
}

function runAdminSql(sql: string): string {
  const result = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      "mc-test-postgres",
      "psql",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-tA",
    ],
    { input: sql, encoding: "utf8" },
  );

  if (result.status !== 0) {
    throw new Error("A preparação ou inspeção administrativa local falhou.");
  }

  return (result.stdout ?? "").trim();
}

function removeLocalLab(): void {
  for (const container of TEST_CONTAINERS) {
    spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
  }
  spawnSync("docker", ["network", "rm", "mc-test-net"], { stdio: "ignore" });
}

async function createAuthenticatedUser(
  email: string,
  password: string,
  keys: LocalKeys,
): Promise<{ id: string; accessToken: string }> {
  const created = await fetch(`${GATEWAY_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: keys.serviceKey,
      Authorization: `Bearer ${keys.serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      role: "authenticated",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const createdBody = (await created.json()) as { id?: string };
  assert.equal(created.status, 200, "Usuário sintético deve ser criado no GoTrue local");
  assert.ok(createdBody.id, "GoTrue local deve retornar o id do usuário sintético");

  const session = await fetch(`${GATEWAY_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: keys.anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(10_000),
  });
  const sessionBody = (await session.json()) as { access_token?: string };
  assert.equal(session.status, 200, "GoTrue local deve emitir JWT de usuário autenticado");
  assert.ok(sessionBody.access_token, "A sessão autenticada deve conter JWT individual");

  return { id: createdBody.id, accessToken: sessionBody.access_token };
}

async function restAsUser(
  accessToken: string,
  keys: LocalKeys,
  endpoint: string,
  options: RequestInit = {},
): Promise<RestResult> {
  const response = await fetch(`${GATEWAY_URL}/rest/v1/${endpoint}`, {
    ...options,
    headers: {
      apikey: keys.anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(options.headers ?? {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

function rows(body: unknown): Array<Record<string, unknown>> {
  return Array.isArray(body) ? (body as Array<Record<string, unknown>>) : [];
}

function assertBlockedOrRlsNoop(result: RestResult, label: string): void {
  const noRows = Array.isArray(result.body) && result.body.length === 0;
  assert.ok(
    result.status >= 400 || (result.status >= 200 && result.status < 300 && noRows),
    `${label} deve ser bloqueada por HTTP ou resultar em zero linhas sob RLS`,
  );
}

function blockedOutcome(result: RestResult): string {
  if (result.status >= 400) return `HTTP ${result.status}`;
  return `RLS vazia HTTP ${result.status}`;
}

function makeIds(): TestIds {
  return {
    churchA: randomUUID(),
    churchB: randomUUID(),
    personA: randomUUID(),
    personB: randomUUID(),
    membershipA: randomUUID(),
    membershipB: randomUUID(),
    ministryA: randomUUID(),
    ministryB: randomUUID(),
    ministryMembershipA: randomUUID(),
    ministryMembershipB: randomUUID(),
    nextStepA: randomUUID(),
    nextStepB: randomUUID(),
  };
}

function seedTwoChurches(ids: TestIds, userAId: string, userBId: string): void {
  runAdminSql(`
    insert into public.churches (id, name, status)
    values
      ('${ids.churchA}', 'Igreja A - isolamento local', 'active'),
      ('${ids.churchB}', 'Igreja B - isolamento local', 'active');

    insert into public.people (id, church_id, full_name, email, origin, situation)
    values
      ('${ids.personA}', '${ids.churchA}', 'Pessoa Exclusiva A', 'pessoa.a@isolamento.local', 'manual', 'active'),
      ('${ids.personB}', '${ids.churchB}', 'Pessoa Exclusiva B', 'pessoa.b@isolamento.local', 'manual', 'active');

    insert into public.user_profiles (auth_user_id, display_name, status)
    values
      ('${userAId}', 'Gestor A', 'active'),
      ('${userBId}', 'Gestor B', 'active');

    insert into public.church_memberships
      (id, church_id, auth_user_id, person_id, role, status, is_primary, accepted_at)
    values
      ('${ids.membershipA}', '${ids.churchA}', '${userAId}', '${ids.personA}', 'pastor', 'active', true, now()),
      ('${ids.membershipB}', '${ids.churchB}', '${userBId}', '${ids.personB}', 'pastor', 'active', true, now());

    insert into public.ministries (id, church_id, name, is_active)
    values
      ('${ids.ministryA}', '${ids.churchA}', 'Ministério A', true),
      ('${ids.ministryB}', '${ids.churchB}', 'Ministério B', true);

    insert into public.ministry_memberships (id, church_id, ministry_id, person_id, role, status)
    values
      ('${ids.ministryMembershipA}', '${ids.churchA}', '${ids.ministryA}', '${ids.personA}', 'leader', 'active'),
      ('${ids.ministryMembershipB}', '${ids.churchB}', '${ids.ministryB}', '${ids.personB}', 'leader', 'active');

    insert into public.next_steps (id, church_id, person_id, title, status, origin)
    values
      ('${ids.nextStepA}', '${ids.churchA}', '${ids.personA}', 'Próximo passo exclusivo A', 'pending', 'manual'),
      ('${ids.nextStepB}', '${ids.churchB}', '${ids.personB}', 'Próximo passo exclusivo B', 'pending', 'manual');

    insert into public.church_team_invitations
      (church_id, membership_id, invited_email, invited_email_normalized, invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id)
    values
      ('${ids.churchA}', '${ids.membershipA}', 'convite.a@isolamento.local', 'convite.a@isolamento.local', '${userAId}', decode(repeat('a', 64), 'hex'), now() + interval '1 day', '${userAId}'),
      ('${ids.churchB}', '${ids.membershipB}', 'convite.b@isolamento.local', 'convite.b@isolamento.local', '${userBId}', decode(repeat('b', 64), 'hex'), now() + interval '1 day', '${userBId}');
  `);
}

async function startLocalNext(keys: LocalKeys): Promise<ChildProcess> {
  const next = spawn(
    process.execPath,
    [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(NEXT_PORT)],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: GATEWAY_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.anonKey,
        SUPABASE_SECRET_KEY: keys.serviceKey,
        SUPABASE_SERVICE_ROLE_KEY: keys.serviceKey,
        NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${NEXT_PORT}`,
      },
      stdio: "ignore",
    },
  );

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${NEXT_PORT}/entrar`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) return next;
    } catch {
      // aguarda o servidor local iniciar
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  next.kill("SIGKILL");
  throw new Error("Next.js local não iniciou para a verificação de rota da plataforma.");
}

async function sessionCookieHeader(keys: LocalKeys, email: string, password: string): Promise<string> {
  const cookieJar = new Map<string, string>();
  const client = createBrowserClient(GATEWAY_URL, keys.anonKey, {
    cookies: {
      getAll: () => Array.from(cookieJar, ([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const cookie of cookies) cookieJar.set(cookie.name, cookie.value);
      },
    },
  });

  const { error } = await client.auth.signInWithPassword({ email, password });
  assert.equal(error, null, "Sessão SSR local deve ser criada para a rota da plataforma");
  const header = Array.from(cookieJar, ([name, value]) => `${name}=${value}`).join("; ");
  assert.ok(header, "Sessão SSR local deve persistir cookies de autenticação");
  return header;
}

test("isolamento multi-tenant A/B com JWTs reais em PostgREST local", { timeout: 180_000 }, async () => {
  const keys = loadLocalFixtureKeys();
  const ids = makeIds();
  const userAEmail = `gestor-a-${ids.churchA.slice(0, 8)}@isolamento.local`;
  const userBEmail = `gestor-b-${ids.churchB.slice(0, 8)}@isolamento.local`;
  const passwordA = "SenhaLocalA123!";
  const passwordB = "SenhaLocalB123!";
  const gateway = createLocalTestGateway();
  let nextProcess: ChildProcess | null = null;

  try {
    await rebuildLocalTestDb();
    await gateway.start();

    const userA = await createAuthenticatedUser(userAEmail, passwordA, keys);
    const userB = await createAuthenticatedUser(userBEmail, passwordB, keys);
    seedTwoChurches(ids, userA.id, userB.id);

    for (const [token, own, other] of [
      [userA.accessToken, ids.personA, ids.personB],
      [userB.accessToken, ids.personB, ids.personA],
    ] as const) {
      const ownPeople = await restAsUser(token, keys, `people?id=eq.${own}&select=id,church_id,full_name`);
      assert.equal(ownPeople.status, 200, "Gestor deve ler pessoa autorizada da própria igreja");
      assert.equal(rows(ownPeople.body).length, 1, "Gestor deve receber exatamente sua pessoa autorizada");

      const otherPeople = await restAsUser(token, keys, `people?id=eq.${other}&select=id,church_id,full_name`);
      assert.equal(otherPeople.status, 200, "RLS deve responder leitura cross-tenant sem erro técnico");
      assert.equal(rows(otherPeople.body).length, 0, "RLS não pode expor pessoa da outra igreja");
    }

    const membershipsA = await restAsUser(userA.accessToken, keys, "church_memberships?select=id,church_id,auth_user_id");
    const membershipsB = await restAsUser(userB.accessToken, keys, "church_memberships?select=id,church_id,auth_user_id");
    assert.equal(rows(membershipsA.body).length, 1, "Gestor A deve enxergar somente seu vínculo");
    assert.equal(rows(membershipsB.body).length, 1, "Gestor B deve enxergar somente seu vínculo");
    assert.equal(rows(membershipsA.body)[0]?.id, ids.membershipA);
    assert.equal(rows(membershipsB.body)[0]?.id, ids.membershipB);

    for (const [token, ownMinistry, otherMinistry, ownMembership, otherMembership, ownStep, otherStep] of [
      [userA.accessToken, ids.ministryA, ids.ministryB, ids.ministryMembershipA, ids.ministryMembershipB, ids.nextStepA, ids.nextStepB],
      [userB.accessToken, ids.ministryB, ids.ministryA, ids.ministryMembershipB, ids.ministryMembershipA, ids.nextStepB, ids.nextStepA],
    ] as const) {
      const ownMinistries = await restAsUser(token, keys, `ministries?id=eq.${ownMinistry}&select=id,church_id,name`);
      const otherMinistries = await restAsUser(token, keys, `ministries?id=eq.${otherMinistry}&select=id,church_id,name`);
      assert.equal(rows(ownMinistries.body).length, 1, "Gestor deve ler ministério da própria igreja");
      assert.equal(rows(otherMinistries.body).length, 0, "RLS não pode expor ministério da outra igreja");

      const ownMinistryMembership = await restAsUser(token, keys, `ministry_memberships?id=eq.${ownMembership}&select=id,church_id,ministry_id,person_id`);
      const otherMinistryMembership = await restAsUser(token, keys, `ministry_memberships?id=eq.${otherMembership}&select=id,church_id,ministry_id,person_id`);
      assert.equal(rows(ownMinistryMembership.body).length, 1, "Gestor deve ler vínculo ministerial da própria igreja");
      assert.equal(rows(otherMinistryMembership.body).length, 0, "RLS não pode expor vínculo ministerial da outra igreja");

      const ownNextStep = await restAsUser(token, keys, `next_steps?id=eq.${ownStep}&select=id,church_id,title,status`);
      const otherNextStep = await restAsUser(token, keys, `next_steps?id=eq.${otherStep}&select=id,church_id,title,status`);
      assert.equal(rows(ownNextStep.body).length, 1, "Gestor deve ler próximo passo da própria igreja");
      assert.equal(rows(otherNextStep.body).length, 0, "RLS não pode expor próximo passo da outra igreja");
    }

    const crossPersonWrite = await restAsUser(userA.accessToken, keys, `people?id=eq.${ids.personB}`, {
      method: "PATCH",
      body: JSON.stringify({ full_name: "Alteração indevida A" }),
    });
    assertBlockedOrRlsNoop(crossPersonWrite, "Alteração de pessoa da Igreja B por A");

    const churchIdTampering = await restAsUser(userA.accessToken, keys, `people?id=eq.${ids.personA}`, {
      method: "PATCH",
      body: JSON.stringify({ church_id: ids.churchB }),
    });
    assertBlockedOrRlsNoop(churchIdTampering, "Troca de church_id da pessoa A para B");

    const crossMinistryWrite = await restAsUser(userB.accessToken, keys, `ministries?id=eq.${ids.ministryA}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Alteração indevida B" }),
    });
    assertBlockedOrRlsNoop(crossMinistryWrite, "Alteração de ministério da Igreja A por B");

    const crossMembershipWrite = await restAsUser(userA.accessToken, keys, "ministry_memberships", {
      method: "POST",
      body: JSON.stringify({
        church_id: ids.churchB,
        ministry_id: ids.ministryB,
        person_id: ids.personB,
        role: "member",
        status: "active",
      }),
    });
    assertBlockedOrRlsNoop(crossMembershipWrite, "Criação de vínculo ministerial na Igreja B por A");

    const invitationAtoB = await restAsUser(userA.accessToken, keys, `church_team_invitations?church_id=eq.${ids.churchB}&select=id,church_id,invited_email`);
    assertBlockedOrRlsNoop(invitationAtoB, "Leitura de convite da Igreja B por A");

    console.log("[A/B] leituras cross-tenant: HTTP 200 com conjunto vazio por RLS");
    console.log(`[A/B] escrita pessoa B por A: ${blockedOutcome(crossPersonWrite)}`);
    console.log(`[A/B] troca de church_id por A: ${blockedOutcome(churchIdTampering)}`);
    console.log(`[A/B] escrita ministério A por B: ${blockedOutcome(crossMinistryWrite)}`);
    console.log(`[A/B] vínculo ministerial B por A: ${blockedOutcome(crossMembershipWrite)}`);
    console.log(`[A/B] convite B por A: ${blockedOutcome(invitationAtoB)}`);

    assert.equal(
      runAdminSql(`select full_name from public.people where id = '${ids.personB}';`),
      "Pessoa Exclusiva B",
      "Tentativa cross-tenant não pode alterar a pessoa B",
    );
    assert.equal(
      runAdminSql(`select church_id from public.people where id = '${ids.personA}';`),
      ids.churchA,
      "Tentativa de troca de church_id não pode mover a pessoa A",
    );
    assert.equal(
      runAdminSql(`select name from public.ministries where id = '${ids.ministryA}';`),
      "Ministério A",
      "Tentativa cross-tenant não pode alterar o ministério A",
    );
    assert.equal(
      runAdminSql(`select count(*) from public.ministry_memberships where church_id = '${ids.churchB}';`),
      "1",
      "Tentativa cross-tenant não pode criar vínculo ministerial na Igreja B",
    );

    nextProcess = await startLocalNext(keys);
    for (const [email, password] of [
      [userAEmail, passwordA],
      [userBEmail, passwordB],
    ]) {
      const cookie = await sessionCookieHeader(keys, email, password);
      const platformRoute = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches`, {
        headers: { Cookie: cookie },
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(platformRoute.status, 403, "Gestor de igreja não pode acessar rota administrativa da plataforma");
    }
  } finally {
    try {
      nextProcess?.kill("SIGKILL");
    } catch {
      // limpeza complementar
    }
    try {
      await gateway.close();
    } catch {
      // limpeza complementar
    }
    removeLocalLab();
  }
});
