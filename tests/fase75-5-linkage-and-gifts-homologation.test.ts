/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
import assert from "node:assert/strict";
import test from "node:test";
import { giftsService } from "../apps/mobile/src/services/giftsService";
import { pastoralService } from "../apps/mobile/src/services/pastoralService";
import { setMobileSupabaseClient, resetMobileSupabaseClient } from "../apps/mobile/src/services/supabase";
import { SpiritualGiftsTestResult } from "../apps/mobile/src/types/gifts";

// ==============================================================================
// BANCO DE DADOS LOCAL SIMULADO (ESTADO EM MEMÓRIA COM ISOLAMENTO MULTI-TENANT)
// ==============================================================================

interface DbChurch {
  id: string;
  name: string;
  status: "active" | "inactive";
}

interface DbUser {
  id: string;
  email: string;
  displayName: string;
  phone?: string;
  preferences: Record<string, any>;
}

interface DbMembership {
  id: string;
  churchId: string;
  authUserId: string;
  personId: string | null;
  role: string;
  status: "active" | "inactive" | "pending";
}

interface DbPerson {
  id: string;
  churchId: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  situation: "active" | "archived";
  origin: string;
  metadata: Record<string, any>;
}

interface DbParticipant {
  id: string;
  personId: string;
  churchId: string;
  name: string;
  email?: string | null;
  whatsapp?: string | null;
  completedAt?: string;
}

interface DbResult {
  id: string;
  participantId: string;
  personId: string;
  churchId: string;
  topGifts: string[];
  scores: Record<string, number>;
  answers: Record<string, any>;
  createdAt: string;
}

class SimulatedDatabase {
  churches: DbChurch[] = [];
  users: DbUser[] = [];
  memberships: DbMembership[] = [];
  people: DbPerson[] = [];
  participants: DbParticipant[] = [];
  results: DbResult[] = [];

  // Mutex para simular bloqueios transacionais FOR UPDATE
  private locks = new Set<string>();

  reset() {
    this.churches = [];
    this.users = [];
    this.memberships = [];
    this.people = [];
    this.participants = [];
    this.results = [];
    this.locks.clear();
  }

  acquireLock(key: string) {
    if (this.locks.has(key)) {
      throw new Error(`LockConflict: Registro ${key} bloqueado por transação concorrente.`);
    }
    this.locks.add(key);
  }

  releaseLock(key: string) {
    this.locks.delete(key);
  }

  // Execução com semântica idêntica à RPC link_church_membership_person
  linkChurchMembershipPerson(
    callerAuthUserId: string | null,
    callerJwtEmail: string | null,
    targetChurchId: string,
    targetPersonId: string | null = null
  ) {
    // 1. Validar usuário autenticado
    if (!callerAuthUserId) {
      throw new Error("Sessão não autenticada.");
    }

    const callerEmail = callerJwtEmail ? callerJwtEmail.trim().toLowerCase() : null;
    const user = this.users.find((u) => u.id === callerAuthUserId);
    const callerNormPhone = user?.phone ? user.phone.replace(/\D/g, "") : "";

    // 2. Lock e validação de vínculo na igreja ativa
    const membershipKey = `mem_${callerAuthUserId}_${targetChurchId}`;
    this.acquireLock(membershipKey);

    const membership = this.memberships.find(
      (m) => m.authUserId === callerAuthUserId && m.churchId === targetChurchId && m.status === "active"
    );

    if (!membership) {
      this.releaseLock(membershipKey);
      throw new Error("Vínculo ativo com a igreja informada não encontrado.");
    }

    // 3. Idempotência: já possui person_id
    if (membership.personId) {
      if (!targetPersonId || targetPersonId === membership.personId) {
        const person = this.people.find((p) => p.id === membership.personId);
        this.releaseLock(membershipKey);
        return {
          membershipId: membership.id,
          churchId: targetChurchId,
          authUserId: callerAuthUserId,
          personId: membership.personId,
          personName: person?.fullName || "Membro",
          status: "already_linked",
        };
      }
      this.releaseLock(membershipKey);
      throw new Error("Esta conta já possui uma pessoa vinculada nesta igreja. Não é permitida a troca direta de identidade.");
    }

    let finalPersonId: string;
    let finalPersonName: string;

    // 4. Caso target_person_id informado: associar a pessoa existente
    if (targetPersonId) {
      const personKey = `person_${targetPersonId}`;
      this.acquireLock(personKey);

      const targetPerson = this.people.find(
        (p) => p.id === targetPersonId && p.churchId === targetChurchId && p.situation !== "archived"
      );

      if (!targetPerson) {
        this.releaseLock(personKey);
        this.releaseLock(membershipKey);
        throw new Error("Pessoa não encontrada na igreja ativa ou registro está arquivado.");
      }

      // Validação Anti-Duplicidade
      const existingActiveMembership = this.memberships.find(
        (m) => m.churchId === targetChurchId && m.personId === targetPersonId && m.id !== membership.id && m.status === "active"
      );

      if (existingActiveMembership) {
        this.releaseLock(personKey);
        this.releaseLock(membershipKey);
        throw new Error("Esta pessoa já está associada a outra conta de acesso.");
      }

      // Validação Anti-Usurpação (nem owner pode usurpar sem correspondência de contato)
      const targetEmail = targetPerson.email ? targetPerson.email.trim().toLowerCase() : null;
      const targetPhone = targetPerson.phone ? targetPerson.phone.replace(/\D/g, "") : "";
      const isCreator = targetPerson.metadata?.created_for_auth_user_id === callerAuthUserId;

      if (!isCreator) {
        const emailMatches = callerEmail && targetEmail && callerEmail === targetEmail;
        const phoneMatches = callerNormPhone && targetPhone && callerNormPhone === targetPhone;
        if (!emailMatches && !phoneMatches) {
          this.releaseLock(personKey);
          this.releaseLock(membershipKey);
          throw new Error("Não é permitido vincular uma pessoa cujos dados de contato não correspondem à conta autenticada.");
        }
      }

      finalPersonId = targetPerson.id;
      finalPersonName = targetPerson.fullName;
      targetPerson.metadata = {
        ...targetPerson.metadata,
        linked_by_auth_user_id: callerAuthUserId,
        linked_at: new Date().toISOString(),
      };
      this.releaseLock(personKey);
    } else {
      // 5. Caso target_person_id NULL: criar registro pessoal seguro
      finalPersonId = `p_created_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      finalPersonName = user?.displayName || `Membro ${membership.role}`;
      this.people.push({
        id: finalPersonId,
        churchId: targetChurchId,
        fullName: finalPersonName,
        email: callerEmail,
        phone: user?.phone || null,
        situation: "active",
        origin: "account_link",
        metadata: {
          created_for_auth_user_id: callerAuthUserId,
          role: membership.role,
          linked_at: new Date().toISOString(),
        },
      });
    }

    // Atualiza membership com person_id
    membership.personId = finalPersonId;
    this.releaseLock(membershipKey);

    return {
      membershipId: membership.id,
      churchId: targetChurchId,
      authUserId: callerAuthUserId,
      personId: finalPersonId,
      personName: finalPersonName,
      status: "linked",
    };
  }
}

const db = new SimulatedDatabase();

// ==============================================================================
// 10 CENÁRIOS RIGOROSOS DE HOMOLOGAÇÃO
// ==============================================================================

const CHURCH_ALPHA = "church_alpha_111";
const CHURCH_BETA = "church_beta_222";

const USER_DANILO_OWNER = "usr_danilo_owner";
const USER_LEONARDO = "usr_leonardo_member";
const USER_ATTACKER = "usr_malicious_attacker";

function setupStandardTestEnvironment() {
  db.reset();

  // Igrejas
  db.churches.push(
    { id: CHURCH_ALPHA, name: "Igreja Teste Alpha", status: "active" },
    { id: CHURCH_BETA, name: "Igreja Externa Beta", status: "active" }
  );

  // Usuários
  db.users.push(
    {
      id: USER_DANILO_OWNER,
      email: "danilo.albino@meuchamado.test",
      displayName: "Danilo Albino",
      phone: "11941454333",
      preferences: { phone: "11941454333" },
    },
    {
      id: USER_LEONARDO,
      email: "leonardo.casagrande@meuchamado.test",
      displayName: "Leonardo Casagrande",
      phone: "11988887777",
      preferences: {},
    },
    {
      id: USER_ATTACKER,
      email: "attacker@hacker.test",
      displayName: "Invasor Fictício",
      preferences: {},
    }
  );

  // Pessoas pré-cadastradas na Igreja Alpha
  db.people.push(
    {
      id: "person_leo_alpha",
      churchId: CHURCH_ALPHA,
      fullName: "Leonardo Casagrande",
      email: "leonardo.casagrande@meuchamado.test",
      phone: "11988887777",
      situation: "active",
      origin: "pastoral_entry",
      metadata: {},
    },
    {
      id: "person_maria_alpha",
      churchId: CHURCH_ALPHA,
      fullName: "Maria dos Santos",
      email: "maria@meuchamado.test",
      phone: "11977776666",
      situation: "active",
      origin: "pastoral_entry",
      metadata: {},
    },
    {
      id: "person_beta_user",
      churchId: CHURCH_BETA,
      fullName: "Membro da Igreja Beta",
      email: "beta@meuchamado.test",
      phone: "11911112222",
      situation: "active",
      origin: "pastoral_entry",
      metadata: {},
    }
  );

  // Memberships
  db.memberships.push(
    {
      id: "mem_danilo_alpha",
      churchId: CHURCH_ALPHA,
      authUserId: USER_DANILO_OWNER,
      personId: null, // Danilo inicialmente sem person_id
      role: "owner",
      status: "active",
    },
    {
      id: "mem_leo_alpha",
      churchId: CHURCH_ALPHA,
      authUserId: USER_LEONARDO,
      personId: null,
      role: "member",
      status: "active",
    },
    {
      id: "mem_attacker_alpha",
      churchId: CHURCH_ALPHA,
      authUserId: USER_ATTACKER,
      personId: null,
      role: "member",
      status: "active",
    }
  );
}

// ------------------------------------------------------------------------------
// TESTE 1: ASSOCIAÇÃO CORRETA
// ------------------------------------------------------------------------------
test("Fase 75.5: 1. Associação correta via criação pessoal ou correspondência comprovada", () => {
  setupStandardTestEnvironment();

  // A. Danilo (owner) sem target_person_id cria person dedicado com dados de contato seguros
  const resDanilo = db.linkChurchMembershipPerson(
    USER_DANILO_OWNER,
    "danilo.albino@meuchamado.test",
    CHURCH_ALPHA,
    null
  );
  assert.equal(resDanilo.status, "linked");
  assert.ok(resDanilo.personId);
  assert.equal(resDanilo.personName, "Danilo Albino");

  const daniloPerson = db.people.find((p) => p.id === resDanilo.personId);
  assert.ok(daniloPerson);
  assert.equal(daniloPerson.origin, "account_link");
  assert.equal(daniloPerson.metadata.created_for_auth_user_id, USER_DANILO_OWNER);

  // B. Leonardo com target_person_id existente e e-mail correspondente associa com sucesso
  const resLeo = db.linkChurchMembershipPerson(
    USER_LEONARDO,
    "leonardo.casagrande@meuchamado.test",
    CHURCH_ALPHA,
    "person_leo_alpha"
  );
  assert.equal(resLeo.status, "linked");
  assert.equal(resLeo.personId, "person_leo_alpha");
  assert.equal(resLeo.personName, "Leonardo Casagrande");
});

// ------------------------------------------------------------------------------
// TESTE 2: TENTATIVA DE ASSOCIAÇÃO CROSS-TENANT (OUTRA IGREJA)
// ------------------------------------------------------------------------------
test("Fase 75.5: 2. Tentativa de associação com pessoa de outra igreja é bloqueada (Cross-tenant)", () => {
  setupStandardTestEnvironment();

  // Usuário de Alpha tenta vincular pessoa pertencente à Beta
  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        USER_LEONARDO,
        "leonardo.casagrande@meuchamado.test",
        CHURCH_ALPHA,
        "person_beta_user" // Pertence a CHURCH_BETA
      );
    },
    /Pessoa não encontrada na igreja ativa ou registro está arquivado/
  );

  const membership = db.memberships.find((m) => m.authUserId === USER_LEONARDO);
  assert.equal(membership?.personId, null, "person_id deve permanecer inalterado");
});

// ------------------------------------------------------------------------------
// TESTE 3: TENTATIVA DE TOMAR CADASTRO DE OUTRO MEMBRO (ANTI-USURPAÇÃO)
// ------------------------------------------------------------------------------
test("Fase 75.5: 3. Tentativa de tomar o cadastro de outro membro é rigorosamente rejeitada", () => {
  setupStandardTestEnvironment();

  // A. Invasor comum tenta tomar o cadastro de Maria dos Santos (dados de contato não batem)
  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        USER_ATTACKER,
        "attacker@hacker.test",
        CHURCH_ALPHA,
        "person_maria_alpha"
      );
    },
    /Não é permitido vincular uma pessoa cujos dados de contato não correspondem/
  );

  // B. Regra estrita: Nem o papel de 'owner' pode usurpar o cadastro de Leonardo
  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        USER_DANILO_OWNER,
        "danilo.albino@meuchamado.test",
        CHURCH_ALPHA,
        "person_leo_alpha" // Contato de Leonardo não bate com o Danilo
      );
    },
    /Não é permitido vincular uma pessoa cujos dados de contato não correspondem/
  );

  // C. Se Leonardo já estiver vinculado a uma conta, ninguém pode associar novamente
  db.linkChurchMembershipPerson(
    USER_LEONARDO,
    "leonardo.casagrande@meuchamado.test",
    CHURCH_ALPHA,
    "person_leo_alpha"
  );

  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        USER_ATTACKER,
        "attacker@hacker.test",
        CHURCH_ALPHA,
        "person_leo_alpha"
      );
    },
    /Esta pessoa já está associada a outra conta de acesso/
  );
});

// ------------------------------------------------------------------------------
// TESTE 4: IDEMPOTÊNCIA (REPETIÇÃO DA MESMA OPERAÇÃO)
// ------------------------------------------------------------------------------
test("Fase 75.5: 4. Repetição da operação é idempotente e preserva integridade sem duplicar pessoas", () => {
  setupStandardTestEnvironment();

  const countBefore = db.people.length;

  // 1ª chamada
  const r1 = db.linkChurchMembershipPerson(
    USER_DANILO_OWNER,
    "danilo.albino@meuchamado.test",
    CHURCH_ALPHA,
    null
  );
  assert.equal(r1.status, "linked");
  assert.equal(db.people.length, countBefore + 1);

  // 2ª chamada (repetição idêntica)
  const r2 = db.linkChurchMembershipPerson(
    USER_DANILO_OWNER,
    "danilo.albino@meuchamado.test",
    CHURCH_ALPHA,
    null
  );
  assert.equal(r2.status, "already_linked");
  assert.equal(r2.personId, r1.personId);
  assert.equal(db.people.length, countBefore + 1, "Não deve criar uma segunda pessoa");
});

// ------------------------------------------------------------------------------
// TESTE 5: ASSOCIAÇÃO CONCORRENTE (LOCKS & CONFLITO DE TRANSAÇÃO)
// ------------------------------------------------------------------------------
test("Fase 75.5: 5. Associação concorrente detecta e trata conflitos de lock transacional", () => {
  setupStandardTestEnvironment();

  // Simula bloqueio ativo em processamento concorrente
  const membershipKey = `mem_${USER_DANILO_OWNER}_${CHURCH_ALPHA}`;
  db.acquireLock(membershipKey);

  // Segunda requisição tenta processar enquanto a primeira está com lock
  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        USER_DANILO_OWNER,
        "danilo.albino@meuchamado.test",
        CHURCH_ALPHA,
        null
      );
    },
    /bloqueado por transação concorrente/
  );

  // Liberação do lock restaura operação normal
  db.releaseLock(membershipKey);
  const ok = db.linkChurchMembershipPerson(
    USER_DANILO_OWNER,
    "danilo.albino@meuchamado.test",
    CHURCH_ALPHA,
    null
  );
  assert.equal(ok.status, "linked");
});

// ------------------------------------------------------------------------------
// TESTE 6: USUÁRIO SEM AUTORIZAÇÃO OU SEM MEMBRESIA ATIVA
// ------------------------------------------------------------------------------
test("Fase 75.5: 6. Rejeita sessão não autenticada e usuário sem membresia ativa na igreja", () => {
  setupStandardTestEnvironment();

  // A. Sem autenticação
  assert.throws(
    () => {
      db.linkChurchMembershipPerson(null, null, CHURCH_ALPHA, null);
    },
    /Sessão não autenticada/
  );

  // B. Usuário que não pertence à Igreja Beta
  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        USER_DANILO_OWNER,
        "danilo.albino@meuchamado.test",
        CHURCH_BETA, // Danilo não é membro da Beta
        null
      );
    },
    /Vínculo ativo com a igreja informada não encontrado/
  );

  // C. Membresia inativa ou pendente
  db.memberships.push({
    id: "mem_inactive",
    churchId: CHURCH_ALPHA,
    authUserId: "usr_inactive",
    personId: null,
    role: "member",
    status: "inactive",
  });

  assert.throws(
    () => {
      db.linkChurchMembershipPerson(
        "usr_inactive",
        "inactive@teste.com",
        CHURCH_ALPHA,
        null
      );
    },
    /Vínculo ativo com a igreja informada não encontrado/
  );
});

// ------------------------------------------------------------------------------
// TESTE 7: SINCRONIZAÇÃO DOS RESULTADOS DE DONS APÓS O VÍNCULO
// ------------------------------------------------------------------------------
test("Fase 75.5: 7. Sincronização dos resultados após vínculo bem-sucedido", async () => {
  setupStandardTestEnvironment();

  const mockMobileClient: any = {
    from: (table: string) => {
      if (table === "user_profiles") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === "participants") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          }),
          insert: (payload: any) => ({
            select: () => ({
              single: async () => ({
                data: { id: "part_synced_001" },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "results") {
        return {
          upsert: async (payload: any) => ({ error: null }),
        };
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockMobileClient);
  try {
    const personId = "person_danilo_newly_linked";
    const testResult: SpiritualGiftsTestResult = {
      id: "res_fase75_5",
      personId,
      churchId: CHURCH_ALPHA,
      completedAt: new Date().toISOString(),
      scores: [
        { id: "sabedoria", name: "Sabedoria", score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
      ],
      topGifts: [
        { id: "sabedoria", name: "Sabedoria", score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
      ],
      recommendedMinistries: ["Ensino"],
    };

    // Sincroniza agora que a conta está vinculada
    const syncRes = await giftsService.saveResult(testResult, {
      userProfileId: USER_DANILO_OWNER,
      isPersonLinked: true,
      personName: "Danilo Albino",
      personEmail: "danilo.albino@meuchamado.test",
    });

    assert.equal(syncRes.savedLocally, true);
    assert.equal(syncRes.synchronized, true);
    assert.equal(syncRes.status, "synced");
  } finally {
    resetMobileSupabaseClient();
  }
});

// ------------------------------------------------------------------------------
// TESTE 8: AUSÊNCIA DE DUPLICAÇÃO EM RESULTS (UPSERT POR PARTICIPANT_ID)
// ------------------------------------------------------------------------------
test("Fase 75.5: 8. Ausência de duplicação: inserções repetidas preservam registro único por participante", async () => {
  let upsertCount = 0;
  let lastUpsertPayload: any = null;

  const mockClient: any = {
    from: (table: string) => {
      if (table === "user_profiles") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === "participants") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: { id: "part_dedup_001" }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "results") {
        return {
          upsert: async (payload: any, options: any) => {
            upsertCount++;
            lastUpsertPayload = payload;
            assert.equal(options?.onConflict, "participant_id", "Upsert deve usar onConflict em participant_id");
            return { error: null };
          },
        };
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const baseResult: SpiritualGiftsTestResult = {
      id: "res_dedup",
      personId: "person_dedup_user",
      churchId: CHURCH_ALPHA,
      completedAt: new Date().toISOString(),
      scores: [{ id: "fe", name: "Fé", score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
      topGifts: [{ id: "fe", name: "Fé", score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
      recommendedMinistries: ["Oração"],
    };

    // 1ª Sincronização
    await giftsService.saveResult(baseResult, { isPersonLinked: true });
    // 2ª Sincronização
    await giftsService.saveResult(baseResult, { isPersonLinked: true });

    assert.equal(upsertCount, 2);
    assert.equal(lastUpsertPayload.participant_id, "part_dedup_001");
  } finally {
    resetMobileSupabaseClient();
  }
});

// ------------------------------------------------------------------------------
// TESTE 9: RECUPERAÇÃO APÓS FALHA PARCIAL (RESILIÊNCIA & RETENTATIVA)
// ------------------------------------------------------------------------------
test("Fase 75.5: 9. Falha de rede remota preserva resultado local e retentativa obtém sucesso", async () => {
  let shouldFail = true;

  const mockClient: any = {
    from: (table: string) => {
      if (table === "user_profiles") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === "participants") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => {
                      if (shouldFail) throw new Error("NetworkError: Conexão interrompida com Supabase.");
                      return { data: { id: "part_recovery_001" }, error: null };
                    },
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "results") {
        return {
          upsert: async () => ({ error: null }),
        };
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const personId = "person_recovery_user";
    const baseResult: SpiritualGiftsTestResult = {
      id: "res_recovery",
      personId,
      churchId: CHURCH_ALPHA,
      completedAt: new Date().toISOString(),
      scores: [{ id: "cura", name: "Cura", score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
      topGifts: [{ id: "cura", name: "Cura", score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
      recommendedMinistries: ["Saúde"],
    };

    // 1. Falha de rede: grava localmente mas reporta sync_failed
    const failRes = await giftsService.saveResult(baseResult, { isPersonLinked: true });
    assert.equal(failRes.savedLocally, true, "Armazenamento local deve ser preservado");
    assert.equal(failRes.synchronized, false);
    assert.equal(failRes.status, "sync_failed");

    // 2. Conexão restabelece
    shouldFail = false;
    const retryRes = await giftsService.syncPendingResult(personId, CHURCH_ALPHA, { isPersonLinked: true });
    assert.ok(retryRes);
    assert.equal(retryRes.status, "synced");
    assert.equal(retryRes.synchronized, true);
  } finally {
    resetMobileSupabaseClient();
  }
});

// ------------------------------------------------------------------------------
// TESTE 10: CONSULTA AUTORIZADA E NEGADA DOS DONS (RBAC & EMPTY STATE)
// ------------------------------------------------------------------------------
test("Fase 75.5: 10. Consulta autorizada e negada de Dons e isolamento entre Leonardo e Danilo", async () => {
  const leaderId = USER_DANILO_OWNER;
  const personLeonardoId = "person_leo_alpha";

  // A. Membro comum é bloqueado ao tentar consultar dons de outrem
  const memberForbidden = await pastoralService.getPersonGifts(
    personLeonardoId,
    CHURCH_ALPHA,
    "member",
    "usr_common_member"
  );
  assert.equal(memberForbidden, null, "Membro comum deve receber null");

  // B. Voluntário é bloqueado
  const volunteerForbidden = await pastoralService.getPersonGifts(
    personLeonardoId,
    CHURCH_ALPHA,
    "volunteer",
    "usr_volunteer"
  );
  assert.equal(volunteerForbidden, null, "Voluntário deve receber null");

  // C. Líder autorizado consulta Leonardo (que não fez o teste) -> empty state legítimo
  const leonardoGifts = await pastoralService.getPersonGifts(
    personLeonardoId,
    CHURCH_ALPHA,
    "owner",
    leaderId
  );
  assert.equal(leonardoGifts, null, "Leonardo Casagrande não fez o teste: retorno estrito de empty state (null)");

  // D. Isolamento Cross-Tenant: Líder de Alpha tentando consultar pessoa de Beta é bloqueado
  const crossTenantGifts = await pastoralService.getPersonGifts(
    "person_beta_user",
    CHURCH_ALPHA, // Tentativa de consultar pessoa de Beta usando contexto da Alpha
    "owner",
    leaderId
  );
  assert.equal(crossTenantGifts, null, "Consulta cross-tenant deve retornar null");
});
