import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import { createPerson } from "@/app/pessoas/actions";
import { upsertCaregiverProfileAction } from "@/app/cuidados/actions";
import {
  applyJourneyModelTemplateFallback,
  createChurchJourneyMilestoneFallback,
} from "@/lib/journey/journey-admin-fallback";

const CHURCH_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PERSON_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MODEL_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function makeContext(
  role: "owner" | "administrator" | "pastor" | "leader" = "owner",
): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      authUserId: USER_ID,
      churchId: CHURCH_ID,
      role,
      membershipId: "mem-kadosh-1",
      personId: null,
      displayName: "Pastor Kadosh",
    },
  };
}

test("Kadosh #1: rota /pessoas/nova existe, segue identidade visual limpa e createPerson persiste cidade/UF", async () => {
  const newPersonPage = fs.readFileSync(
    path.join(process.cwd(), "src/app/pessoas/nova/page.tsx"),
    "utf8",
  );
  const newPersonClient = fs.readFileSync(
    path.join(process.cwd(), "src/app/pessoas/nova/NewPersonFormClient.tsx"),
    "utf8",
  );
  const painelPage = fs.readFileSync(
    path.join(process.cwd(), "src/app/painel/page.tsx"),
    "utf8",
  );

  assert.match(painelPage, /href="\/pessoas\/nova"/);
  assert.match(newPersonPage, /NewPersonFormClient/);
  assert.doesNotMatch(newPersonClient, /#F6F2E9|#FFFCF7/i);

  let insertedPersonPayload: Record<string, unknown> | null = null;
  const mockSupabase = {
    from: (table: string) => ({
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          insertedPersonPayload = payload;
        }
        return {
          select: () => ({
            single: async () => ({
              data: { id: PERSON_ID, full_name: "Ana Kadosh", situation: "member" },
              error: null,
            }),
          }),
        };
      },
    }),
  };

  const fd = new FormData();
  fd.set("full_name", "Ana Kadosh");
  fd.set("situation", "member");
  fd.set("city", "Mogi das Cruzes");
  fd.set("state", "sp");

  const res = await createPerson(fd, {
    supabaseClient: mockSupabase,
    adminClient: mockSupabase,
    contextResult: makeContext("owner"),
    revalidate: () => {},
  });

  assert.equal(res.error, undefined);
  assert.equal(res.person?.id, PERSON_ID);
  assert.equal(insertedPersonPayload?.city, "Mogi das Cruzes");
  assert.equal(insertedPersonPayload?.state, "SP");
  assert.equal(insertedPersonPayload?.church_id, CHURCH_ID);
});

test("Kadosh #2: upsertCaregiverProfileAction prioriza RPC autenticado e retorna mensagem acionável se faltar tabela", async () => {
  let rpcCalledOnAuthenticated = false;
  let adminRpcCalled = false;

  const authClientWithRpc = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      rpcCalledOnAuthenticated = true;
      assert.equal(fn, "upsert_caregiver_profile");
      assert.equal(params.p_church_id, CHURCH_ID);
      return { data: { success: true, caregiver_profile_id: "cg-new-1" }, error: null };
    },
  };

  const adminMock = {
    rpc: async () => {
      adminRpcCalled = true;
      return { data: null, error: null };
    },
  };

  const fd = new FormData();
  fd.set("person_id", PERSON_ID);
  fd.set("status", "approved");
  fd.set("max_care_load", "5");

  const okRes = await upsertCaregiverProfileAction(fd, {
    supabaseClient: authClientWithRpc,
    adminClient: adminMock,
    contextResult: makeContext("owner"),
    revalidate: () => {},
  });

  assert.equal(okRes.success, true);
  assert.equal(rpcCalledOnAuthenticated, true);
  assert.equal(adminRpcCalled, false);

  // Cenário sem migration 202611210002 no banco -> mensagem clara de schema ausente
  const missingTableClient = {
    rpc: async () => ({
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function public.upsert_caregiver_profile in the schema cache",
      },
    }),
    from: (table: string) => {
      if (table === "people") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: PERSON_ID }, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: null,
                error: {
                  code: "42P01",
                  message: 'relation "public.caregiver_profiles" does not exist',
                },
              }),
            }),
          }),
        }),
      };
    },
  };

  const missingRes = await upsertCaregiverProfileAction(fd, {
    supabaseClient: missingTableClient,
    adminClient: missingTableClient,
    contextResult: makeContext("owner"),
    revalidate: () => {},
  });

  assert.ok(missingRes.error);
  assert.match(missingRes.error, /caregiver_profiles.*ainda não foi criada/i);
  assert.match(missingRes.error, /SQL Editor do Supabase/i);
});

test("Kadosh #3 e #4: fallback cria journey_models automaticamente para igreja nova, respeita nomenclatura e bloqueia Teste de Dons duplicado", async () => {
  const insertedModels: Array<Record<string, unknown>> = [];
  let insertedMilestones: Array<Record<string, unknown>> = [];
  let updatedSmallGroupTerm: string | null = null;

  const newChurchDb = {
    from: (table: string) => {
      if (table === "journey_models") {
        const makeChain = () => ({
          select: () => makeChain(),
          eq: () => makeChain(),
          order: () => makeChain(),
          limit: () => ({
            maybeSingle: async () => ({
              data: insertedModels[0] ?? null,
              error: null,
            }),
          }),
          update: () => ({
            eq: async () => ({ data: null, error: null }),
          }),
          insert: (payload: Record<string, unknown>) => {
            const row = { id: MODEL_ID, version: 1, ...payload };
            insertedModels.push(row);
            return {
              select: () => ({
                single: async () => ({ data: row, error: null }),
              }),
            };
          },
        });
        return makeChain();
      }

      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { small_group_term: updatedSmallGroupTerm ?? "Célula" },
                error: null,
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: async () => {
              if (typeof payload.small_group_term === "string") {
                updatedSmallGroupTerm = payload.small_group_term;
              }
              return { data: null, error: null };
            },
          }),
        };
      }

      if (table === "journey_milestones") {
        const selectChain = () => ({
          eq: () => selectChain(),
          order: async () => ({ data: insertedMilestones, error: null }),
        });
        return {
          select: () => selectChain(),
          insert: (rows: Record<string, unknown> | Array<Record<string, unknown>>) => {
            const arr = Array.isArray(rows) ? rows : [rows];
            const mapped = arr.map((r, idx) => ({
              id: `ms-${insertedMilestones.length + idx + 1}`,
              ...r,
            }));
            insertedMilestones.push(...mapped);
            return {
              select: async () => ({ data: mapped, error: null }),
              single: async () => ({ data: mapped[0], error: null }),
            };
          },
          update: () => ({
            eq: async () => ({ data: null, error: null }),
          }),
        };
      }

      if (table === "person_journeys" || table === "person_journey_milestones") {
        const emptyChain: any = {
          select: () => emptyChain,
          eq: () => emptyChain,
          in: () => emptyChain,
          then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
        };
        return emptyChain;
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };

  // Aplica Padrão Nacional numa igreja que começou com zero journey_models e zero etapas
  const applyRes = await applyJourneyModelTemplateFallback(
    newChurchDb,
    CHURCH_ID,
    "padrao_nacional",
  );
  assert.equal(applyRes.success, true);
  assert.equal(insertedModels.length, 1);
  assert.ok(insertedMilestones.length >= 8);

  // Nomenclatura "Célula" preservada e zero "Life" hardcoded em padrao_nacional
  const integrated = insertedMilestones.find((m) => m.internal_key === "integrado_life");
  assert.equal(integrated?.display_name, "Integração em Célula");
  assert.equal(
    insertedMilestones.some((m) => String(m.display_name).includes("Life")),
    false,
  );

  // Criar nova etapa complementar via fallback funciona
  const extraRes = await createChurchJourneyMilestoneFallback(newChurchDb, CHURCH_ID, {
    displayName: "Formação de Líderes",
    isRequired: false,
    internalKey: "formacao_lideres",
  });
  assert.equal(extraRes.success, true);

  // P0: tentar adicionar segundo Teste de Dons falha
  const dupGifts = await createChurchJourneyMilestoneFallback(newChurchDb, CHURCH_ID, {
    displayName: "Novo Teste de Dons",
    internalKey: "spiritual_gifts_test",
    completionType: "spiritual_gifts_test",
  });
  assert.equal(dupGifts.success, false);
});

test("Kadosh #3 e #4 UI/Page: sugestões rápidas essenciais + complementares e leitura unificada em /admin/jornada", () => {
  const adminPage = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/jornada/page.tsx"),
    "utf8",
  );
  const clientSource = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/jornada/JourneyManagementClient.tsx"),
    "utf8",
  );

  assert.match(adminPage, /getChurchActiveJourneyModel/);
  assert.match(adminPage, /getChurchJourneyMilestones/);
  assert.doesNotMatch(adminPage, /\b(leader|member)\b/i);

  assert.match(clientSource, /Primeiro Contato \/ Acolhimento/);
  assert.match(clientSource, /Formação de Líderes/);
  assert.match(clientSource, /Multiplicação/);
  assert.match(clientSource, /Sugestões de Etapas Complementares e Faltantes/);
  assert.doesNotMatch(clientSource, /Excluir Etapa/);
});

test("Kadosh #5: pacote SQL consolidado inclui tabelas e RPCs pendentes, recarrega schema e exclui seeds de Staging", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase/manual_scripts/apply_pending_structural_migrations.sql",
  );
  assert.equal(fs.existsSync(sqlPath), true);

  const sql = fs.readFileSync(sqlPath, "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.ministry_scales/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.caregiver_profiles/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.person_photo_intents/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.apply_journey_model_template/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.create_church_journey_milestone/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.complete_next_step_with_optional_milestone/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION "public"\."link_church_membership_person"/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION "public"\."review_journey_milestone_completion"/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION "public"\."create_manual_next_step_v2"/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION "public"\."sync_spiritual_gifts_journey_milestone"/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.set_life_leader/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.create_person_and_add_to_life/i);
  assert.match(sql, /NOTIFY pgrst,\s*'reload schema'/i);

  const topLevelBegins = sql.match(/^\s*BEGIN\s*;\s*$/gim) ?? [];
  const topLevelCommits = sql.match(/^\s*COMMIT\s*;\s*$/gim) ?? [];
  assert.equal(topLevelBegins.length, 1, "Deve haver exatamente 1 BEGIN; externo no script consolidado");
  assert.equal(topLevelCommits.length, 1, "Deve haver exatamente 1 COMMIT; externo no script consolidado");

  for (const forbidden of [
    "202610240002",
    "202610260001",
    "202610270005",
    "202611210006",
    "202611210010",
    "202611210012",
    "202611210013",
    "202611210015",
  ]) {
    assert.equal(sql.includes(forbidden), false, `Seed proibida encontrada: ${forbidden}`);
  }
});

function normalizePgArgTypes(rawArgs: string, isDeclaration: boolean): string {
  const cleaned = rawArgs.replace(/--[^\r\n]*/g, " ").replace(/"/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of cleaned) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  return parts
    .map((part) => {
      const noDefault = part.replace(/\s+DEFAULT\s+.*$/i, "").trim();
      const noMode = noDefault.replace(/^(IN|OUT|INOUT|VARIADIC)\s+/i, "").trim();
      const tokens = noMode.split(/\s+/);
      if (isDeclaration) {
        return tokens.slice(1).join(" ").toLowerCase();
      }
      if (
        tokens.length >= 2 &&
        !/^(timestamp|double\s+precision|character\s+varying)/i.test(noMode)
      ) {
        return tokens.slice(1).join(" ").toLowerCase();
      }
      return noMode.toLowerCase();
    })
    .join(", ");
}

test("Kadosh #6: 202610240001 protege confirm_profile_photo(4 args) e todas as assinaturas REVOKE/GRANT/ALTER existem no bundle", () => {
  const photoMig = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase/proposed_migrations/202610240001_photo_self_service_and_hmac_sync.sql",
    ),
    "utf8",
  );
  assert.match(photoMig, /CREATE TABLE IF NOT EXISTS public\.person_photo_intents/i);
  assert.match(photoMig, /CREATE OR REPLACE FUNCTION public\.expire_pending_photo_intents/i);
  assert.match(photoMig, /to_regprocedure\('public\.confirm_profile_photo\(uuid,uuid,text,text\)'\)/i);
  assert.doesNotMatch(
    photoMig,
    /^\s*(?:REVOKE|GRANT)\s+[^\n]*public\.confirm_profile_photo\(\s*uuid\s*,\s*uuid\s*,\s*text\s*,\s*text\s*\)/im,
  );

  const bundleSql = fs.readFileSync(
    path.join(process.cwd(), "supabase/manual_scripts/apply_pending_structural_migrations.sql"),
    "utf8",
  );

  const definedSignatures = new Set<string>();
  const defRegex = /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+([\w."]+)\s*\(([\s\S]*?)\)\s*RETURNS/gi;
  let defMatch: RegExpExecArray | null;
  while ((defMatch = defRegex.exec(bundleSql)) !== null) {
    let fn = defMatch[1].replace(/"/g, "").trim().toLowerCase();
    if (!fn.includes(".")) fn = `public.${fn}`;
    const argsSig = normalizePgArgTypes(defMatch[2], true);
    definedSignatures.add(`${fn}(${argsSig})`);
  }

  const grantRegex = /^\s*(?:REVOKE|GRANT|ALTER)\s+.*?FUNCTION\s+([\w."]+)\s*\(([^)\r\n]*)\)/gim;
  let grantMatch: RegExpExecArray | null;
  const missing: string[] = [];
  while ((grantMatch = grantRegex.exec(bundleSql)) !== null) {
    let fn = grantMatch[1].replace(/"/g, "").trim().toLowerCase();
    if (!fn.includes(".")) fn = `public.${fn}`;
    const argsSig = normalizePgArgTypes(grantMatch[2], false);
    const fullSig = `${fn}(${argsSig})`;
    if (!definedSignatures.has(fullSig)) {
      missing.push(fullSig);
    }
  }

  assert.deepEqual(missing, [], `Assinaturas sem definição prévia no bundle: ${missing.join(", ")}`);

  // Verifica ausência de delimitador "$" malformado em blocos PL/pgSQL (ex.: DO $ ou END $;)
  assert.doesNotMatch(
    bundleSql,
    /\b(?:DO|AS|END)\s+\$(?!\$|[A-Za-z_][A-Za-z0-9_]*\$)/i,
    "Delimitador dollar-quote malformado encontrado no SQL consolidado",
  );

  // Scanner léxico PostgreSQL garantindo que todos os blocos $tag$ / $$ abrem e fecham em pares balanceados
  let activeDollarTag: string | null = null;
  let inSingleQuote = false;
  let inLineComment = false;
  let blockCommentDepth = 0;

  for (let i = 0; i < bundleSql.length; i += 1) {
    const ch = bundleSql[i];
    const next = bundleSql[i + 1] ?? "";

    if (activeDollarTag !== null) {
      if (bundleSql.startsWith(activeDollarTag, i)) {
        i += activeDollarTag.length - 1;
        activeDollarTag = null;
      }
      continue;
    }

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === "/" && next === "*") {
        blockCommentDepth += 1;
        i += 1;
      } else if (ch === "*" && next === "/") {
        blockCommentDepth -= 1;
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      blockCommentDepth = 1;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      continue;
    }

    if (ch === "$") {
      const rest = bundleSql.slice(i);
      const tagMatch = rest.match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      assert.ok(tagMatch, `Símbolo "$" isolado fora de literal SQL na posição ${i}`);
      activeDollarTag = tagMatch[0];
      i += tagMatch[0].length - 1;
    }
  }

  assert.equal(activeDollarTag, null, `Bloco dollar-quote não fechado: ${activeDollarTag}`);
  assert.equal(inSingleQuote, false, "Literal com aspas simples não fechado no SQL consolidado");
  assert.equal(blockCommentDepth, 0, "Comentário de bloco /* */ não fechado no SQL consolidado");
});
