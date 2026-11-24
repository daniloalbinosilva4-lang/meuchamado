# EXECUÇÃO — PACOTE 75.71.7
## PRÉ-APROVAÇÃO DA MIGRAÇÃO DE DONS E PREPARAÇÃO DO DEPLOY CONSOLIDADO

**Data:** 05/11/2026  
**Ambiente de Homologação:** Web Staging (`https://meuchamado-staging.vercel.app`)  
**Supabase Staging:** `shdtswqrwrqyzrcvwcgu`  
**Supabase Produção:** `tzhtvtgzxlfdmeupcgpg` (**PRESERVADO — INALTERADO**)  
**Igreja de Homologação:** Teste Church (`91b66075-0300-461f-a731-4f2f337f8332`)  
**Participante Proprietário:** Danilo Albino da Silva (`adc3b470-ba21-4e16-9a27-ea298d8c178c`)

---

## 1. PARECER TÉCNICO OFICIAL

### Parecer da Migração: **APTO PARA APLICAÇÃO SUPERVISIONADA EM STAGING**
### Parecer do Deploy Web: **APTO PARA PUBLICAÇÃO CONTROLADA NA WEB STAGING**

**Condição de Sucesso:** A aplicação da migração no Supabase Staging DEVE preceder a tentativa de sincronização remota do Teste de Dons, pois a procedure canônica `complete_spiritual_gifts_assessment` depende da existência do tipo de evento no catálogo para concluir sua transação atômica.

---

## 2. CONTEÚDO E CAMINHOS EXATOS DOS ARQUIVOS

### 2.1. Arquivo de Migração Idempotente
- **Caminho:** `C:\Projetos\Meu-Chamado-Codex\supabase\proposed_migrations\202611050001_ensure_spiritual_gifts_journey_event_type.sql`
- **Conteúdo Exato:**
```sql
-- ==============================================================================
-- Migração: 202611050001_ensure_spiritual_gifts_journey_event_type.sql
-- Módulo: Teste de Dons Espirituais / Jornada Ministerial
-- Finalidade: Assegurar a existência do tipo de evento canônico de sistema
--             'spiritual_gifts_test_completed' em public.journey_event_types,
--             garantindo a integridade transacional de complete_spiritual_gifts_assessment.
-- Status: PREPARADA LOCALMENTE (NÃO APLICADA REMOTAMENTE SEM AUTORIZAÇÃO)
-- ==============================================================================

BEGIN;

INSERT INTO public.journey_event_types (
  id,
  church_id,
  internal_key,
  display_name,
  description,
  category,
  icon_name,
  color_hex,
  affects_journey,
  is_system,
  is_active,
  settings,
  created_at,
  updated_at
)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  NULL,
  'spiritual_gifts_test_completed',
  'Teste de Dons concluído',
  'Registro oficial de conclusão do Teste de Dons Espirituais.',
  'journey',
  'Sparkles',
  '#C4A35A',
  false,
  true,
  true,
  '{}'::jsonb,
  now(),
  now()
)
ON CONFLICT (internal_key) WHERE (church_id IS NULL)
DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  icon_name = EXCLUDED.icon_name,
  color_hex = EXCLUDED.color_hex,
  is_system = true,
  is_active = true,
  updated_at = now();

COMMIT;
```

### 2.2. Arquivo de Rollback Seguro
- **Caminho:** `C:\Projetos\Meu-Chamado-Codex\supabase\rollback\202611050001_ensure_spiritual_gifts_journey_event_type_rollback.sql`
- **Conteúdo Exato:**
```sql
-- ==============================================================================
-- Rollback: 202611050001_ensure_spiritual_gifts_journey_event_type_rollback.sql
-- Módulo: Teste de Dons Espirituais / Jornada Ministerial
-- Finalidade: Reverter o registro de sistema 'spiritual_gifts_test_completed'
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_type_id uuid;
  v_count integer;
BEGIN
  SELECT id INTO v_type_id
  FROM public.journey_event_types
  WHERE church_id IS NULL
    AND internal_key = 'spiritual_gifts_test_completed';

  IF v_type_id IS NOT NULL THEN
    SELECT count(*) INTO v_count
    FROM public.journey_events
    WHERE event_type_id = v_type_id;

    IF v_count = 0 THEN
      DELETE FROM public.journey_event_types WHERE id = v_type_id;
    ELSE
      UPDATE public.journey_event_types
      SET is_active = false, updated_at = now()
      WHERE id = v_type_id;
    END IF;
  END IF;
END $$;

COMMIT;
```

---

## 3. AUDITORIA READ-ONLY NO SUPABASE STAGING

Consultas executadas em modo estrito de leitura via Supabase CLI (`db query --linked`):

1. **Estrutura de `public.journey_event_types`:**
   - Constraints ativas: `journey_event_types_pkey` (PRIMARY KEY sobre `id`), `journey_event_types_church_id_fkey` (FOREIGN KEY sobre `church_id`).
   - Índices de unicidade:
     - `journey_event_types_system_key_unique_idx`: `CREATE UNIQUE INDEX ... ON public.journey_event_types USING btree (internal_key) WHERE (church_id IS NULL)`.
     - **Conclusão:** A cláusula `ON CONFLICT (internal_key) WHERE (church_id IS NULL)` da migração casa com exatidão matemática com o índice físico existente no banco.
2. **Ausência do Registro:**
   - Consulta: `SELECT id FROM public.journey_event_types WHERE internal_key = 'spiritual_gifts_test_completed';`
   - Retorno: `0 rows`. O registro oficial de fato não existe no catálogo de Staging.
3. **Estrutura e RLS da tabela `public.lifes`:**
   - Confirmada a existência prévia das tabelas `public.lifes` e `public.life_members` no schema de Staging.
   - Colunas confirmadas: `id`, `church_id`, `name`, `leader_person_id`, `co_leader_person_id`, `neighborhood`, `meeting_day`, `meeting_time`, `is_active`, `metadata`.
   - Política RLS confirmada: `lifes_modify_isolation` para `authenticated` com verificação de perfil `owner`, `administrator`, `pastor`, `leader`.
   - A Server Action `createLifeAction` casa **100% com o schema e as permissões ativas em Staging**.

---

## 4. EVIDÊNCIAS DE TESTES E LIMITAÇÕES

### 4.1. Registro de Limitação do PostgreSQL Descartável
- **Limitação:** O daemon local do Docker Desktop não estava ativo no ambiente Windows (`failed to connect to the docker API`).
- **Tratamento:** Registra-se com total transparência que o teste não foi executado em container descartável PostgreSQL, e que a validação técnica foi suprida por:
  1. Auditoria direta e estática dos índices e constraints no banco remoto em leitura.
  2. Suítes contratuais automatizadas em Node.js (`node:test`).
  3. Verificação sintática e de cláusulas de conflito.

### 4.2. Resultados dos Testes Locais
1. **Suíte de Dons e Migração (`tests/fase75-71-5-gifts-sync.test.ts`):**
   - 6/6 testes aprovados (validações estritas, integridade de `localStorage`, idempotência, ausência de mojibake, exclusão de bypass em TypeScript e contratos da migração/rollback).
2. **Suíte de Lifes / Pequenos Grupos (`tests/lifes.test.ts`):**
   - 6/6 testes aprovados (modelos de `LifeGroup`, validação de `createLifeAction`, isolamento por `church_id` e controle RBAC).
3. **Typecheck TypeScript (`tsc --noEmit`):**
   - 0 erros em todos os arquivos da aplicação.
4. **Suíte Completa de Regressão (`npm test`):**
   - 462/462 testes aprovados (0 falhas).
5. **Build de Produção Web Local (`npm run build`):**
   - Compilado com Turbopack em 20.1s com sucesso total (todas as 19 páginas e rotas geradas perfeitamente).

---

## 5. VERIFICAÇÃO DAS QUATRO CORREÇÕES CONSOLIDADAS

| Item | Problema Original | Correção Implementada | Arquivos Modificados |
| :--- | :--- | :--- | :--- |
| **1. Dons** | HTTP 503/500 na sincronização e mojibake na tela `/resultado` | Procedura oficial mantida como caminho único (sem bypass TypeScript ad-hoc); migração preparada; eliminação de todos os caracteres mojibake | `src/app/api/public-test/finish/route.ts`, `src/app/resultado/page.tsx` |
| **2. Login** | Login exigia F5 para carregar estado autenticado | Substituição de `router.replace` suave por `window.location.assign(redirectTo)`, enviando os cookies de sessão recém-gravados ao servidor de imediato | `src/app/entrar/LoginForm.tsx` |
| **3. Lifes** | Módulo de Lifes sem formulário de cadastro | Criação da Server Action `createLifeAction`, componente `LifeForm.tsx` com termos dinâmicos e integração em `lifes/page.tsx` | `src/app/lifes/actions.ts`, `src/components/lifes/LifeForm.tsx`, `src/app/lifes/page.tsx`, `tests/lifes.test.ts` |
| **4. Contraste** | Botão "Experimentar o teste" branco sobre fundo claro | Criação da variante `"outline-light"` no design system e aplicação na seção escura da landing page (WCAG AAA) | `src/components/ui/Button.tsx`, `src/app/page.tsx` |

---

## 6. MECANISMO DE RETENTATIVA E PRESERVAÇÃO DE DADOS

- **Preservação no Navegador:** A função `readPendingFinishRequest` recupera do `localStorage` do dispositivo:
  - `meuchamado_participant_id` (`adc3b470-ba21-4e16-9a27-ea298d8c178c`)
  - `meuchamado_assessment_token` (`9663e837-bc0e-4a6c-988c-6b733a8b9aa3`)
  - `meuchamado_results` (90 respostas originais, 18 pontuações incluindo Liderança 73% e Evangelismo 67%, 18 dons ordenados).
- **Ressalva Técnica:** Nenhum dado do navegador do proprietário foi ou poderia ser verificado remotamente sem uma requisição HTTP enviada pelo próprio cliente; a garantia apoia-se no código inalterado do cliente que mantém o estado pendente até receber resposta 200 do servidor.

---

## 7. ORDEM SEGURA PARA PUBLICAÇÃO (CHECKLIST)

Para garantir integridade total sem qualquer janela de inconsistência:

1. **Passo 1 (Banco Staging):** Aplicar a migração `202611050001_ensure_spiritual_gifts_journey_event_type.sql` no Supabase Staging (`shdtswqrwrqyzrcvwcgu`).
2. **Passo 2 (Verificação de Banco):** Executar `SELECT id FROM public.journey_event_types WHERE internal_key = 'spiritual_gifts_test_completed';` e confirmar que retorna 1 registro ativo.
3. **Passo 3 (Deploy Web Staging):** Executar o deploy no projeto Vercel `meuchamado-staging` com o processo isolado e seguro.
4. **Passo 4 (Homologação Humana da Sincronização):**
   - O proprietário abre o mesmo navegador em que realizou o teste.
   - Acessa `https://meuchamado-staging.vercel.app/resultado`.
   - Clica no botão **"Tentar novamente"**.
   - A requisição chamará `/api/public-test/finish` -> RPC `complete_spiritual_gifts_assessment`.
   - A procedure encontrará o tipo de evento, gravará em `public.results`, atualizará `public.participants` e criará o evento em `public.journey_events`.
   - A barra de aviso pendente sumirá e a sincronização estará confirmada.
5. **Passo 5 (Homologação das Demais Telas):**
   - Testar login em `/entrar` e verificar redirecionamento imediato sem F5.
   - Acessar `/lifes` e cadastrar um grupo teste com `LifeForm`.
   - Acessar a landing page e validar o contraste visual do botão "Experimentar o teste".

---

## 8. PROCEDIMENTO DE RECUPERAÇÃO EM CASO DE FALHA

Caso ocorra qualquer erro inesperado durante o deploy:
1. **Falha na Migração:**
   - Executar o script de rollback `202611050001_ensure_spiritual_gifts_journey_event_type_rollback.sql`.
   - Nenhuma tabela de congregação, membro ou resultado é impactada.
2. **Falha no Deploy Web:**
   - Reverter o deployment na Vercel para o build anterior aprovado.
   - Os dados locais do teste de Danilo continuam seguros no navegador do cliente (o `localStorage` não é limpo em caso de falha de requisição).
3. **Produção:**
   - Permanece 100% isolada e inalterada, sem qualquer risco de contaminação.
