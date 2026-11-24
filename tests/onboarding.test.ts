import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  generateChurchSlug,
  validateChurchOnboarding,
  calculateChurchProfileCompleteness,
} from "../src/lib/onboarding";
import {
  createOnboardingToken,
  digestOnboardingToken,
  evaluateOnboardingLinkAvailability,
  isValidOnboardingToken,
} from "../src/lib/onboarding/token";
import {
  buildOnboardingTemplateWorkbook,
  parseOnboardingWorkbook,
} from "../src/lib/onboarding/excel";
import {
  mergeOnboardingPayloads,
  validateFlexibleOnboardingPayload,
} from "../src/lib/onboarding/validation";
import {
  handleGetOnboardingSession,
  handleImportOnboardingData,
  handleSaveOnboardingDraft,
} from "../src/lib/onboarding/server-handlers";
import { createEmptyOnboardingPayload } from "../src/lib/onboarding/types";

test("Onboarding: 1. Gera slug legível e sem acentos", () => {
  const slug1 = generateChurchSlug("Primeira Igreja Batista de São Paulo");
  assert.equal(slug1, "primeira-igreja-batista-de-sao-paulo");

  const slug2 = generateChurchSlug("Comunidade da Graça - Zona Sul!!!");
  assert.equal(slug2, "comunidade-da-graca-zona-sul");

  const slug3 = generateChurchSlug("  Igreja & Vida 2026  ");
  assert.equal(slug3, "igreja-vida-2026");
});

test("Onboarding: 2. Rejeita payload vazio ou malformado", () => {
  const result = validateChurchOnboarding(null);
  assert.equal(result.valid, false);
  assert.ok(result.errors.form);
});

test("Onboarding: 3. Valida campos obrigatórios de igreja e responsável", () => {
  const result = validateChurchOnboarding({
    churchName: "A",
    userName: "",
    email: "invalido",
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.churchName);
  assert.ok(result.errors.userName);
  assert.ok(result.errors.email);
});

test("Onboarding: 4. Valida telefone e UF com formatação estrita", () => {
  const invalidPhone = validateChurchOnboarding({
    churchName: "Igreja Esperança",
    userName: "Pastor Marcos",
    email: "marcos@esperanca.org",
    phone: "123", // muito curto
    state: "SAOPAULO", // deve ter 2 caracteres
  });
  assert.equal(invalidPhone.valid, false);
  assert.ok(invalidPhone.errors.phone);
  assert.ok(invalidPhone.errors.state);

  const valid = validateChurchOnboarding({
    churchName: "Igreja Esperança",
    userName: "Pastor Marcos",
    email: "marcos@esperanca.org",
    phone: "(11) 98765-4321",
    state: "SP",
    city: "São Paulo",
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized?.slug, "igreja-esperanca");
  assert.equal(valid.sanitized?.state, "SP");
});

test("Onboarding: 5. Calcula completude do perfil da igreja com precisão", () => {
  const emptyChurch = { name: "Igreja Local" };
  const partial = calculateChurchProfileCompleteness(emptyChurch);
  assert.equal(partial.percent, 20); // 1 de 5 preenchidos
  assert.equal(partial.pendingFields.length, 4);

  const fullChurch = {
    name: "Igreja Plena",
    city: "Curitiba",
    state: "PR",
    phone: "41999998888",
    logo_url: "https://bucket/logo.png",
  };
  const complete = calculateChurchProfileCompleteness(fullChurch);
  assert.equal(complete.percent, 100);
  assert.equal(complete.pendingFields.length, 0);
});

test("Onboarding: 6. Token criptográfico valida formato, hash SHA-256, expiração e revogação", () => {
  const token = createOnboardingToken();
  assert.equal(isValidOnboardingToken(token), true);
  assert.equal(isValidOnboardingToken("token-curto-invalido"), false);

  const hash = digestOnboardingToken(token);
  assert.match(hash, /^\\x[0-9a-f]{64}$/);
  assert.equal(digestOnboardingToken(token), hash);

  const future = new Date(Date.now() + 3600_000).toISOString();
  const past = new Date(Date.now() - 3600_000).toISOString();

  assert.deepEqual(
    evaluateOnboardingLinkAvailability({
      id: "l1",
      church_id: "c1",
      status: "active",
      expires_at: future,
      revoked_at: null,
    }),
    { available: true, effectiveStatus: "active" },
  );

  assert.deepEqual(
    evaluateOnboardingLinkAvailability({
      id: "l1",
      church_id: "c1",
      status: "active",
      expires_at: future,
      revoked_at: new Date().toISOString(),
    }),
    { available: false, reason: "revoked" },
  );

  assert.deepEqual(
    evaluateOnboardingLinkAvailability({
      id: "l1",
      church_id: "c1",
      status: "active",
      expires_at: past,
      revoked_at: null,
    }),
    { available: false, reason: "expired" },
  );
});

test("Onboarding: 7. Planilha modelo .xlsx gera e reimporta abas com validação flexível e sem bloqueios", () => {
  const sample = createEmptyOnboardingPayload({
    name: "Igreja Plenitude",
    shortName: "Plenitude",
    city: "Mogi das Cruzes",
    state: "SP",
    smallGroupTerm: "Célula",
  });
  sample.ministries = [
    {
      id: "m1",
      name: "Louvor e Adoração",
      description: "Equipe de música",
      journeyCriteria: "Participar de célula",
    },
  ];
  sample.lifes = [
    {
      id: "g1",
      name: "Célula Esperança",
      neighborhood: "Centro",
      meetingDay: "quarta",
      meetingTime: "20:00",
      leaderName: "Lucas Andrade",
      leaderEmail: "lucas@plenitude.org",
      coLeaderName: "",
      hostName: "Família Andrade",
      address: "Rua Central, 100",
    },
  ];
  sample.people = [
    {
      id: "p1",
      fullName: "Lucas Andrade",
      preferredName: "Lucas",
      roleType: "leader",
      email: "lucas@plenitude.org",
      phone: "(11) 99811-1002",
      birthDate: "1991-09-23",
      city: "Mogi das Cruzes",
      state: "SP",
      lifeName: "Célula Esperança",
      ministryNames: ["Louvor e Adoração", "Recepção"],
      notes: "Líder principal",
    },
    {
      id: "p2",
      fullName: "Ana Sem Email Valido",
      preferredName: "",
      roleType: "member",
      email: "email-incompleto",
      phone: "123",
      birthDate: "",
      city: "",
      state: "",
      lifeName: "",
      ministryNames: [],
      notes: "",
    },
  ];

  const xlsxBytes = buildOnboardingTemplateWorkbook(sample);
  assert.ok(xlsxBytes instanceof Uint8Array && xlsxBytes.length > 500);

  const parsed = parseOnboardingWorkbook(xlsxBytes);
  assert.equal(parsed.payload.church.name, "Igreja Plenitude");
  assert.equal(parsed.payload.church.smallGroupTerm, "Célula");
  assert.equal(parsed.payload.ministries.length, 1);
  assert.equal(parsed.payload.lifes.length, 1);
  assert.equal(parsed.payload.people.length, 2);
  // E-mail inválido gera aviso não bloqueante e sanitiza o campo
  assert.equal(parsed.payload.people[1].email, "");
  assert.ok(parsed.warnings.some((w) => w.message.includes("e-mail inválido")));
  // Recepção não estava na aba Ministérios e gera aviso informativo sem travar
  assert.ok(parsed.warnings.some((w) => w.message.includes("Recepção")));

  const merged = mergeOnboardingPayloads(
    sample,
    {
      ...parsed.payload,
      ministries: [
        ...parsed.payload.ministries,
        { id: "m2", name: "Infantil", description: "Crianças", journeyCriteria: "" },
      ],
    },
    "merge",
  );
  assert.equal(merged.ministries.length, 2);

  const flex = validateFlexibleOnboardingPayload(merged);
  assert.equal(flex.hasAnyImportableData, true);
});

test("Onboarding: 8. API de sessão, rascunho e importação idempotente isola por church_id sem duplicar no reenvio", async () => {
  const token = createOnboardingToken();
  const tokenHash = digestOnboardingToken(token);
  const churchId = "11111111-1111-4111-8111-111111111111";
  const future = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();

  const db = {
    church_onboarding_links: [
      {
        id: "link-1",
        church_id: churchId,
        token_hash: tokenHash,
        status: "active",
        label: "Implantação Inicial",
        expires_at: future,
        revoked_at: null,
        draft_payload: {},
        last_draft_saved_at: null,
        last_imported_at: null,
        completed_at: null,
        last_import_summary: {},
      },
    ],
    churches: [
      {
        id: churchId,
        name: "Igreja Vida Nova",
        short_name: null,
        city: null,
        state: null,
        small_group_term: "Pequeno Grupo",
        settings: { slug: "igreja-vida-nova" },
      },
    ],
    ministries: [] as Array<Record<string, unknown>>,
    lifes: [] as Array<Record<string, unknown>>,
    people: [] as Array<Record<string, unknown>>,
    life_members: [] as Array<Record<string, unknown>>,
    ministry_memberships: [] as Array<Record<string, unknown>>,
  };

  let idSeq = 1;
  const createMockAdmin = () => ({
    from(table: string) {
      const filters: Array<{ col: string; op: "eq" | "neq" | "in"; val: unknown }> = [];
      let pendingOp: "select" | "insert" | "update" = "select";
      let payloadValue: unknown = null;

      const applyFilters = (rows: Array<Record<string, unknown>>) =>
        rows.filter((row) =>
          filters.every((f) => {
            if (f.op === "eq") return row[f.col] === f.val;
            if (f.op === "neq") return row[f.col] !== f.val;
            if (f.op === "in") return Array.isArray(f.val) && f.val.includes(row[f.col]);
            return true;
          }),
        );

      const execute = async () => {
        const list = (db as unknown as Record<string, Array<Record<string, unknown>>>)[table] ?? [];
        if (pendingOp === "insert") {
          const item = {
            id: `${table}_${idSeq++}`,
            ...(payloadValue as Record<string, unknown>),
          };
          if (table === "people") {
            const email = typeof item.email === "string" ? item.email.trim().toLowerCase() : null;
            const phone = typeof item.phone === "string" ? item.phone.replace(/\D/g, "") : null;
            item.email_normalized = email;
            item.phone_normalized = phone;
          }
          list.push(item);
          return { data: item, error: null };
        }
        if (pendingOp === "update") {
          const matches = applyFilters(list);
          for (const row of matches) {
            Object.assign(row, payloadValue as Record<string, unknown>);
          }
          return { data: matches[0] ?? null, error: null };
        }
        return { data: applyFilters(list), error: null };
      };

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        insert(vals: unknown) {
          pendingOp = "insert";
          payloadValue = vals;
          return builder;
        },
        update(vals: Record<string, unknown>) {
          pendingOp = "update";
          payloadValue = vals;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ col, op: "eq", val });
          return builder;
        },
        neq(col: string, val: unknown) {
          filters.push({ col, op: "neq", val });
          return builder;
        },
        in(col: string, val: unknown[]) {
          filters.push({ col, op: "in", val });
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          const res = await execute();
          const arr = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
          return { data: arr[0] ?? null, error: res.error };
        },
        async single() {
          const res = await execute();
          const arr = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
          return { data: arr[0] ?? null, error: res.error };
        },
        then(onfulfilled: (v: unknown) => unknown) {
          return execute().then(onfulfilled);
        },
      };
      return builder;
    },
  });

  const adminClient = createMockAdmin() as never;

  // 1. GET sessão válida
  const getRes = await handleGetOnboardingSession(token, { adminClient });
  assert.equal(getRes.status, 200);
  const getData = await getRes.json();
  assert.equal(getData.session.churchId, churchId);
  assert.equal(getData.session.payload.church.name, "Igreja Vida Nova");

  // 2. PUT rascunho no servidor
  const importPayload = {
    church: {
      name: "Igreja Vida Nova",
      shortName: "Vida Nova",
      city: "Mogi das Cruzes",
      state: "SP",
      smallGroupTerm: "Life Group",
      phone: "(11) 99999-1234",
      notes: "Sede central",
    },
    ministries: [{ id: "m1", name: "Atmosfera", description: "Boas-vindas", journeyCriteria: "" }],
    lifes: [
      {
        id: "l1",
        name: "Life Centro",
        neighborhood: "Centro",
        meetingDay: "quinta",
        meetingTime: "20:00",
        leaderName: "João Líder",
        leaderEmail: "joao@vidanova.org",
        coLeaderName: "",
        hostName: "",
        address: "",
      },
    ],
    people: [
      {
        id: "p1",
        fullName: "João Líder",
        preferredName: "João",
        roleType: "leader",
        email: "joao@vidanova.org",
        phone: "(11) 99888-7766",
        birthDate: "",
        city: "Mogi das Cruzes",
        state: "SP",
        lifeName: "Life Centro",
        ministryNames: ["Atmosfera", "Louvor"],
        notes: "",
      },
    ],
  };

  const putReq = new NextRequest(`http://localhost/api/onboarding/${token}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ payload: importPayload }),
  });
  const putRes = await handleSaveOnboardingDraft(putReq, token, { adminClient });
  assert.equal(putRes.status, 200);

  // 3. Primeiro POST — cria entidades
  const postReq1 = new NextRequest(`http://localhost/api/onboarding/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ payload: importPayload }),
  });
  const postRes1 = await handleImportOnboardingData(postReq1, token, { adminClient });
  assert.equal(postRes1.status, 200);
  const postData1 = await postRes1.json();
  assert.equal(postData1.summary.ministriesCreated, 2); // Atmosfera + Louvor auto-criado
  assert.equal(postData1.summary.lifesCreated, 1);
  assert.equal(postData1.summary.peopleCreated, 1);
  assert.equal(postData1.summary.ministryMembershipsLinked, 2);
  assert.equal(postData1.summary.lifeMembershipsLinked, 1);

  // 4. Segundo POST (Reenvio idempotente) — NÃO duplica nada
  const postReq2 = new NextRequest(`http://localhost/api/onboarding/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ payload: importPayload }),
  });
  const postRes2 = await handleImportOnboardingData(postReq2, token, { adminClient });
  assert.equal(postRes2.status, 200);
  const postData2 = await postRes2.json();
  assert.equal(postData2.summary.ministriesCreated, 0);
  assert.equal(postData2.summary.lifesCreated, 0);
  assert.equal(postData2.summary.peopleCreated, 0);
  assert.equal(postData2.summary.ministryMembershipsLinked, 0);
  assert.equal(postData2.summary.lifeMembershipsLinked, 0);
  assert.equal(db.ministries.length, 2);
  assert.equal(db.lifes.length, 1);
  assert.equal(db.people.length, 1);

  // 5. Link revogado bloqueia acesso (410)
  db.church_onboarding_links[0].status = "revoked";
  db.church_onboarding_links[0].revoked_at = new Date().toISOString();
  const revokedRes = await handleGetOnboardingSession(token, { adminClient });
  assert.equal(revokedRes.status, 410);
});
