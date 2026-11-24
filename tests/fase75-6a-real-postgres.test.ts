import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import fs from "node:fs";
import path from "node:path";

const PG_CONNECTION_STRING = "postgresql://postgres:postgres@localhost:54335/fase75_homologacao";
const REPO_ROOT = path.resolve(__dirname, "..");

const CHURCH_A = "a1000000-0000-4000-8000-000000000001";
const CHURCH_B = "b1000000-0000-4000-8000-000000000002";

// Usuários Auth (estritamente hex 0-9, a-f)
const USER_DANILO = "d1000000-0000-4000-8000-000000000001";
const USER_LEONARDO = "1e000000-0000-4000-8000-000000000002";
const USER_SUSPENDED = "5e000000-0000-4000-8000-000000000003";
const USER_CHURCH_B = "b2000000-0000-4000-8000-000000000004";
const USER_CONCURRENT = "c1000000-0000-4000-8000-000000000005";
const USER_UNLINKED_LEONARDO = "f1000000-0000-4000-8000-000000000006";
const USER_PRE = "f2000000-0000-4000-8000-000000000007";
const USER_UNCONFIRMED_EXP = "f3000000-0000-4000-8000-000000000008";
const USER_UNCONFIRMED_AUTO = "f4000000-0000-4000-8000-000000000009";
const USER_AMBIGUOUS = "f5000000-0000-4000-8000-000000000011";

// Pessoas preexistentes
const PERSON_LEONARDO = "1e000000-0000-4000-8000-000000000010";
const PERSON_CHURCH_B = "b2000000-0000-4000-8000-000000000020";
const PERSON_PRE = "f2000000-0000-4000-8000-000000000070";
const PERSON_UNCONFIRMED_EXP = "f3000000-0000-4000-8000-000000000080";
const PERSON_UNCONFIRMED_AUTO = "f4000000-0000-4000-8000-000000000090";
const PERSON_DUP_1 = "f5000000-0000-4000-8000-000000000110";
const PERSON_DUP_2 = "f5000000-0000-4000-8000-000000000120";
const USER_IMPOSTOR = "e1000000-0000-4000-8000-000000000009";
const PERSON_VICTIM = "e1000000-0000-4000-8000-000000000090";

let daniloLinkedPersonId: string = "";

async function withClient<T>(callback: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: PG_CONNECTION_STRING });
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end();
  }
}

// -----------------------------------------------------------------------------
// 0. Setup do Banco e Aplicação da Migração Proposta
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: 0. Setup inicial e compilação da migração", async () => {
  await withClient(async (client) => {
    // Aplicar a migração proposta oficial
    const migrationSql = fs.readFileSync(
      path.join(REPO_ROOT, "supabase", "proposed_rpc", "202610210001_link_church_membership_person.sql"),
      "utf8"
    );
    await client.query(migrationSql);

    // Limpar dados de testes anteriores mantendo esquema
    await client.query("BEGIN;");

    await client.query(`
      DELETE FROM public.results WHERE church_id IN ('${CHURCH_A}', '${CHURCH_B}');
      DELETE FROM public.participants WHERE church_id IN ('${CHURCH_A}', '${CHURCH_B}');
      DELETE FROM public.church_memberships WHERE church_id IN ('${CHURCH_A}', '${CHURCH_B}');
      DELETE FROM public.people WHERE church_id IN ('${CHURCH_A}', '${CHURCH_B}');
      DELETE FROM public.user_profiles WHERE auth_user_id IN (
        '${USER_DANILO}', '${USER_LEONARDO}', '${USER_SUSPENDED}', '${USER_CHURCH_B}', '${USER_CONCURRENT}', '${USER_UNLINKED_LEONARDO}', '${USER_PRE}', '${USER_IMPOSTOR}',
        '${USER_UNCONFIRMED_EXP}', '${USER_UNCONFIRMED_AUTO}', '${USER_AMBIGUOUS}'
      );
      DELETE FROM auth.users WHERE id IN (
        '${USER_DANILO}', '${USER_LEONARDO}', '${USER_SUSPENDED}', '${USER_CHURCH_B}', '${USER_CONCURRENT}', '${USER_UNLINKED_LEONARDO}', '${USER_PRE}', '${USER_IMPOSTOR}',
        '${USER_UNCONFIRMED_EXP}', '${USER_UNCONFIRMED_AUTO}', '${USER_AMBIGUOUS}'
      );
      DELETE FROM public.churches WHERE id IN ('${CHURCH_A}', '${CHURCH_B}');
    `);

    // Inserir congregações
    await client.query(`
      INSERT INTO public.churches (id, name, status)
      VALUES 
        ('${CHURCH_A}', 'Teste Church (Igreja A)', 'active'),
        ('${CHURCH_B}', 'Segunda Igreja (Igreja B)', 'active');
    `);

    // Inserir usuários no auth.users com diferenciação de e-mail confirmado
    await client.query(`
      INSERT INTO auth.users (id, email, email_confirmed_at)
      VALUES 
        ('${USER_DANILO}', 'danilo.albino@meuchamado.test', now()),
        ('${USER_LEONARDO}', 'leonardo@meuchamado.test', now()),
        ('${USER_SUSPENDED}', 'suspenso@meuchamado.test', now()),
        ('${USER_CHURCH_B}', 'membro.b@meuchamado.test', now()),
        ('${USER_CONCURRENT}', 'concorrente@meuchamado.test', now()),
        ('${USER_UNLINKED_LEONARDO}', 'outro.membro@meuchamado.test', now()),
        ('${USER_PRE}', 'pastor.aux@meuchamado.test', now()),
        ('${USER_UNCONFIRMED_EXP}', 'alvo.unconf@meuchamado.test', NULL),
        ('${USER_UNCONFIRMED_AUTO}', 'alvo.unconf.auto@meuchamado.test', NULL),
        ('${USER_AMBIGUOUS}', 'duplicado@meuchamado.test', now());
    `);

    // Inserir perfis em public.user_profiles
    await client.query(`
      INSERT INTO public.user_profiles (auth_user_id, display_name, preferences, status)
      VALUES
        ('${USER_DANILO}', 'Danilo Albino', '{"phone": "11999990001"}', 'active'),
        ('${USER_LEONARDO}', 'Leonardo Casagrande', '{"phone": "11988880010"}', 'active'),
        ('${USER_SUSPENDED}', 'Membro Suspenso', '{}', 'inactive'),
        ('${USER_CHURCH_B}', 'Membro Igreja B', '{}', 'active'),
        ('${USER_CONCURRENT}', 'Membro Concorrente', '{"phone": "11977770005"}', 'active'),
        ('${USER_UNLINKED_LEONARDO}', 'Outro Membro A', '{}', 'active'),
        ('${USER_PRE}', 'Pastor Auxiliar', '{"phone": "11955550007"}', 'active'),
        ('${USER_UNCONFIRMED_EXP}', 'Usuário Não Confirmado Exp', '{}', 'active'),
        ('${USER_UNCONFIRMED_AUTO}', 'Usuário Não Confirmado Auto', '{}', 'active'),
        ('${USER_AMBIGUOUS}', 'Usuário Ambíguo', '{}', 'active');
    `);

    // Inserir pessoas preexistentes
    await client.query(`
      INSERT INTO public.people (id, church_id, full_name, email, phone, situation)
      VALUES
        ('${PERSON_LEONARDO}', '${CHURCH_A}', 'Leonardo Casagrande', 'leonardo@meuchamado.test', '11988880010', 'member'),
        ('${PERSON_CHURCH_B}', '${CHURCH_B}', 'Pessoa Igreja B', 'pessoa.b@meuchamado.test', '11966660020', 'member'),
        ('${PERSON_PRE}', '${CHURCH_A}', 'Pastor Auxiliar', 'pastor.aux@meuchamado.test', '11955550007', 'member'),
        ('${PERSON_UNCONFIRMED_EXP}', '${CHURCH_A}', 'Pessoa Alvo Unconf Exp', 'alvo.unconf@meuchamado.test', '11933330008', 'member'),
        ('${PERSON_UNCONFIRMED_AUTO}', '${CHURCH_A}', 'Pessoa Alvo Unconf Auto', 'alvo.unconf.auto@meuchamado.test', '11933330009', 'member'),
        ('${PERSON_DUP_1}', '${CHURCH_A}', 'Pessoa Duplicada 1', 'duplicado@meuchamado.test', '11922220011', 'member'),
        ('${PERSON_DUP_2}', '${CHURCH_A}', 'Pessoa Duplicada 2', 'duplicado@meuchamado.test', '11922220012', 'member');
    `);

    // Inserir memberships com accepted_at preenchido
    await client.query(`
      INSERT INTO public.church_memberships (church_id, auth_user_id, role, status, is_primary, person_id, accepted_at)
      VALUES
        ('${CHURCH_A}', '${USER_DANILO}', 'owner', 'active', true, NULL, now()),
        ('${CHURCH_A}', '${USER_LEONARDO}', 'viewer', 'active', true, '${PERSON_LEONARDO}', now()),
        ('${CHURCH_A}', '${USER_SUSPENDED}', 'viewer', 'suspended', false, NULL, now()),
        ('${CHURCH_B}', '${USER_CHURCH_B}', 'viewer', 'active', true, NULL, now()),
        ('${CHURCH_A}', '${USER_CONCURRENT}', 'viewer', 'active', false, NULL, now()),
        ('${CHURCH_A}', '${USER_UNLINKED_LEONARDO}', 'viewer', 'active', false, NULL, now()),
        ('${CHURCH_A}', '${USER_PRE}', 'pastor', 'active', true, NULL, now()),
        ('${CHURCH_A}', '${USER_UNCONFIRMED_EXP}', 'viewer', 'active', true, NULL, now()),
        ('${CHURCH_A}', '${USER_UNCONFIRMED_AUTO}', 'viewer', 'active', true, NULL, now()),
        ('${CHURCH_A}', '${USER_AMBIGUOUS}', 'viewer', 'active', true, NULL, now());
    `);

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 1: Associação autorizada (Danilo vincula sua própria conta criando pessoa)
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 1. Associação autorizada criando cadastro pessoal individual", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_DANILO}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_DANILO}", "email": "danilo.albino@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const res = await client.query(`
      SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);
    `);

    assert.strictEqual(res.rows.length, 1, "Deve retornar uma linha de resultado");
    const row = res.rows[0];
    assert.strictEqual(row.status, "linked", "Status retornado deve ser 'linked'");
    assert.strictEqual(row.auth_user_id, USER_DANILO);
    assert.strictEqual(row.church_id, CHURCH_A);
    assert.strictEqual(row.person_name, "Danilo Albino");
    assert.ok(row.person_id, "Deve possuir um person_id gerado");

    daniloLinkedPersonId = row.person_id;

    // Verificar se no banco a membresia foi atualizada
    const checkCm = await client.query(`
      SELECT person_id FROM public.church_memberships 
      WHERE auth_user_id = '${USER_DANILO}' AND church_id = '${CHURCH_A}';
    `);
    assert.strictEqual(checkCm.rows[0].person_id, daniloLinkedPersonId);

    // Verificar se a pessoa criada em public.people possui origin 'account_link' e metadata correto
    const checkPerson = await client.query(`
      SELECT full_name, email, phone, origin, metadata FROM public.people WHERE id = '${daniloLinkedPersonId}';
    `);
    assert.ok(checkPerson.rows.length > 0, "Pessoa deve existir em public.people");
    assert.strictEqual(checkPerson.rows[0].full_name, "Danilo Albino");
    assert.strictEqual(checkPerson.rows[0].origin, "account_link");
    assert.strictEqual(checkPerson.rows[0].metadata.created_for_auth_user_id, USER_DANILO);

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 1b: Associação sem duplicar quando existe cadastro pré-existente (target_person_id = NULL)
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 1b. Vínculo a pessoa pré-existente sem duplicar (target_person_id = NULL)", async () => {
  await withClient(async (client) => {
    const countBeforeRes = await client.query(`SELECT count(*)::int as total FROM public.people WHERE church_id = '${CHURCH_A}';`);
    const countBefore = countBeforeRes.rows[0].total;

    // Chamar RPC com target_person_id = NULL para o usuário USER_PRE cujo e-mail é idêntico a PERSON_PRE
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_PRE}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_PRE}", "email": "pastor.aux@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const res = await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);

    assert.strictEqual(res.rows[0].status, "linked");
    assert.strictEqual(res.rows[0].person_id, PERSON_PRE, "Deve vincular à pessoa pré-existente legítima");

    await client.query("COMMIT;");

    const countAfterRes = await client.query(`SELECT count(*)::int as total FROM public.people WHERE church_id = '${CHURCH_A}';`);
    const countAfter = countAfterRes.rows[0].total;

    assert.strictEqual(countAfter, countBefore, "NÃO deve criar pessoa duplicada quando cadastro pré-existente correspondente existe");
  });
});

// -----------------------------------------------------------------------------
// Cenário 2: Associação entre igrejas diferentes (Cross-tenant)
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 2. Rejeição de associação Cross-Tenant", async () => {
  await withClient(async (client) => {
    // 2a. Usuário da Igreja B tenta vincular membresia na Igreja A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_CHURCH_B}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_CHURCH_B}", "email": "membro.b@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
      },
      /Vínculo ativo com a igreja informada não encontrado/,
      "Deve rejeitar vinculação em igreja da qual o usuário não é membro ativo"
    );
    await client.query("ROLLBACK;");

    // 2b. Usuário da Igreja B tenta vincular na Igreja B, mas passando person_id da Igreja A
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_CHURCH_B}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_CHURCH_B}", "email": "membro.b@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_B}', '${PERSON_LEONARDO}');`);
      },
      /Pessoa não encontrada na igreja ativa ou registro está arquivado/,
      "Deve rejeitar pessoa pertencente a outra igreja"
    );
    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 3: Tentativa de usurpação de terceiros
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 3. Blindagem anti-usurpação de pessoa de terceiro", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_UNLINKED_LEONARDO}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_UNLINKED_LEONARDO}", "email": "outro.membro@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    // Tentar se vincular ao cadastro de Leonardo Casagrande
    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', '${PERSON_LEONARDO}');`);
      },
      /(Esta pessoa já está associada a outra conta de acesso|Não é permitido vincular uma pessoa cujos dados comprovados)/,
      "Deve abortar tentativa de usurpação do cadastro de outro membro"
    );

    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 3b: Blindagem contra apropriação por telefone autodeclarado (não verificado)
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 3b. Rejeição de apropriação por telefone autodeclarado", async () => {
  await withClient(async (client) => {
    // Limpeza defensiva prévia
    await client.query(`
      DELETE FROM public.church_memberships WHERE auth_user_id = '${USER_IMPOSTOR}';
      DELETE FROM public.user_profiles WHERE auth_user_id = '${USER_IMPOSTOR}';
      DELETE FROM auth.users WHERE id = '${USER_IMPOSTOR}';
      DELETE FROM public.people WHERE id = '${PERSON_VICTIM}';
    `);

    // 1. Cadastrar uma pessoa vítima não-vinculada na igreja com telefone conhecido
    await client.query(`
      INSERT INTO public.people (id, church_id, full_name, email, phone, situation)
      VALUES ('${PERSON_VICTIM}', '${CHURCH_A}', 'Irmão Alvo', 'alvo@meuchamado.test', '11944440009', 'member');
    `);

    // 2. Criar conta do invasor que autodeclara o mesmo telefone da vítima em preferences
    await client.query(`
      INSERT INTO auth.users (id, email)
      VALUES ('${USER_IMPOSTOR}', 'invasor@meuchamado.test');
      INSERT INTO public.user_profiles (auth_user_id, display_name, preferences, status)
      VALUES ('${USER_IMPOSTOR}', 'Invasor Malicioso', '{"phone": "11944440009"}', 'active');
      INSERT INTO public.church_memberships (church_id, auth_user_id, role, status, is_primary, person_id, accepted_at)
      VALUES ('${CHURCH_A}', '${USER_IMPOSTOR}', 'viewer', 'active', true, NULL, now());
    `);

    // 3. Invasor tenta passar target_person_id da vítima diretamente
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_IMPOSTOR}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_IMPOSTOR}", "email": "invasor@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', '${PERSON_VICTIM}');`);
      },
      /Não é permitido vincular uma pessoa cujos dados comprovados de contato não correspondem/,
      "Telefone não-verificado NÃO deve permitir apropriação de cadastro alheio"
    );
    await client.query("ROLLBACK;");

    // 4. Invasor tenta chamar com target_person_id = NULL na esperança de auto-link pelo telefone
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_IMPOSTOR}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_IMPOSTOR}", "email": "invasor@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    const resNull = await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);

    // Deve ter criado um NOVO registro pessoal para o invasor, NUNCA usurpado a vítima
    assert.strictEqual(resNull.rows[0].status, "linked");
    assert.notStrictEqual(resNull.rows[0].person_id, PERSON_VICTIM, "Invasor NUNCA deve herdar person_id da vítima");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 4: Idempotência de chamadas subsequentes
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 4. Idempotência estrita (já vinculado)", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_DANILO}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_DANILO}", "email": "danilo.albino@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    // Contar pessoas antes da segunda chamada
    const countBeforeRes = await client.query(`SELECT count(*)::int as total FROM public.people WHERE church_id = '${CHURCH_A}';`);
    const countBefore = countBeforeRes.rows[0].total;

    // Chamar novamente com NULL
    const resRepeatNull = await client.query(`
      SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);
    `);
    assert.strictEqual(resRepeatNull.rows[0].status, "already_linked");
    assert.strictEqual(resRepeatNull.rows[0].person_id, daniloLinkedPersonId);

    // Chamar novamente com o próprio ID
    const resRepeatId = await client.query(`
      SELECT * FROM public.link_church_membership_person('${CHURCH_A}', '${daniloLinkedPersonId}');
    `);
    assert.strictEqual(resRepeatId.rows[0].status, "already_linked");
    assert.strictEqual(resRepeatId.rows[0].person_id, daniloLinkedPersonId);

    // Contar pessoas após chamadas repetidas
    const countAfterRes = await client.query(`SELECT count(*)::int as total FROM public.people WHERE church_id = '${CHURCH_A}';`);
    const countAfter = countAfterRes.rows[0].total;

    assert.strictEqual(countAfter, countBefore, "Idempotência NÃO deve gerar novos registros na tabela people");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 5: Concorrência real entre 2 conexões simultâneas
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 5. Concorrência real com duas conexões simultâneas", async () => {
  const client1 = new Client({ connectionString: PG_CONNECTION_STRING });
  const client2 = new Client({ connectionString: PG_CONNECTION_STRING });

  await client1.connect();
  await client2.connect();

  try {
    // Configurar variáveis de sessão em nível de conexão
    await client1.query(`SET request.jwt.claim.sub = '${USER_CONCURRENT}';`);
    await client1.query(`SET request.jwt.claims = '{"sub": "${USER_CONCURRENT}", "email": "concorrente@meuchamado.test"}';`);
    await client1.query("SET ROLE authenticated;");

    await client2.query(`SET request.jwt.claim.sub = '${USER_CONCURRENT}';`);
    await client2.query(`SET request.jwt.claims = '{"sub": "${USER_CONCURRENT}", "email": "concorrente@meuchamado.test"}';`);
    await client2.query("SET ROLE authenticated;");

    // Disparar ambas as queries simultaneamente sem bloco de transação manual
    // Cada chamada executa em sua própria transação atômica gerenciada pelo PostgreSQL
    const p1 = client1.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
    const p2 = client2.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);

    const [res1, res2] = await Promise.all([p1, p2]);

    const statuses = [res1.rows[0].status, res2.rows[0].status];
    assert.ok(
      statuses.includes("linked"),
      "Uma das conexões concorrentes deve vincular com status 'linked'"
    );
    assert.ok(
      statuses.includes("already_linked") || statuses.filter((s) => s === "linked").length === 1,
      "A segunda conexão concorrente deve serializar com 'already_linked' devido ao lock FOR UPDATE"
    );

    // Ambas as conexões devem apontar para o MESMO person_id
    assert.strictEqual(
      res1.rows[0].person_id,
      res2.rows[0].person_id,
      "Ambas as chamadas concorrentes devem resolver para o mesmo person_id sem criar registros duplicados"
    );

    // Resetar roles
    await client1.query("RESET ROLE;");
    await client2.query("RESET ROLE;");
  } finally {
    await client1.end();
    await client2.end();
  }
});

// -----------------------------------------------------------------------------
// Cenário 6: Usuário sem autenticação (anon e sessão sem JWT)
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 6. Rejeição de sessão anônima ou nula", async () => {
  await withClient(async (client) => {
    // 6a. Papel anon diretamente (EXECUTE revogado)
    await client.query("BEGIN;");
    await client.query("SET LOCAL ROLE anon;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
      },
      /permission denied for function link_church_membership_person/,
      "Role anon deve ter permissão negada no PostgreSQL"
    );
    await client.query("ROLLBACK;");

    // 6b. Role authenticated sem JWT claim (auth.uid() = null)
    await client.query("BEGIN;");
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
      },
      /Sessão não autenticada/,
      "Deve disparar exceção quando auth.uid() for nulo"
    );
    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 7: Usuário inativo / suspenso
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 7. Rejeição para usuário com vínculo inativo/suspenso", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_SUSPENDED}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_SUSPENDED}", "email": "suspenso@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
      },
      /Vínculo ativo com a igreja informada não encontrado/,
      "Deve rejeitar vinculação para membros com status 'suspended'"
    );

    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 8: Sincronização dos Dons pós-vínculo
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 8. Sincronização de Dons Espirituais e integridade referencial", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");

    // Criar participant para a pessoa de Danilo
    const participantRes = await client.query(`
      INSERT INTO public.participants (
        id, church_id, person_id, name, email, whatsapp
      )
      VALUES (
        gen_random_uuid(), '${CHURCH_A}', '${daniloLinkedPersonId}', 'Danilo Albino', 'danilo.albino@meuchamado.test', '11999990001'
      )
      RETURNING id;
    `);
    const participantId = participantRes.rows[0].id;

    // Inserir results referenciando participant_id e person_id
    const scoresJson = JSON.stringify({ sabedoria: 87, contribuicao: 67, evangelismo: 67 });
    const topGiftsJson = JSON.stringify(["sabedoria", "contribuicao", "evangelismo"]);
    const answersJson = JSON.stringify({ q1: 5, q2: 4, q3: 5 });

    const resultRes = await client.query(`
      INSERT INTO public.results (
        id, participant_id, person_id, church_id, scores, top_gifts, answers
      )
      VALUES (
        gen_random_uuid(), '${participantId}', '${daniloLinkedPersonId}', '${CHURCH_A}',
        '${scoresJson}'::jsonb, '${topGiftsJson}'::jsonb, '${answersJson}'::jsonb
      )
      RETURNING id;
    `);

    assert.ok(resultRes.rows[0].id, "Resultado de Dons inserido com sucesso");

    // Verificar se a consulta pastoral por person_id retorna o resultado de Danilo
    const queryRes = await client.query(`
      SELECT r.id, r.scores, r.top_gifts, p.full_name
      FROM public.results r
      JOIN public.people p ON p.id = r.person_id
      WHERE r.person_id = '${daniloLinkedPersonId}' AND r.church_id = '${CHURCH_A}';
    `);

    assert.strictEqual(queryRes.rows.length, 1);
    assert.deepStrictEqual(queryRes.rows[0].scores, { sabedoria: 87, contribuicao: 67, evangelismo: 67 });
    assert.strictEqual(queryRes.rows[0].full_name, "Danilo Albino");

    // Leonardo NÃO deve possuir nenhum resultado
    const leonardoResults = await client.query(`
      SELECT id FROM public.results WHERE person_id = '${PERSON_LEONARDO}';
    `);
    assert.strictEqual(leonardoResults.rows.length, 0, "Leonardo Casagrande não deve possuir resultados (zero vazamento)");

    await client.query("COMMIT;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 9: Prevenção de resultados duplicados (Upsert idempotente)
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 9. Prevenção de resultados duplicados via índice único", async () => {
  await withClient(async (client) => {
    // Obter participant_id de Danilo
    const partRes = await client.query(`
      SELECT id FROM public.participants WHERE person_id = '${daniloLinkedPersonId}';
    `);
    const participantId = partRes.rows[0].id;

    // Tentar segundo insert direto com mesmo participant_id sem ON CONFLICT -> Deve violar unique constraint
    await assert.rejects(
      async () => {
        await client.query(`
          INSERT INTO public.results (
            id, participant_id, person_id, church_id, scores, top_gifts, answers
          )
          VALUES (
            gen_random_uuid(), '${participantId}', '${daniloLinkedPersonId}', '${CHURCH_A}',
            '{}'::jsonb, '[]'::jsonb, '{}'::jsonb
          );
        `);
      },
      /unique constraint "results_participant_id_unique_idx"/,
      "Deve impedir duplicação de resultados para o mesmo participante"
    );

    // Executar Upsert idempotente (padrão da aplicação)
    await client.query(`
      INSERT INTO public.results (
        participant_id, person_id, church_id, scores, top_gifts, answers
      )
      VALUES (
        '${participantId}', '${daniloLinkedPersonId}', '${CHURCH_A}',
        '{"sabedoria": 90}'::jsonb, '["sabedoria"]'::jsonb, '{"q1": 5}'::jsonb
      )
      ON CONFLICT (participant_id) DO UPDATE
      SET scores = EXCLUDED.scores,
          top_gifts = EXCLUDED.top_gifts,
          answers = EXCLUDED.answers;
    `);

    // Contagem de resultados para Danilo deve continuar exatamente 1
    const totalDaniloResults = await client.query(`
      SELECT count(*)::int as total FROM public.results WHERE person_id = '${daniloLinkedPersonId}';
    `);
    assert.strictEqual(totalDaniloResults.rows[0].total, 1, "Deve existir exatamente 1 registro de resultado");
  });
});

// -----------------------------------------------------------------------------
// Cenário 10: Rollback e integridade dos dados pós-rollback
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 10. Rollback e integridade de dados pré e pós-migração", async () => {
  await withClient(async (client) => {
    // 10a. Executar o script oficial de Rollback
    const rollbackSql = fs.readFileSync(
      path.join(REPO_ROOT, "supabase", "proposed_rpc", "202610210001_link_church_membership_person_rollback.sql"),
      "utf8"
    );
    await client.query(rollbackSql);

    // 10b. Verificar que a função foi removida
    const checkFunc = await client.query(`
      SELECT proname FROM pg_proc WHERE proname = 'link_church_membership_person';
    `);
    assert.strictEqual(checkFunc.rows.length, 0, "A RPC deve ser removida após o rollback");

    // 10c. Verificar que o índice parcial foi removido
    const checkIndex = await client.query(`
      SELECT indexname FROM pg_indexes WHERE indexname = 'idx_church_memberships_unique_active_person';
    `);
    assert.strictEqual(checkIndex.rows.length, 0, "O índice único parcial deve ser removido após o rollback");

    // 10d. Verificar que todos os dados legítimos continuam 100% INTACTOS
    const checkDaniloCm = await client.query(`
      SELECT person_id FROM public.church_memberships 
      WHERE auth_user_id = '${USER_DANILO}' AND church_id = '${CHURCH_A}';
    `);
    assert.strictEqual(
      checkDaniloCm.rows[0].person_id,
      daniloLinkedPersonId,
      "O person_id vinculado de Danilo NÃO deve ser apagado pelo rollback"
    );

    const checkDaniloPerson = await client.query(`
      SELECT full_name FROM public.people WHERE id = '${daniloLinkedPersonId}';
    `);
    assert.strictEqual(
      checkDaniloPerson.rows[0].full_name,
      "Danilo Albino",
      "O registro da pessoa Danilo em public.people NÃO deve ser apagado pelo rollback"
    );

    const checkResults = await client.query(`
      SELECT id FROM public.results WHERE person_id = '${daniloLinkedPersonId}';
    `);
    assert.strictEqual(checkResults.rows.length, 1, "Os resultados de Dons NÃO devem ser afetados pelo rollback");

    // 10e. Reaplicar a migração para comprovar idempotência total
    const migrationSql = fs.readFileSync(
      path.join(REPO_ROOT, "supabase", "proposed_rpc", "202610210001_link_church_membership_person.sql"),
      "utf8"
    );
    await client.query(migrationSql);

    const recheckFunc = await client.query(`
      SELECT proname FROM pg_proc WHERE proname = 'link_church_membership_person';
    `);
    assert.strictEqual(recheckFunc.rows.length, 1, "A RPC deve ser recriada com sucesso após reapplying");
  });
});

// -----------------------------------------------------------------------------
// Cenário 11: Titularidade Comprovada — E-mail não confirmado rejeita vínculo explícito
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 11. E-mail não confirmado rejeita vínculo explícito (target_person_id)", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_UNCONFIRMED_EXP}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_UNCONFIRMED_EXP}", "email": "alvo.unconf@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', '${PERSON_UNCONFIRMED_EXP}');`);
      },
      /A vinculação a cadastro preexistente exige que o e-mail da conta de acesso esteja confirmado no Supabase Auth/,
      "Deve rejeitar vínculo a cadastro preexistente quando e-mail não estiver confirmado no Supabase Auth"
    );

    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 12: Titularidade Comprovada — E-mail não confirmado rejeita vínculo automático
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 12. E-mail não confirmado rejeita vínculo automático (target_person_id = NULL)", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_UNCONFIRMED_AUTO}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_UNCONFIRMED_AUTO}", "email": "alvo.unconf.auto@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
      },
      /Existe um cadastro com este e-mail, mas o e-mail da conta de acesso ainda não foi confirmado no Supabase Auth/,
      "Busca automática NÃO pode associar a cadastro pré-existente se titularidade de e-mail não foi confirmada"
    );

    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 13: Anti-Ambiguidade na busca automática
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 13. Múltiplos cadastros com mesmo e-mail bloqueiam associação automática", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_AMBIGUOUS}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_AMBIGUOUS}", "email": "duplicado@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    await assert.rejects(
      async () => {
        await client.query(`SELECT * FROM public.link_church_membership_person('${CHURCH_A}', NULL);`);
      },
      /Foram encontrados múltiplos cadastros com este e-mail nesta igreja. Resolução administrativa necessária./,
      "Deve bloquear associação automática quando houver ambiguidade no cadastro da igreja"
    );

    await client.query("ROLLBACK;");
  });
});

// -----------------------------------------------------------------------------
// Cenário 14: Proteção RLS de created_for_auth_user_id contra clientes comuns
// -----------------------------------------------------------------------------
test("Fase 75.6A - DB Real: Cenário 14. Proteção RLS de created_for_auth_user_id contra alteração por clientes comuns", async () => {
  await withClient(async (client) => {
    await client.query("BEGIN;");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${USER_IMPOSTOR}';`);
    await client.query(`SET LOCAL request.jwt.claims = '{"sub": "${USER_IMPOSTOR}", "email": "invasor@meuchamado.test"}';`);
    await client.query("SET LOCAL ROLE authenticated;");

    // Tentativa maliciosa de forjar proveniência created_for_auth_user_id diretamente na tabela people
    const updateResult = await client.query(`
      UPDATE public.people 
      SET metadata = jsonb_build_object('created_for_auth_user_id', '${USER_IMPOSTOR}')
      WHERE id = '${PERSON_LEONARDO}';
    `);

    assert.strictEqual(
      updateResult.rowCount,
      0,
      "Clientes comuns via role authenticated NÃO devem conseguir atualizar metadata de people (RLS bloqueia UPDATE)"
    );

    await client.query("ROLLBACK;");
  });
});
