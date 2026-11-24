import test from "node:test";
import assert from "node:assert/strict";
import {
  addLifeMemberAction,
  removeLifeMemberAction,
  setLifeLeaderAction,
  setLifeAuxiliaryAction,
  updateLifeMemberRoleAction,
  createPersonAndAddToLifeAction,
} from "../src/app/lifes/actions";

const TEST_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332";
const OTHER_CHURCH_ID = "99999999-9999-4999-9999-999999999999";
const VALID_LIFE_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_LIFE_ID = "22222222-2222-4222-8222-222222222222";
const VALID_PERSON_ID_1 = "33333333-3333-4333-8333-333333333333";
const VALID_PERSON_ID_2 = "44444444-4444-4444-8444-444444444444";
const VALID_PERSON_ID_3 = "55555555-5555-4555-8555-555555555554";
const ARCHIVED_PERSON_ID = "55555555-5555-4555-8555-555555555555";
const LEADER_PERSON_ID = "66666666-6666-4666-8666-666666666666";
const OTHER_LEADER_PERSON_ID = "77777777-7777-4777-8777-777777777777";
const MEMBER_RECORD_ID = "88888888-8888-4888-8888-888888888888";
const LEADER_MEMBER_UUID = "77777777-7777-4777-8777-777777777777";

function createMockSupabase(overrides?: {
  lifeData?: any;
  peopleData?: Record<string, any>;
  memberData?: any;
  insertError?: any;
  deleteError?: any;
  updateError?: any;
  rpcError?: any;
  rpcResponse?: any;
}) {
  const insertedRows: Record<string, any[]> = {
    lifes: [],
    life_members: [],
  };
  const deletedCalls: Array<{ table: string; id: string }> = [];
  const updatedCalls: Array<{ table: string; payload: any; filters: Record<string, any> }> = [];
  const rpcCalls: Array<{ fn: string; params: any }> = [];

  const client = {
    insertedRows,
    deletedCalls,
    updatedCalls,
    rpcCalls,
    rpc: async (fn: string, params: any) => {
      rpcCalls.push({ fn, params });
      if (overrides?.rpcError) {
        return { data: null, error: overrides.rpcError };
      }
      if (overrides?.rpcResponse) {
        return { data: overrides.rpcResponse, error: null };
      }
      if (fn === "set_life_leader") {
        if (params.p_leader_person_id === ARCHIVED_PERSON_ID) {
          return { data: null, error: { message: "A pessoa selecionada está arquivada e não pode ser definida como líder." } };
        }
        if (params.p_church_id !== TEST_CHURCH_ID) {
          return { data: null, error: { message: "Pequeno Grupo não encontrado nesta congregação." } };
        }
        return {
          data: {
            success: true,
            life_id: params.p_life_id,
            leader_person_id: params.p_leader_person_id,
            previous_leader_person_id: LEADER_PERSON_ID,
          },
          error: null,
        };
      }
      if (fn === "set_life_auxiliary") {
        if (params.p_person_id === LEADER_PERSON_ID) {
          return { data: null, error: { message: "Esta pessoa já é o líder principal deste Pequeno Grupo." } };
        }
        if (params.p_person_id === ARCHIVED_PERSON_ID) {
          return { data: null, error: { message: "A pessoa selecionada está arquivada e não pode ser definida como auxiliar." } };
        }
        if (params.p_church_id !== TEST_CHURCH_ID) {
          return { data: null, error: { message: "Pequeno Grupo não encontrado nesta congregação." } };
        }
        return {
          data: {
            success: true,
            life_id: params.p_life_id,
            co_leader_person_id: params.p_person_id,
          },
          error: null,
        };
      }
      if (fn === "update_life_member_role") {
        if (params.p_member_id === LEADER_MEMBER_UUID) {
          return { data: null, error: { message: "O líder principal não pode ter sua função alterada diretamente. Substitua a liderança do grupo primeiro." } };
        }
        if (params.p_church_id !== TEST_CHURCH_ID) {
          return { data: null, error: { message: "Pequeno Grupo não encontrado nesta congregação." } };
        }
        return {
          data: {
            success: true,
            life_id: params.p_life_id,
            member_id: params.p_member_id,
            role: params.p_target_role,
          },
          error: null,
        };
      }
      if (fn === "create_person_and_add_to_life") {
        if (!params.p_full_name || !params.p_full_name.trim()) {
          return { data: null, error: { message: "Informe o nome completo da pessoa." } };
        }
        if (params.p_church_id !== TEST_CHURCH_ID) {
          return { data: null, error: { message: "Pequeno Grupo não encontrado nesta congregação." } };
        }
        if (params.p_email === "repetido@igreja.com") {
          return {
            data: null,
            error: {
              code: "23505",
              message: 'Já existe uma pessoa cadastrada com o e-mail repetido@igreja.com nesta congregação. Localize-a na opção "Pessoa Existente".',
            },
          };
        }
        if (params.p_performed_by === "user-other-leader") {
          return {
            data: null,
            error: {
              code: "42501",
              message: "Você só pode cadastrar e adicionar pessoas aos seus próprios pequenos grupos.",
            },
          };
        }
        if (params.p_performed_by === "user-member") {
          return {
            data: null,
            error: {
              code: "42501",
              message: "Permissão negada para cadastrar pessoas neste grupo.",
            },
          };
        }
        const isDoubleSubmission = params.p_full_name === "Submissão Repetida";
        return {
          data: {
            success: true,
            person_id: isDoubleSubmission ? "existing-person-double-id" : `person-${Date.now()}`,
            member_id: isDoubleSubmission ? "existing-member-double-id" : `member-${Date.now()}`,
            full_name: params.p_full_name,
            email: params.p_email ?? null,
            phone: params.p_phone ?? null,
            situation: params.p_situation ?? "active",
            role: params.p_role ?? "member",
            is_atomic: true,
            is_idempotent: isDoubleSubmission,
          },
          error: null,
        };
      }
      return { data: { success: true }, error: null };
    },
    from: (table: string) => {
      let selectedCols = "*";
      const filters: Record<string, any> = {};

      const chain: any = {
        select: (cols: string) => {
          selectedCols = cols;
          return chain;
        },
        eq: (col: string, val: any) => {
          filters[col] = val;
          return chain;
        },
        maybeSingle: async () => {
          if (table === "lifes") {
            if (overrides?.lifeData !== undefined) {
              return { data: overrides.lifeData, error: null };
            }
            if (filters.id === VALID_LIFE_ID && filters.church_id === TEST_CHURCH_ID) {
              return {
                data: {
                  id: VALID_LIFE_ID,
                  church_id: TEST_CHURCH_ID,
                  leader_person_id: LEADER_PERSON_ID,
                  co_leader_person_id: null,
                },
                error: null,
              };
            }
            return { data: null, error: null };
          }

          if (table === "people") {
            const pId = filters.id;
            if (overrides?.peopleData && overrides.peopleData[pId] !== undefined) {
              return { data: overrides.peopleData[pId], error: null };
            }
            if (pId === VALID_PERSON_ID_1 && filters.church_id === TEST_CHURCH_ID) {
              return {
                data: {
                  id: VALID_PERSON_ID_1,
                  church_id: TEST_CHURCH_ID,
                  situation: "active",
                  full_name: "João Silva",
                },
                error: null,
              };
            }
            if (pId === VALID_PERSON_ID_2 && filters.church_id === TEST_CHURCH_ID) {
              return {
                data: {
                  id: VALID_PERSON_ID_2,
                  church_id: TEST_CHURCH_ID,
                  situation: "active",
                  full_name: "Maria Santos",
                },
                error: null,
              };
            }
            if (pId === VALID_PERSON_ID_3 && filters.church_id === TEST_CHURCH_ID) {
              return {
                data: {
                  id: VALID_PERSON_ID_3,
                  church_id: TEST_CHURCH_ID,
                  situation: "active",
                  full_name: "Carlos Ferreira",
                },
                error: null,
              };
            }
            if (pId === LEADER_PERSON_ID && filters.church_id === TEST_CHURCH_ID) {
              return {
                data: {
                  id: LEADER_PERSON_ID,
                  church_id: TEST_CHURCH_ID,
                  situation: "active",
                  full_name: "Líder Principal Atual",
                },
                error: null,
              };
            }
            if (pId === ARCHIVED_PERSON_ID && filters.church_id === TEST_CHURCH_ID) {
              return {
                data: {
                  id: ARCHIVED_PERSON_ID,
                  church_id: TEST_CHURCH_ID,
                  situation: "archived",
                  full_name: "Pessoa Arquivada",
                },
                error: null,
              };
            }
            return { data: null, error: null };
          }

          if (table === "life_members") {
            if (overrides?.memberData !== undefined) {
              return { data: overrides.memberData, error: null };
            }
            if (filters.id === MEMBER_RECORD_ID && filters.life_id === VALID_LIFE_ID) {
              return {
                data: {
                  id: MEMBER_RECORD_ID,
                  life_id: VALID_LIFE_ID,
                  person_id: VALID_PERSON_ID_1,
                  role: "member",
                },
                error: null,
              };
            }
            if (filters.person_id === VALID_PERSON_ID_1 && filters.life_id === VALID_LIFE_ID) {
              return {
                data: {
                  id: MEMBER_RECORD_ID,
                  life_id: VALID_LIFE_ID,
                  person_id: VALID_PERSON_ID_1,
                  role: "member",
                },
                error: null,
              };
            }
            if (filters.person_id === LEADER_PERSON_ID && filters.life_id === VALID_LIFE_ID) {
              return {
                data: {
                  id: LEADER_MEMBER_UUID,
                  life_id: VALID_LIFE_ID,
                  person_id: LEADER_PERSON_ID,
                  role: "leader",
                },
                error: null,
              };
            }
            return { data: null, error: null };
          }

          return { data: null, error: null };
        },
        insert: (payload: any) => {
          if (overrides?.insertError) {
            const errRes = { error: overrides.insertError, data: null };
            return Object.assign(Promise.resolve(errRes), {
              select: () => ({
                single: async () => errRes,
              }),
            });
          }
          insertedRows[table] = insertedRows[table] || [];
          insertedRows[table].push(payload);

          const generatedId = payload.id || `gen-${table}-${Date.now()}`;
          const rowData = { id: generatedId, ...payload };
          const successRes = { error: null, data: rowData };

          return Object.assign(Promise.resolve(successRes), {
            select: () => ({
              single: async () => successRes,
            }),
          });
        },
        update: (payload: any) => {
          const updateFilters: Record<string, any> = { ...filters };
          const updateChain: any = {
            eq: (col: string, val: any) => {
              updateFilters[col] = val;
              return updateChain;
            },
            then: (resolve: any) => {
              updatedCalls.push({ table, payload, filters: updateFilters });
              return resolve({ error: overrides?.updateError || null });
            },
          };
          return updateChain;
        },
        delete: () => {
          const deleteFilters: Record<string, any> = { ...filters };
          const deleteChain = {
            eq: (col: string, val: any) => {
              deleteFilters[col] = val;
              if (col === "id") {
                deletedCalls.push({ table, id: val });
              }
              return deleteChain;
            },
            then: (resolve: any) => resolve({ error: overrides?.deleteError || null }),
          };
          return deleteChain;
        },
      };

      return chain;
    },
  };

  return client;
}

test("Gestão de Participantes: 1. Inclusão com sucesso de pessoa cadastrada por administrador", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_1);
  formData.append("role", "member");

  const revalidatedPaths: string[] = [];
  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
    revalidate: (p: string) => revalidatedPaths.push(p),
  };

  const res = await addLifeMemberAction(formData, deps as any);

  assert.equal(res.success, true);
  assert.equal(mockDb.insertedRows.life_members.length, 1);
  assert.equal(mockDb.insertedRows.life_members[0].life_id, VALID_LIFE_ID);
  assert.equal(mockDb.insertedRows.life_members[0].person_id, VALID_PERSON_ID_1);
  assert.equal(mockDb.insertedRows.life_members[0].role, "member");
  assert.ok(revalidatedPaths.includes("/lifes"));
  assert.ok(revalidatedPaths.includes(`/lifes/${VALID_LIFE_ID}`));
});

test("Gestão de Participantes: 2. Inclusão em lote de múltiplos participantes", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_ids", VALID_PERSON_ID_1);
  formData.append("person_ids", VALID_PERSON_ID_2);
  formData.append("role", "member");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-pastor",
        role: "pastor",
        personId: "pastor-person",
        membershipId: "mem-2",
        displayName: "Pastor",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);

  assert.equal(res.success, true);
  assert.equal(res.count, 2);
  assert.equal(mockDb.insertedRows.life_members.length, 2);
});

test("Gestão de Participantes: 3. Rejeita UUID inválido de grupo", async () => {
  const formData = new FormData();
  formData.append("life_id", "invalido");
  formData.append("person_id", VALID_PERSON_ID_1);

  const res = await addLifeMemberAction(formData);
  assert.ok(res.error?.includes("Identificador de grupo inválido"));
});

test("Gestão de Participantes: 4. Rejeita quando nenhuma pessoa é selecionada", async () => {
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);

  const res = await addLifeMemberAction(formData);
  assert.ok(res.error?.includes("Selecione ao menos uma pessoa"));
});

test("Gestão de Participantes: 5. Bloqueio multi-tenant: Pequeno Grupo de outra igreja", async () => {
  const mockDb = createMockSupabase({ lifeData: null });
  const formData = new FormData();
  formData.append("life_id", OTHER_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);
  assert.ok(res.error?.includes("Pequeno grupo não encontrado"));
});

test("Gestão de Participantes: 6. Bloqueio multi-tenant: Pessoa de outra igreja não pode ser adicionada", async () => {
  const mockDb = createMockSupabase({
    peopleData: {
      [VALID_PERSON_ID_1]: null,
    },
  });
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);
  assert.ok(res.error?.includes("Pessoa não encontrada na igreja atual"));
});

test("Gestão de Participantes: 7. Bloqueio de pessoa arquivada", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", ARCHIVED_PERSON_ID);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);
  assert.ok(res.error?.includes("está arquivada"));
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Gestão de Participantes: 8. Bloqueio contra inclusão duplicada (Constraint 23505)", async () => {
  const mockDb = createMockSupabase({
    insertError: {
      code: "23505",
      message: "duplicate key value violates unique constraint",
    },
  });
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);
  assert.ok(res.error?.includes("já participa deste Pequeno Grupo"));
});

test("Gestão de Participantes: 9. RBAC: Líder autorizado pode adicionar participantes ao seu próprio grupo", async () => {
  const mockDb = createMockSupabase({
    lifeData: {
      id: VALID_LIFE_ID,
      church_id: TEST_CHURCH_ID,
      leader_person_id: LEADER_PERSON_ID,
      co_leader_person_id: null,
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-leader",
        role: "leader",
        personId: LEADER_PERSON_ID,
        membershipId: "mem-leader",
        displayName: "Líder",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal(mockDb.insertedRows.life_members.length, 1);
});

test("Gestão de Participantes: 10. RBAC: Líder sem responsabilidade sobre o grupo é bloqueado", async () => {
  const mockDb = createMockSupabase({
    lifeData: {
      id: VALID_LIFE_ID,
      church_id: TEST_CHURCH_ID,
      leader_person_id: LEADER_PERSON_ID,
      co_leader_person_id: null,
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-other-leader",
        role: "leader",
        personId: OTHER_LEADER_PERSON_ID,
        membershipId: "mem-other-leader",
        displayName: "Outro Líder",
      },
    },
  };

  const res = await addLifeMemberAction(formData, deps as any);
  assert.ok(res.error?.includes("Você só pode gerenciar os participantes dos seus próprios pequenos grupos"));
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Gestão de Participantes: 11. Remoção segura de participante com sucesso", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("member_id", MEMBER_RECORD_ID);

  const revalidatedPaths: string[] = [];
  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
    revalidate: (p: string) => revalidatedPaths.push(p),
  };

  const res = await removeLifeMemberAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal(mockDb.deletedCalls.length, 1);
  assert.equal(mockDb.deletedCalls[0].table, "life_members");
  assert.equal(mockDb.deletedCalls[0].id, MEMBER_RECORD_ID);
  assert.ok(revalidatedPaths.includes(`/lifes/${VALID_LIFE_ID}`));
});

test("Gestão de Participantes: 12. Proteção: Líder principal não pode ser removido como participante comum", async () => {
  const mockDb = createMockSupabase({
    lifeData: {
      id: VALID_LIFE_ID,
      church_id: TEST_CHURCH_ID,
      leader_person_id: LEADER_PERSON_ID,
      co_leader_person_id: null,
    },
    memberData: {
      id: LEADER_MEMBER_UUID,
      life_id: VALID_LIFE_ID,
      person_id: LEADER_PERSON_ID,
      role: "leader",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("member_id", LEADER_MEMBER_UUID);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await removeLifeMemberAction(formData, deps as any);
  assert.ok(res.error?.includes("O líder responsável não pode ser removido como participante comum"));
  assert.equal(mockDb.deletedCalls.length, 0);
});

test("Gestão de Participantes: 13. Salvaguarda: tabela public.people NUNCA é tocada", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("member_id", MEMBER_RECORD_ID);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  await removeLifeMemberAction(formData, deps as any);

  const peopleDeletions = mockDb.deletedCalls.filter((c) => c.table === "people");
  assert.equal(peopleDeletions.length, 0);
});

test("Liderança e Auxiliares: 14. setLifeLeaderAction define líder para pessoa ainda não vinculada atomicamente via RPC", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("leader_person_id", VALID_PERSON_ID_2); // Maria Santos ainda não estava no grupo

  const revalidatedPaths: string[] = [];
  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-owner",
        role: "owner",
        personId: "owner-person",
        membershipId: "mem-owner",
        displayName: "Proprietário",
      },
    },
    revalidate: (p: string) => revalidatedPaths.push(p),
  };

  const res = await setLifeLeaderAction(formData, deps as any);

  assert.equal(res.success, true);
  assert.equal((res as any).isAtomicTransaction, true);
  assert.equal(res.leaderPersonId, VALID_PERSON_ID_2);

  // Invocou a procedure atômica set_life_leader
  const rpcCall = mockDb.rpcCalls.find((c) => c.fn === "set_life_leader");
  assert.ok(rpcCall);
  assert.equal(rpcCall.params.p_life_id, VALID_LIFE_ID);
  assert.equal(rpcCall.params.p_leader_person_id, VALID_PERSON_ID_2);
  assert.equal(rpcCall.params.p_church_id, TEST_CHURCH_ID);
  assert.equal(rpcCall.params.p_performed_by, "user-owner");

  // Zero escritas diretas REST (garantia atômica)
  assert.equal(mockDb.updatedCalls.length, 0);
  assert.equal(mockDb.insertedRows.lifes.length, 0);
  assert.equal(mockDb.insertedRows.life_members.length, 0);
  assert.ok(revalidatedPaths.includes(`/lifes/${VALID_LIFE_ID}`));
});

test("Liderança e Auxiliares: 15. setLifeLeaderAction bloqueia tentativa por líder comum (RBAC)", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("leader_person_id", VALID_PERSON_ID_2);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-leader",
        role: "leader",
        personId: LEADER_PERSON_ID,
        membershipId: "mem-leader",
        displayName: "Líder",
      },
    },
  };

  const res = await setLifeLeaderAction(formData, deps as any);
  assert.ok(res.error?.includes("Apenas administradores e pastores podem definir ou substituir o líder principal"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Liderança e Auxiliares: 16. setLifeLeaderAction bloqueia pessoa arquivada", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("leader_person_id", ARCHIVED_PERSON_ID);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await setLifeLeaderAction(formData, deps as any);
  assert.ok(res.error?.includes("está arquivada"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Liderança e Auxiliares: 17. setLifeAuxiliaryAction vincula Auxiliar atomicamente via RPC", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_2); // Maria Santos como Auxiliar

  const revalidatedPaths: string[] = [];
  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
    revalidate: (p: string) => revalidatedPaths.push(p),
  };

  const res = await setLifeAuxiliaryAction(formData, deps as any);

  assert.equal(res.success, true);
  assert.equal((res as any).isAtomicTransaction, true);
  assert.equal(res.personId, VALID_PERSON_ID_2);

  // Invocou RPC set_life_auxiliary
  const rpcAux = mockDb.rpcCalls.find((c) => c.fn === "set_life_auxiliary");
  assert.ok(rpcAux);
  assert.equal(rpcAux.params.p_life_id, VALID_LIFE_ID);
  assert.equal(rpcAux.params.p_person_id, VALID_PERSON_ID_2);
  assert.equal(rpcAux.params.p_church_id, TEST_CHURCH_ID);

  // Zero escritas REST diretas
  assert.equal(mockDb.updatedCalls.length, 0);
  assert.equal(mockDb.insertedRows.life_members.length, 0);
  assert.ok(revalidatedPaths.includes(`/lifes/${VALID_LIFE_ID}`));
});

test("Liderança e Auxiliares: 18. setLifeAuxiliaryAction impede líder principal de ser seu próprio auxiliar", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", LEADER_PERSON_ID); // O próprio líder

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await setLifeAuxiliaryAction(formData, deps as any);
  assert.ok(res.error?.includes("Esta pessoa já é o líder principal deste Pequeno Grupo"));
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Liderança e Auxiliares: 19. updateLifeMemberRoleAction altera função atomicamente via RPC", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("member_id", MEMBER_RECORD_ID);
  formData.append("role", "host"); // Promove para Anfitrião

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await updateLifeMemberRoleAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal((res as any).isAtomicTransaction, true);
  assert.equal(res.role, "host");

  // Invocou RPC update_life_member_role
  const rpcRole = mockDb.rpcCalls.find((c) => c.fn === "update_life_member_role");
  assert.ok(rpcRole);
  assert.equal(rpcRole.params.p_life_id, VALID_LIFE_ID);
  assert.equal(rpcRole.params.p_member_id, MEMBER_RECORD_ID);
  assert.equal(rpcRole.params.p_target_role, "host");

  // Zero escritas REST diretas
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Liderança e Auxiliares: 20. updateLifeMemberRoleAction bloqueia alteração direta do líder titular", async () => {
  const mockDb = createMockSupabase({
    memberData: {
      id: LEADER_MEMBER_UUID,
      life_id: VALID_LIFE_ID,
      person_id: LEADER_PERSON_ID,
      role: "leader",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("member_id", LEADER_MEMBER_UUID);
  formData.append("role", "member");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await updateLifeMemberRoleAction(formData, deps as any);
  assert.ok(res.error?.includes("O líder principal não pode ter sua função alterada diretamente"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Liderança e Auxiliares: 21. setLifeLeaderAction delega atomicamente para RPC set_life_leader quando instalada", async () => {
  let rpcCalledWith: any = null;
  const mockDb = {
    rpc: async (fn: string, params: any) => {
      rpcCalledWith = { fn, params };
      return {
        data: {
          success: true,
          life_id: params.p_life_id,
          leader_person_id: params.p_leader_person_id,
          previous_leader_person_id: LEADER_PERSON_ID,
        },
        error: null,
      };
    },
  };

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("leader_person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await setLifeLeaderAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal((res as any).isAtomicTransaction, true);
  assert.equal(rpcCalledWith.fn, "set_life_leader");
  assert.equal(rpcCalledWith.params.p_life_id, VALID_LIFE_ID);
  assert.equal(rpcCalledWith.params.p_leader_person_id, VALID_PERSON_ID_1);
});

test("Liderança e Auxiliares: 22. Erro amigável quando RPC de liderança não está disponível no servidor", async () => {
  const mockDb = createMockSupabase({
    rpcError: {
      code: "42883",
      message: "function set_life_leader(p_church_id, ...) does not exist",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("leader_person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await setLifeLeaderAction(formData, deps as any);
  assert.ok(res.error?.includes("A operação de liderança está temporariamente indisponível no servidor"));
  assert.equal(mockDb.updatedCalls.length, 0);
  assert.equal(mockDb.insertedRows.lifes.length, 0);
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Liderança e Auxiliares: 23. Erro amigável quando RPC de auxiliar não está disponível no servidor", async () => {
  const mockDb = createMockSupabase({
    rpcError: {
      code: "PGRST202",
      message: "Could not find function set_life_auxiliary in the schema cache",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("person_id", VALID_PERSON_ID_2);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await setLifeAuxiliaryAction(formData, deps as any);
  assert.ok(res.error?.includes("A operação de auxiliar está temporariamente indisponível no servidor"));
  assert.equal(mockDb.updatedCalls.length, 0);
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Liderança e Auxiliares: 24. Erro amigável quando RPC de função de membro não está disponível no servidor", async () => {
  const mockDb = createMockSupabase({
    rpcError: {
      code: "42883",
      message: "function update_life_member_role does not exist",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("member_id", MEMBER_RECORD_ID);
  formData.append("role", "host");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await updateLifeMemberRoleAction(formData, deps as any);
  assert.ok(res.error?.includes("A alteração de função está temporariamente indisponível no servidor"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Liderança e Auxiliares: 25. Validação multi-tenant no PostgreSQL rejeita grupo de outra congregação via RPC", async () => {
  const mockDb = createMockSupabase();

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("leader_person_id", VALID_PERSON_ID_1);

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: OTHER_CHURCH_ID, // Outra igreja
        authUserId: "user-admin-other",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await setLifeLeaderAction(formData, deps as any);
  assert.ok(res.error?.includes("Pequeno Grupo não encontrado nesta congregação"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 26. createPersonAndAddToLifeAction cria nova pessoa e vincula atomicamente via RPC", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Lucas Evangelista");
  formData.append("preferred_name", "Lucas");
  formData.append("email", "lucas@exemplo.com");
  formData.append("phone", "(11) 98888-7777");
  formData.append("situation", "visitor");
  formData.append("role", "member");

  const revalidatedPaths: string[] = [];
  const deps = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
    revalidate: (p: string) => revalidatedPaths.push(p),
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal((res as any).isAtomicTransaction, true);
  assert.equal(res.person?.full_name, "Lucas Evangelista");
  assert.equal(res.role, "member");

  // Invocou a procedure atômica create_person_and_add_to_life
  const rpcCall = mockDb.rpcCalls.find((c) => c.fn === "create_person_and_add_to_life");
  assert.ok(rpcCall, "Deve invocar RPC create_person_and_add_to_life");
  assert.equal(rpcCall.params.p_life_id, VALID_LIFE_ID);
  assert.equal(rpcCall.params.p_church_id, TEST_CHURCH_ID);
  assert.equal(rpcCall.params.p_full_name, "Lucas Evangelista");
  assert.equal(rpcCall.params.p_email, "lucas@exemplo.com");
  assert.equal(rpcCall.params.p_situation, "visitor");
  assert.equal(rpcCall.params.p_role, "member");

  // ZERO escritas REST diretas (garantia atômica)
  assert.equal(mockDb.updatedCalls.length, 0);

  // Revalidou páginas
  assert.ok(revalidatedPaths.includes(`/lifes/${VALID_LIFE_ID}`));
  assert.ok(revalidatedPaths.includes("/pessoas"));
});

test("Cadastro de Pessoas no Life: 27. createPersonAndAddToLifeAction vincula como Auxiliar (co_leader) via RPC", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Barnabé Consolador");
  formData.append("role", "co_leader");

  const deps = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal(res.role, "co_leader");
  assert.equal((res as any).isAtomicTransaction, true);

  const rpcCall = mockDb.rpcCalls.find((c) => c.fn === "create_person_and_add_to_life");
  assert.ok(rpcCall);
  assert.equal(rpcCall.params.p_role, "co_leader");
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 28. Multi-tenant: rejeita cadastro se grupo for de outra congregação", async () => {
  const mockDb = createMockSupabase();
  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Invasor de Igreja");

  const deps = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: OTHER_CHURCH_ID, // Outra igreja
        authUserId: "user-admin-other",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.ok(res.error?.includes("Pequeno Grupo não encontrado nesta congregação"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 29. RBAC: líder do próprio grupo pode cadastrar; líder de outro grupo é bloqueado", async () => {
  const mockDb = createMockSupabase();

  // Caso 1: Líder do grupo autorizado
  const formAuthorized = new FormData();
  formAuthorized.append("life_id", VALID_LIFE_ID);
  formAuthorized.append("full_name", "Visitante Novo");

  const depsAuthorized = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-leader",
        role: "leader",
        personId: LEADER_PERSON_ID, // É o líder do VALID_LIFE_ID
        membershipId: "mem-leader",
        displayName: "Líder",
      },
    },
  };

  const resAuth = await createPersonAndAddToLifeAction(formAuthorized, depsAuthorized as any);
  assert.equal(resAuth.success, true);
  assert.equal((resAuth as any).isAtomicTransaction, true);

  // Caso 2: Líder de outro grupo
  const formUnauthorized = new FormData();
  formUnauthorized.append("life_id", VALID_LIFE_ID);
  formUnauthorized.append("full_name", "Visitante Bloqueado");

  const depsUnauthorized = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-other-leader",
        role: "leader",
        personId: OTHER_LEADER_PERSON_ID, // NÃO é líder do VALID_LIFE_ID
        membershipId: "mem-other-leader",
        displayName: "Outro Líder",
      },
    },
  };

  const resUnauth = await createPersonAndAddToLifeAction(formUnauthorized, depsUnauthorized as any);
  assert.ok(resUnauth.error?.includes("Você só pode cadastrar e adicionar pessoas aos seus próprios pequenos grupos"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 30. Duplicidade de e-mail (Constraint 23505) orienta a usar 'Pessoa Existente'", async () => {
  const mockDb = createMockSupabase();

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Pessoa Repetida");
  formData.append("email", "repetido@igreja.com");

  const deps = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.ok(res.error?.includes("Já existe uma pessoa cadastrada com o e-mail repetido@igreja.com"));
  assert.ok(res.error?.includes("Pessoa Existente"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 31. Validação de campos obrigatórios e formatos inválidos", async () => {
  const mockDb = createMockSupabase();

  // Nome vazio
  const formEmptyName = new FormData();
  formEmptyName.append("life_id", VALID_LIFE_ID);
  formEmptyName.append("full_name", "   ");

  const deps = {
    supabaseClient: mockDb,
    adminClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const resEmptyName = await createPersonAndAddToLifeAction(formEmptyName, deps as any);
  assert.ok(resEmptyName.error?.includes("Informe o nome completo"));

  // E-mail inválido
  const formInvalidEmail = new FormData();
  formInvalidEmail.append("life_id", VALID_LIFE_ID);
  formInvalidEmail.append("full_name", "Nome Valido");
  formInvalidEmail.append("email", "email-invalido-sem-arroba");

  const resInvalidEmail = await createPersonAndAddToLifeAction(formInvalidEmail, deps as any);
  assert.ok(resInvalidEmail.error?.includes("Formato de e-mail inválido"));
});

test("Cadastro de Pessoas no Life: 32. Erro amigável quando RPC de cadastro no Life não está disponível no servidor", async () => {
  const mockDb = createMockSupabase({
    rpcError: {
      code: "42883",
      message: "function create_person_and_add_to_life(uuid, ...) does not exist",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Novo Membro");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.ok(res.error?.includes("A operação de cadastro no grupo está temporariamente indisponível no servidor"));
  // Garante ZERO escritas no banco quando a RPC falha (sem fallback REST inseguro)
  assert.equal(mockDb.updatedCalls.length, 0);
  assert.equal(mockDb.insertedRows.people?.length ?? 0, 0);
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Cadastro de Pessoas no Life: 33. Rollback integral: falha na vinculação não gera pessoa órfã", async () => {
  // Simula falha interna no PostgreSQL após tentativa de inserção
  const mockDb = createMockSupabase({
    rpcError: {
      code: "23503",
      message: "violates foreign key constraint on life_members",
    },
  });

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Pessoa com Falha de Vinculo");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.ok(res.error?.includes("violates foreign key constraint"));
  // Nenhum registro persiste na tabela local em caso de falha da transação
  assert.equal(mockDb.updatedCalls.length, 0);
  assert.equal(mockDb.insertedRows.people?.length ?? 0, 0);
  assert.equal(mockDb.insertedRows.life_members.length, 0);
});

test("Cadastro de Pessoas no Life: 34. Proteção anti-dupla submissão (recuperação idempotente via RPC)", async () => {
  const mockDb = createMockSupabase();

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Submissão Repetida");
  formData.append("phone", "(11) 97777-6666");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal((res as any).isIdempotent, true);
  assert.equal(res.person?.id, "existing-person-double-id");
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 35. Compatibilidade com Perfil 360° e metadados de auditoria", async () => {
  const mockDb = createMockSupabase();

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Homologação Perfil 360");
  formData.append("preferred_name", "Homologa");
  formData.append("email", "perfil360@igreja.com");
  formData.append("phone", "(11) 95555-4444");
  formData.append("situation", "active");
  formData.append("role", "host");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.equal(res.success, true);
  assert.equal(res.role, "host");
  assert.equal(res.person?.situation, "active");

  const rpcCall = mockDb.rpcCalls.find((c) => c.fn === "create_person_and_add_to_life");
  assert.ok(rpcCall);
  assert.equal(rpcCall.params.p_preferred_name, "Homologa");
  assert.equal(rpcCall.params.p_email, "perfil360@igreja.com");
  assert.equal(rpcCall.params.p_role, "host");
});

test("Cadastro de Pessoas no Life: 36. Simulação de concorrência com requisições paralelas e resposta idempotente", async () => {
  const mockDb = createMockSupabase();

  const formData1 = new FormData();
  formData1.append("life_id", VALID_LIFE_ID);
  formData1.append("full_name", "Submissão Repetida");
  formData1.append("phone", "(11) 97777-6666");

  const formData2 = new FormData();
  formData2.append("life_id", VALID_LIFE_ID);
  formData2.append("full_name", "Submissão Repetida");
  formData2.append("phone", "(11) 97777-6666");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-admin",
        role: "administrator",
        personId: "admin-person",
        membershipId: "mem-1",
        displayName: "Admin",
      },
    },
  };

  // Executa duas chamadas simultâneas
  const [res1, res2] = await Promise.all([
    createPersonAndAddToLifeAction(formData1, deps as any),
    createPersonAndAddToLifeAction(formData2, deps as any),
  ]);

  assert.equal(res1.success, true);
  assert.equal(res2.success, true);
  assert.equal(res1.isAtomicTransaction, true);
  assert.equal(res2.isAtomicTransaction, true);
  assert.equal(mockDb.updatedCalls.length, 0);
});

test("Cadastro de Pessoas no Life: 37. RBAC: Membro comum sem função de liderança é bloqueado pelo banco", async () => {
  const mockDb = createMockSupabase();

  const formData = new FormData();
  formData.append("life_id", VALID_LIFE_ID);
  formData.append("full_name", "Tentativa de Membro Comum");

  const deps = {
    supabaseClient: mockDb,
    contextResult: {
      ok: true as const,
      context: {
        churchId: TEST_CHURCH_ID,
        authUserId: "user-member",
        role: "member",
        personId: "common-person",
        membershipId: "mem-common",
        displayName: "Membro Comum",
      },
    },
  };

  const res = await createPersonAndAddToLifeAction(formData, deps as any);
  assert.ok(res.error?.includes("Permissão negada para cadastrar pessoas neste grupo"));
  assert.equal(mockDb.updatedCalls.length, 0);
});

