import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import { registerVisitorAction } from "../src/app/visitantes/actions";
import {
  buildEligibleResponsibleCandidates,
  getResponsibleRoleLabel,
} from "../src/lib/caregivers/eligible-responsibles";
import {
  getSidebarSectionsForRole,
  isSidebarItemActive,
} from "../src/lib/navigation/sidebar";
import {
  buildEligibleDisciplerOptions,
  getDisciplerRoleLabel,
} from "../src/lib/discipleship/eligible-disciplers";

const CHURCH_A = "11111111-1111-1111-1111-111111111111";
const USER_A = "33333333-3333-3333-3333-333333333333";
const LUCAS_ID = "77777777-7777-7777-7777-777777777777";
const EXISTING_ID = "88888888-8888-8888-8888-888888888888";
const LEONARDO_ID = "99999999-9999-9999-9999-999999999999";
const PASTOR_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

function createContext(role = "pastor"): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_A,
      churchId: CHURCH_A,
      role,
      membershipId: "mem-1",
      personId: PASTOR_ID,
      displayName: "Pastor Homologação",
    },
  };
}

test("1. Regressão Visitante: não silencia erro real da RPC nem reaproveita outro cadastro como se fosse Lucas", async () => {
  const rpcRealErrorClient = {
    rpc: async () => ({
      data: null,
      error: { code: "MC409", message: "Erro na function de validação de duplicidade." },
    }),
  };

  const fd = new FormData();
  fd.set("full_name", "Lucas");
  fd.set("phone", "11999990000");
  fd.set("consent_status", "granted");

  const realErrRes = await registerVisitorAction(fd, {
    supabaseClient: rpcRealErrorClient,
    adminClient: rpcRealErrorClient,
    contextResult: createContext(),
    revalidate: () => {},
  });
  assert.ok(realErrRes.error?.includes("validação"), "Erro real contendo 'function' não pode ser engolido");

  const silentReuseClient = {
    rpc: async () => ({
      data: {
        success: true,
        person_id: EXISTING_ID,
        consent_id: "c-1",
        consent_status: "granted",
        channel_preference: "whatsapp",
        next_step_id: "step-1",
        task_created: true,
        is_existing_person: true,
        is_idempotent: false,
      },
      error: null,
    }),
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: EXISTING_ID, full_name: "Outro Cadastro", situation: "member" },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const reuseRes = await registerVisitorAction(fd, {
    supabaseClient: silentReuseClient,
    adminClient: silentReuseClient,
    contextResult: createContext(),
    revalidate: () => {},
  });
  assert.ok(reuseRes.error?.includes("Outro Cadastro"));
});

test("2. Regressão Visitante: fallback ignora arquivados na duplicidade e cria Lucas + tarefa sem engolir falhas", async () => {
  let insertedVisitor: Record<string, unknown> | null = null;
  const revalidated: string[] = [];

  const mockClient = {
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          Promise.resolve({
            data:
              table === "people"
                ? [{ id: EXISTING_ID, full_name: "Teste Arquivado", email: null, phone: "11999990000", situation: "archived" }]
                : [],
            error: null,
          }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          insertedVisitor = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: LUCAS_ID, full_name: payload.full_name, situation: payload.situation },
                error: null,
              }),
            }),
          };
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const fd = new FormData();
  fd.set("full_name", "Lucas");
  fd.set("phone", "11999990000");
  fd.set("consent_status", "granted");

  const ok = await registerVisitorAction(fd, {
    supabaseClient: mockClient,
    adminClient: mockClient,
    contextResult: createContext("leader"),
    revalidate: (p) => revalidated.push(p),
  });

  assert.strictEqual(ok.success, true);
  assert.strictEqual(ok.visitor?.full_name, "Lucas");
  assert.strictEqual(ok.visitor?.situation, "visitor");
  assert.strictEqual((insertedVisitor as Record<string, unknown> | null)?.situation, "visitor");
  assert.ok(revalidated.includes("/visitantes"));
  assert.ok(revalidated.includes("/pessoas"));

  const brokenNextStepClient = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: LUCAS_ID, full_name: payload.full_name, situation: "visitor" },
                error: null,
              }),
            }),
          };
        }
        if (table === "next_steps") {
          return Promise.resolve({ error: { message: "check constraint failed" } });
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const stepErr = await registerVisitorAction(fd, {
    supabaseClient: brokenNextStepClient,
    adminClient: brokenNextStepClient,
    contextResult: createContext(),
    revalidate: () => {},
  });
  assert.ok(stepErr.error?.includes("check constraint failed"));
});

test("3. Seletor de Responsável: inclui cuidador aprovado ('Leonardo Casagrande') sem duplicar nem incluir pendentes", () => {
  const { candidates, namesByPersonId } = buildEligibleResponsibleCandidates({
    memberships: [{ id: "m-1", person_id: PASTOR_ID, role: "pastor" }],
    approvedCaregivers: [
      { id: "cg-1", person_id: LEONARDO_ID, status: "approved" },
      { id: "cg-2", person_id: EXISTING_ID, status: "pending" },
      { id: "cg-3", person_id: PASTOR_ID, status: "approved" },
    ],
    people: [
      { id: PASTOR_ID, full_name: "Ana Pastora", situation: "member" },
      { id: LEONARDO_ID, full_name: "Leonardo Casagrande", situation: "member" },
      { id: EXISTING_ID, full_name: "Pendente Teste", situation: "active" },
    ],
  });

  assert.strictEqual(candidates.length, 2);
  const leo = candidates.find((c) => c.personId === LEONARDO_ID);
  assert.ok(leo, "Leonardo Casagrande aprovado deve constar nas opções elegíveis");
  assert.strictEqual(leo?.role, "caregiver");
  assert.strictEqual(getResponsibleRoleLabel(leo!.role), "Cuidador Aprovado");
  assert.strictEqual(namesByPersonId.get(LEONARDO_ID), "Leonardo Casagrande");
  assert.strictEqual(candidates.find((c) => c.personId === PASTOR_ID)?.role, "pastor");
  assert.strictEqual(candidates.some((c) => c.personId === EXISTING_ID), false);
});

test("4. Sidebar de Navegação: mantém todos os módulos esperados por papel e highlight exato", () => {
  const ownerSections = getSidebarSectionsForRole("owner");
  const ownerIds = ownerSections.flatMap((s) => s.items.map((i) => i.id));

  for (const expectedId of [
    "painel",
    "central-pastoral",
    "pessoas",
    "visitantes",
    "cuidados",
    "jornadas",
    "discipulado",
    "lifes",
    "ministerios",
    "escalas",
    "cursos",
    "relatorios",
    "configuracoes",
  ]) {
    assert.ok(ownerIds.includes(expectedId), `Esperava item '${expectedId}' na sidebar`);
  }

  const pastorIds = getSidebarSectionsForRole("pastor").flatMap((s) => s.items.map((i) => i.id));
  assert.strictEqual(pastorIds.includes("configuracoes"), false);

  assert.strictEqual(
    isSidebarItemActive("/admin/jornada", { href: "/admin", exactMatch: true }),
    false,
  );
  assert.strictEqual(
    isSidebarItemActive("/pessoas/123", { href: "/pessoas" }),
    true,
  );
});

test("5. Migration SQL 202611210004: garante RLS para recepção, cuidadores aprovados em next_steps e proteção de duplicidade", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210004_visitor_visibility_and_caregiver_responsibles.sql",
  );
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.ok(sql.includes("people_select_visitors_reception_roles"));
  assert.ok(sql.includes("validate_next_step_responsible_membership"));
  assert.ok(sql.includes("escalate_welcome_next_step"));
  assert.ok(sql.includes("register_visitor_with_consent"));
  assert.ok(sql.includes("caregiver_profiles"));
  assert.ok(sql.includes("SET search_path = public, pg_temp"));
  assert.ok(sql.includes("REVOKE EXECUTE"));
});

test("6. Discipulado & Perfil 360°: inclui líderes de Life e cuidadores aprovados nos discipuladores elegíveis", () => {
  const LIFE_LEADER_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const { options, optionByPersonId } = buildEligibleDisciplerOptions({
    memberships: [{ id: "mem-1", person_id: PASTOR_ID, role: "pastor" }],
    lifes: [{ leader_person_id: LIFE_LEADER_ID, co_leader_person_id: null }],
    approvedCaregivers: [{ person_id: LEONARDO_ID, status: "approved" }],
    people: [
      { id: PASTOR_ID, full_name: "Ana Pastora", situation: "member" },
      { id: LIFE_LEADER_ID, full_name: "Carlos Life", situation: "member" },
      { id: LEONARDO_ID, full_name: "Leonardo Casagrande", situation: "member" },
    ],
  });

  assert.strictEqual(options.length, 3);
  assert.strictEqual(optionByPersonId.get(LIFE_LEADER_ID)?.role, "life_leader");
  assert.strictEqual(optionByPersonId.get(LIFE_LEADER_ID)?.membershipId, LIFE_LEADER_ID);
  assert.strictEqual(getDisciplerRoleLabel("life_leader"), "Líder de Life");
  assert.strictEqual(optionByPersonId.get(LEONARDO_ID)?.role, "caregiver");
  assert.strictEqual(getDisciplerRoleLabel("caregiver"), "Cuidador Aprovado");
});

test("7. Migration SQL 202611210005 & Layout Perfil 360°: seed journey_responsible_changed e contenção de overflow", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210005_fix_journey_responsible_event_type.sql",
  );
  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.ok(sql.includes("journey_responsible_changed"));
  assert.ok(sql.includes("FROM public.churches"));
  assert.ok(sql.includes("ON CONFLICT (church_id, internal_key)"));
  assert.ok(sql.includes("public.assign_journey_responsible"));
  assert.ok(sql.includes("public.lifes"));
  assert.ok(sql.includes("public.caregiver_profiles"));
  assert.ok(sql.includes("SET search_path = public, pg_temp"));
  assert.ok(sql.includes("REVOKE EXECUTE"));

  const shellCode = fs.readFileSync(
    path.join(process.cwd(), "src", "components", "layout", "AuthenticatedShell.tsx"),
    "utf8",
  );
  assert.ok(shellCode.includes("min-w-0 flex-1 overflow-x-hidden"));

  const quickActionsCode = fs.readFileSync(
    path.join(process.cwd(), "src", "app", "pessoas", "[id]", "PersonQuickActions.tsx"),
    "utf8",
  );
  assert.ok(!quickActionsCode.includes("bottom-5 left-5"));
  assert.ok(!quickActionsCode.includes("bottom-14 right-4"));
  assert.ok(!quickActionsCode.includes("fixed "));

  const personPageCode = fs.readFileSync(
    path.join(process.cwd(), "src", "app", "pessoas", "[id]", "page.tsx"),
    "utf8",
  );
  assert.ok(personPageCode.includes("+ Novo próximo passo"));
  assert.ok(personPageCode.includes("Central Pastoral"));
  assert.ok(personPageCode.includes("overflow-x-auto"));
});

test("8. Limpeza visual (#F8FAFC / #FFFFFF) e seed idempotente Paz Church Mogi das Cruzes", () => {
  const cleanFiles = [
    path.join("src", "components", "layout", "AuthenticatedShell.tsx"),
    path.join("src", "app", "pessoas", "[id]", "page.tsx"),
    path.join("src", "app", "visitantes", "page.tsx"),
    path.join("src", "app", "discipulado", "page.tsx"),
    path.join("src", "app", "cuidados", "page.tsx"),
    path.join("src", "app", "painel", "page.tsx"),
  ];

  for (const relPath of cleanFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
    assert.ok(!content.includes("#F6F2E9"), `${relPath} nao deve conter #F6F2E9`);
    assert.ok(!content.includes("#FFFCF7"), `${relPath} nao deve conter #FFFCF7`);
    assert.ok(content.includes("#F8FAFC"), `${relPath} deve usar fundo claro #F8FAFC`);
  }

  const seedSqlPath = path.join(
    process.cwd(),
    "supabase",
    "proposed_migrations",
    "202611210006_seed_paz_church_mogi_das_cruzes.sql",
  );
  const rollbackSqlPath = path.join(
    process.cwd(),
    "supabase",
    "rollback",
    "202611210006_seed_paz_church_mogi_das_cruzes_rollback.sql",
  );
  assert.ok(fs.existsSync(seedSqlPath), "Seed 202611210006 deve existir");
  assert.ok(fs.existsSync(rollbackSqlPath), "Rollback 202611210006 deve existir");

  const seedSql = fs.readFileSync(seedSqlPath, "utf8");
  assert.ok(seedSql.includes("paz-church-mogi-das-cruzes"));
  assert.ok(seedSql.includes("Paz Church Mogi das Cruzes"));
  assert.ok(seedSql.includes("public.church_memberships"));
  assert.ok(seedSql.includes("public.ministries"));
  assert.ok(seedSql.includes("public.lifes"));
  assert.ok(!seedSql.includes("'discipleship'"), "journey_event_types.category nao aceita 'discipleship'");
  assert.ok(!seedSql.includes("'assessments'"), "journey_event_types.category nao aceita 'assessments'");
  assert.ok(seedSql.includes("'relationship'"));
  for (const ministryName of [
    "Atmosfera",
    "Paz Kids",
    "Amor em Ação",
    "Paz Prayer",
    "Balcão de Informações",
    "Louvor e Adoração (Paz Music)",
    "Mídia e Comunicação",
    "Técnica / Produção",
    "DIFLEN",
    "DIFLEN Start",
    "PAZ Woman",
    "C2B (Connect to Business)",
    "Consolidação / Integração",
  ]) {
    assert.ok(seedSql.includes(`'${ministryName}'`), `Ministerio ausente: ${ministryName}`);
  }
  for (const lifeName of ["Start + Diflen", "Brisas", "Vila Oliveira", "Talmidim"]) {
    assert.ok(seedSql.includes(`'${lifeName}'`), `Life Group ausente: ${lifeName}`);
  }
});
