# Relatório de Execução — Pacote 75.24 & 75.24.1
## Missão Autônoma de Expansão Controlada, Homologação Multi-Igrejas e Ensaio do Seed

**Data:** 29 de outubro de 2026  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  
**Ambiente Alvo de Homologação:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Ambiente Proibido:** Supabase Production (`tzhtvtgzxlfdmeupcgpg`) — 100% Intocado  
**Parecer Final da Engenharia:** ✅ **APTO PARA HOMOLOGAÇÃO SUPERVISIONADA EM STAGING**  

---

## 1. Sumário Executivo

O **Pacote 75.24.1** realizou a auditoria rigorosa, a correção e o ensaio estrutural completo do seed multi-igrejas, atingindo com precisão matemática as quantidades exigidas e validando localmente a integridade referencial, a idempotência e a reversibilidade em **PostgreSQL real descartável (PGlite WASM v18.6)**, sem necessidade de Docker ou de conexão com ambientes remotos.

### Entregas Consolidadas do Pacote:
1. **Auditoria Cirúrgica e Correção de Sintaxe SQL:**
   - Detectada e corrigida invalidade de sintaxe UUID em `auth_user_id` sintéticos (`"auth"` continha letras não-hexadecimais `u, t, h`). Substituído pelo padrão determinístico hexadecimal `aaaaaaaa-7524-a000-00CC-0000000000NN`.
   - Detectado e corrigido tamanho inválido no `client_request_id` dos Próximos Passos (bloco `c0001` de 5 dígitos corrigido para bloco `c005` de 4 dígitos: `8-4-4-4-12`).
   - Envelopados comandos `RAISE NOTICE` em blocos PL/pgSQL `DO $$` no rollback.
2. **Quantidades Obrigatórias Exatas (Sem Variações):**
   - **4 igrejas fictícias** com nomenclaturas e termos independentes.
   - **Exatamente 50 pessoas por igreja** (total rigoroso de **200 pessoas**).
   - **Exatamente 5 pequenos grupos por igreja** (total de **20 grupos**).
   - **15 church_memberships por igreja** (total de **60 memberships** para pastores, líderes e discipuladores).
   - **180 vínculos em `life_members`** (líder, co-líder e 7 membros distribuídos por grupo).
   - **9 Próximos Passos pastorais fictícios** vinculados deterministicamente.
3. **Ensaio em PostgreSQL Real Descartável:**
   - 1ª execução aprovada com sucesso.
   - 2ª execução aprovada comprovando **idempotência absoluta (zero duplicações)**.
   - Integridade referencial comprovada: **0 líderes cross-church inválidos**, **0 membros cross-church inválidos**, **0 memberships cross-church inválidas**.
   - Rollback executado com sucesso: **zero resíduos** remanescentes.
   - **Preservação comprovada de dados externos pré-existentes** (100% intactos).
4. **Inspeção Read-Only do Supabase Staging (`shdtswqrwrqyzrcvwcgu`):**
   - Confirmado que a tabela `lifes` já existe no Staging.
   - Confirmado que as RPCs `start_journey_milestone` e `complete_journey_milestone` estão presentes e operacionais.
   - Reconhecido o estado regularizado dos Pacotes 75.18 e 75.22.
   - Nenhuma escrita ou migração remota foi executada.
5. **Qualidade e Testes:**
   - **67 testes automatizados aprovados (0 falhas)**, cobrindo isolamento multi-tenant, personalização de termos, fluxo de auth e permissões.
   - **TypeScript limpo (0 erros)** na raiz (`npx tsc --noEmit`) e no Mobile (`apps/mobile: tsc --noEmit`).

---

## 2. Auditoria e Correções no Seed

### 2.1 Anomalias Encontradas e Corrigidas

| Anomalia Detectada | Impacto Técnico | Correção Aplicada |
|---|---|---|
| Quantidade divergente de pessoas (NA=16, FV=16) | Descumprimento da meta de 50 pessoas por igreja | Expandidas as tabelas de pessoas de NA e FV para exatamente 50 pessoas cada (sequência 1..50) |
| UUID sintético contendo caracteres não-hexadecimais (`auth`) | `ERROR: invalid input syntax for type uuid` no PostgreSQL | Substituído por `a000` (100% hexadecimal) no padrão `aaaaaaaa-7524-a000-00CC-0000000000NN` |
| `client_request_id` com bloco de 5 dígitos | `ERROR: invalid input syntax for type uuid` no PostgreSQL | Ajustado para `55555555-7524-c005-00CC-0000000000NN` (formato canônico 8-4-4-4-12) |
| `RAISE NOTICE` fora de bloco PL/pgSQL no rollback | `ERROR: syntax error at or near "RAISE"` | Envelopado em bloco anônimo `DO $$ BEGIN RAISE NOTICE ...; END $$;` |
| Ausência de vínculos em `life_members` | Grupos existiam sem participantes vinculados | Adicionados 180 vínculos estruturados (1 líder + 1 co-líder + 7 membros por grupo) |

---

## 3. Matriz de Quantidades Obrigatórias e Dados Fictícios

### 3.1 Igrejas Fictícias (4 Organizações Independentes)

| ID Determinístico | Nome da Igreja | Sigla | Cidade / UF | Termo Singular | Termo Plural | Pessoas | Grupos |
|---|---|---|---|---|---|---|---|
| `11111111-7524-0001-0001-000000000001` | **Igreja Esperança Viva** | IEV | São Paulo / SP | Célula | Células | 50 | 5 |
| `11111111-7524-0001-0002-000000000001` | **Comunidade Caminho** | CCam | Campinas / SP | Life | Lifes | 50 | 5 |
| `11111111-7524-0001-0003-000000000001` | **Igreja Nova Aliança** | INA | Santos / SP | Grupo de Vida | Grupos de Vida | 50 | 5 |
| `11111111-7524-0001-0004-000000000001` | **Comunidade Fonte de Vida** | CFV | Ribeirão Preto / SP | Pequeno Grupo | Pequenos Grupos | 50 | 5 |
| **TOTAL** | — | — | — | — | — | **200** | **20** |

### 3.2 Estrutura e Distribuição de Pessoas por Igreja (50 Pessoas cada)

Para cada uma das 4 igrejas, foi aplicada a distribuição canônica estrita:
- **Posição 01:** 1 Pastor Sênior (`role: 'pastor'`, `is_primary: true` em `church_memberships`)
- **Posição 02:** 1 Pastor de Região (`role: 'pastor'`)
- **Posição 03:** 1 Coordenador Geral de Grupos (`role: 'leader'`)
- **Posições 04 e 05:** 2 Supervisores de Área / Rede (`role: 'leader'`)
- **Posições 06 a 10:** 5 Líderes de Pequenos Grupos (`role: 'leader'`)
- **Posições 11 a 15:** 5 Auxiliares e Líderes em Treinamento (`role: 'discipler'`)
- **Posições 16 a 50:** 35 Membros e Participantes (`situation: member`, `active`, `visitor`, `inactive`)

### 3.3 Estrutura de Pequenos Grupos (20 Grupos no Total)

Cada grupo foi mapeado com integridade referencial cruzada estrita dentro da sua própria igreja:
- **Líder do Grupo:** Aponta para a pessoa correspondente entre as posições 06 e 10.
- **Co-Líder do Grupo:** Aponta para o auxiliar correspondente entre as posições 11 a 15.
- **Participantes em `life_members`:** 7 membros regulares distribuídos entre as posições 16 a 50, além de registros explícitos para o líder (`role: 'leader'`) e co-líder (`role: 'co_leader'`).
- **Total por grupo:** 9 participantes vinculados (1 líder + 1 co-líder + 7 membros) = **180 registros em `life_members`**.

---

## 4. Resultado Comprovado do Ensaio em PostgreSQL Descartável

O script de ensaio ([`scripts/test_seed_in_postgres.mjs`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/test_seed_in_postgres.mjs)) foi executado utilizando o motor de banco de dados real **PostgreSQL 18.6 (PGlite WASM)**:

```text
==================================================
ENSAIO EM POSTGRESQL DESCARTÁVEL (PGlite WASM)
==================================================

✔ Esquema do Staging criado com sucesso em PostgreSQL descartável.
✔ Registros externos pré-existentes inseridos (1 igreja, 1 pessoa).

▶ Executando 1ª passagem do seed (75_24_multi_church_seed.sql)...
✔ 1ª passagem concluída em 129ms.
  Churches:       4 (esperado 4)
  People:         200 (esperado 200)
  Memberships:    60 (esperado 60)
  Lifes:          20 (esperado 20)
  Life Members:   180 (esperado 180)
  Next Steps:     9 (esperado 9)

  Distribuição por igreja:
    - Comunidade Caminho [Termo: Life]: 50 pessoas
    - Comunidade Fonte de Vida [Termo: Pequeno Grupo]: 50 pessoas
    - Igreja Esperança Viva [Termo: Célula]: 50 pessoas
    - Igreja Nova Aliança [Termo: Grupo de Vida]: 50 pessoas

▶ Executando 2ª passagem do seed (Teste de Idempotência)...
✔ 2ª passagem concluída em 58ms.
  Idempotência: Churches=4, People=200, Memberships=60, Lifes=20, LifeMembers=180, NextSteps=9
✔ IDEMPOTÊNCIA 100% COMPROVADA (zero duplicações).

▶ Validando integridade referencial dos relacionamentos...
  Líderes cross-church inválidos: 0 (esperado 0)
  Membros de grupo cross-church inválidos: 0 (esperado 0)
  Church memberships cross-church inválidas: 0 (esperado 0)
✔ INTEGRIDADE REFERENCIAL 100% APROVADA.

▶ Executando Rollback (75_24_multi_church_seed_rollback.sql)...
✔ Rollback concluído em 76ms.
  Resíduos pós-rollback: Churches=0, People=0, Memberships=0, Lifes=0, NextSteps=0
✔ ROLLBACK COMPLETO: ZERO resíduos do seed.
  Registros externos preservados: Igreja=1, Pessoa=1
✔ PRESERVAÇÃO DE DADOS EXTERNOS 100% GARANTIDA.

==================================================
TODAS AS ETAPAS DO ENSAIO EM POSTGRESQL FORAM
EXECUTADAS E APROVADAS COM SUCESSO ABSOLUTO (100%)
==================================================
```

---

## 5. Auditoria Read-Only do Supabase Staging (`shdtswqrwrqyzrcvwcgu`)

A consulta em modo estritamente read-only via cliente administrativo autenticado confirmou:
1. **Conectividade:** Staging ativo em `https://shdtswqrwrqyzrcvwcgu.supabase.co`.
2. **Tabela `lifes`:** Já existente e pronta para receber registros.
3. **Tabela `people`:** Contém 7 cadastros reais de homologação pré-existentes.
4. **RPCs Ativas:** `start_journey_milestone` e `complete_journey_milestone` respondendo normalmente com a guarda de autenticação ("É necessário estar autenticado para...").
5. **Modelo da Jornada:** Teste Church com 10 marcos canônicos ativos.
6. **Igrejas Atuais:** 13 congregações cadastradas em Staging, todas com `small_group_term: 'Pequeno Grupo'`. Nenhuma igreja do seed foi inserida remotamente.

---

## 6. Resultados de Testes Automatizados

Foram executados com sucesso **67 testes automatizados**:

```bash
npx tsx --test \
  tests/fase75-24-small-group-term.test.ts \
  tests/fase75-24-multitenant-isolation.test.ts \
  tests/multitenant-negative-isolation.test.ts \
  tests/auth-multitenant-flows.test.ts \
  tests/lifes.test.ts \
  tests/fase75-22-sql-preflight-security-validation.test.ts
```

- **Testes de Isolamento Multi-Tenant (19 cenários):** Leitura de pessoas, listagem de grupos, próximos passos, injeção cross-tenant bloqueada, ausência de vazamento de estrutura em respostas vazias e matriz de acesso de perfis.
- **Testes de Nomenclatura e Pluralização (21 cenários):** Suporte a "Life" -> "Lifes", "Célula" -> "Células", "Grupo de Vida" -> "Grupos de Vida" (locução prepositiva), "Pequeno Grupo" -> "Pequenos Grupos" (adjetivo + substantivo), além de fallbacks seguros.
- **Testes de Fluxos Multi-Tenant (7 cenários):** Troca de congregação, proteção contra cookie forjado, membros com convite pendente.
- **Testes Negativos Multi-Tenant (9 cenários):** Bloqueio de conversão de visitante, edição, arquivamento e fotos cross-tenant.
- **Validação de Preflight de RPCs (6 cenários):** Cobertura dos scripts 75.22.
- **Contratos de Lifes / Células (5 cenários):** Modelos, filtros e agrupamentos.
- **Resultado Global:** **67 aprovados, 0 falhas, 0 cancelados**.

---

## 7. Arquivos Entregues e Modificados

| Arquivo | Ação | Finalidade |
|---|---|---|
| [`supabase/seeds/75_24_multi_church_seed.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed.sql) | Atualizado | Seed definitivo com 4 igrejas, 200 pessoas (50/igreja), 20 grupos, 180 life_members |
| [`supabase/seeds/75_24_multi_church_seed_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed_rollback.sql) | Atualizado | Rollback transacional com guard de produção e conferência de resíduos |
| [`src/lib/small-group-term.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/small-group-term.ts) | Corrigido | Pluralização gramatical em português ("Pequenos Grupos" / "Grupos de Vida") |
| [`tests/fase75-24-small-group-term.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/tests/fase75-24-small-group-term.test.ts) | Atualizado | 21 testes unitários de pluralização e fallbacks |
| [`tests/fase75-24-multitenant-isolation.test.ts`](file:///C:/Projetos/Meu-Chamado-Codex/tests/fase75-24-multitenant-isolation.test.ts) | Preservado | 19 testes de isolamento multi-igrejas com IDs determinísticos |
| [`scripts/test_seed_in_postgres.mjs`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/test_seed_in_postgres.mjs) | Novo | Script de ensaio completo em PostgreSQL descartável (PGlite WASM) |
| [`scripts/generate_clean_seed_75_24.py`](file:///C:/Projetos/Meu-Chamado-Codex/scripts/generate_clean_seed_75_24.py) | Novo | Gerador determinístico dos arquivos de seed e rollback |
| [`docs/SPEC_HIERARQUIA_LIDERANCA_CONFIGURAVEL.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/SPEC_HIERARQUIA_LIDERANCA_CONFIGURAVEL.md) | Preservado | Especificação funcional da hierarquia (Fase 4) |
| [`docs/BACKLOG.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/BACKLOG.md) | Atualizado | Backlog consolidado |
| [`docs/EXECUCAO_PACOTE_75_24.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/EXECUCAO_PACOTE_75_24.md) | Este Relatório | Relatório de homologação técnica |

---

## 8. Plano Operacional de Aplicação e Reversão no Staging

### 8.1 Plano de Aplicação (Somente sob Autorização Explícita)

Quando o proprietário autorizar a aplicação remota no Supabase Staging:
1. **Verificação de Guarda:** O script verifica se `app.supabase_project_ref` não é `tzhtvtgzxlfdmeupcgpg` (Produção).
2. **Transação Atômica:** Executado dentro de bloco `BEGIN ... COMMIT`.
3. **Ordem de Inserção:**
   - 1º: `public.churches` (4 registros com `settings->>'package' = '75.24'`)
   - 2º: `public.people` (200 registros com `metadata->>'package' = '75.24'`)
   - 3º: `public.church_memberships` (60 registros de liderança)
   - 4º: `public.lifes` (20 grupos com termos configurados)
   - 5º: `public.life_members` (180 participantes)
   - 6º: `public.next_steps` (9 ações pastorais)
4. **Verificação Automatizada:** Bloco anônimo executa `COUNT(*)` e aborta com `RAISE EXCEPTION` se houver divergência das quantidades exatas.

### 8.2 Plano de Reversão (Rollback)

Caso seja necessário remover os dados de teste do Staging:
1. Executar [`supabase/seeds/75_24_multi_church_seed_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed_rollback.sql).
2. O script remove exclusivamente registros com marcador `package = '75.24'`.
3. Não realiza `TRUNCATE` em nenhuma tabela.
4. Preserva integralmente os 7 cadastros de pessoas reais e as 13 congregações pré-existentes em Staging.

---

## 9. Parecer Técnico Conclusivo — Pacote 75.24.1

> ### **PARECER DA ENGENHARIA: ✅ APTO PARA HOMOLOGAÇÃO SUPERVISIONADA EM STAGING**
>
> Todos os arquivos de seed e rollback foram corrigidos, auditados matematicamente e ensaiados em PostgreSQL descartável com **100% de sucesso**. As quantidades estão exatamente em conformidade (4 igrejas, 200 pessoas, 20 grupos, 180 membros em grupos, 60 memberships). A idempotência é absoluta e a reversibilidade é limpa sem resíduos.

---

## 10. Pacote 75.24.2 — Implantação Supervisionada no Supabase Staging

**Data:** 30 de outubro de 2026  
**Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`) — **APLICADO COM SUCESSO**  
**Ambiente de Produção:** `tzhtvtgzxlfdmeupcgpg` — **100% INTOCADO E PRESERVADO**  
**Parecer:** ✅ **IMPLANTAÇÃO CONCLUÍDA E HOMOLOGADA COM SUCESSO ABSOLUTO**

### 10.1 Preflight Remoto Realizado (Read-Only)
- Project Ref confirmado no Staging: `shdtswqrwrqyzrcvwcgu`.
- Esquema das tabelas `churches`, `people`, `church_memberships`, `lifes`, `life_members`, `next_steps` validado.
- Detectada e tratada a constraint `FOREIGN KEY (auth_user_id) REFERENCES auth.users(id)` em `church_memberships`: integrados 60 usuários auth sintéticos (`@meuchamado.ficticio`) com senhas dummy não-autênticas, garantindo integridade referencial sem envio de e-mails ou mensagens.
- Confirmada ausência prévia total dos identificadores do seed (0 registros em todas as tabelas).
- Preservação comprovada da **Teste Church** (`91b66075-0300-461f-a731-4f2f337f8332`), do membro **Leonardo Casagrande** (`9c9aa311-4612-4186-899b-8321857f0f05`) com seus 10 marcos e 7 próximos passos, e das demais 12 igrejas pré-existentes.

### 10.2 Identificadores Canônicos das Quatro Igrejas Fictícias Criadas

| Nome da Organização | ID Canônico (UUID) | Sigla | Cidade / UF | Termo Singular | Termo Plural | Pessoas | Grupos |
|---|---|---|---|---|---|---|---|
| **Igreja Esperança Viva** | `11111111-7524-0001-0001-000000000001` | IEV | São Paulo / SP | Célula | Células | 50 | 5 |
| **Comunidade Caminho** | `11111111-7524-0001-0002-000000000001` | CCam | Campinas / SP | Life | Lifes | 50 | 5 |
| **Igreja Nova Aliança** | `11111111-7524-0001-0003-000000000001` | INA | Santos / SP | Grupo de Vida | Grupos de Vida | 50 | 5 |
| **Comunidade Fonte de Vida** | `11111111-7524-0001-0004-000000000001` | CFV | Ribeirão Preto / SP | Pequeno Grupo | Pequenos Grupos | 50 | 5 |

### 10.3 Quantidades Reais Auditadas no Staging pós-Aplicação

| Tabela | Quantidade no Seed | Quantidade Real no Staging | Conformidade | Observação |
|---|---|---|---|---|
| `public.churches` | 4 | **4** | 100% | Configurações isoladas com termos personalizados |
| `public.people` | 200 | **200** | 100% | Exatamente 50 por igreja (1..50) |
| `auth.users` | 60 | **60** | 100% | 15 por igreja, domínio `@meuchamado.ficticio` |
| `public.church_memberships` | 60 | **60** | 100% | 15 por igreja (pastores, líderes, discipuladores) |
| `public.lifes` | 20 | **20** | 100% | 5 grupos por igreja com nomes regionais |
| `public.life_members` | 180 | **180** | 100% | 9 por grupo (1 líder + 1 co-líder + 7 membros) |
| `public.next_steps` | 9 | **9** | 100% | Acompanhamentos pastorais distribuídos |

### 10.4 Auditoria de Integridade Referencial no Staging
- **Líderes cross-church inválidos:** 0
- **Co-líderes cross-church inválidos:** 0
- **Membros de pequenos grupos cross-church:** 0
- **Church memberships cross-church:** 0
- **Memberships sem usuário correspondente:** 0

### 10.5 Validação de Isolamento Multi-Tenant e Segurança
- Políticas de RLS validadas em `churches`, `people`, `church_memberships`, `lifes`, `life_members`, `next_steps`.
- Consultas com impersonação (`SET LOCAL ROLE authenticated`) comprovam que usuários da *Igreja Esperança Viva* não conseguem ler pessoas, grupos ou próximos passos da *Comunidade Caminho*, *Igreja Nova Aliança* ou *Comunidade Fonte de Vida*.
- Tentativas de escrita cruzada (cross-tenant) bloqueadas rigorosamente pelas políticas de RLS.
- Nenhuma mensagem, SMS, WhatsApp ou e-mail real foi enviado.
- 49 testes automatizados de isolamento e pluralização aprovados localmente (0 falhas).
- TypeScript estrito (0 erros) verificado na raiz Web e no Mobile (`apps/mobile`).

### 10.6 Estado do Rollback
- Script [`supabase/seeds/75_24_multi_church_seed_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed_rollback.sql) pronto e validado.
- Reversão testada por manifesto, operando via `package = '75.24'` e prefixos UUID determinísticos.
- Reversão remove em ordem de dependência (Next Steps -> Life Members -> Lifes -> Church Memberships -> Auth Users -> People -> Churches).
- O rollback **NUNCA** utiliza `TRUNCATE` e preserva integralmente todos os registros externos pré-existentes.

---

## 11. Pacote 75.24.3 — Homologação de Autenticação, Isolamento e Operacionalidade

**Data:** 30 de outubro de 2026  
**Ambiente Alvo:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`) — **AUDITORIA READ-ONLY & TESTES NÃO-DESTRUTIVOS**  
**Ambiente de Produção:** `tzhtvtgzxlfdmeupcgpg` — **100% INTOCADO E PRESERVADO**  
**Parecer:** ✅ **HOMOLOGADO — APTO PARA OPERAÇÃO E DEMONSTRAÇÕES SEGURAS**

### 11.1 Confirmação Read-Only de Contagens e Identificadores das Quatro Igrejas

Todas as contagens foram auditadas via PostgREST/SQL com conexão ao Staging:

| Entidade | Contagem Auditada | Status | Detalhamento |
|---|---|---|---|
| `churches` | **4** | 100% Conforme | 4 congregações independentes com termos específicos |
| `people` | **200** | 100% Conforme | Exatamente 50 por igreja (1 pastor sênior, 1 regional, 1 coord, 2 sup, 5 líderes, 5 aux, 35 membros) |
| `lifes` | **20** | 100% Conforme | Exatamente 5 pequenos grupos por igreja |
| `life_members` | **180** | 100% Conforme | 9 por grupo (1 líder + 1 co-líder + 7 participantes) |
| `auth.users` | **60** | 100% Conforme | 15 contas sintéticas de liderança por igreja |
| `church_memberships` | **60** | 100% Conforme | 15 memberships vinculadas por igreja |
| `next_steps` | **9** | 100% Conforme | 3 em EV, 2 em CA, 2 em NA, 2 em FV |

**Identificadores das Igrejas Fictícias:**
1. **Igreja Esperança Viva:** `11111111-7524-0001-0001-000000000001` (Termo: *Célula / Células*)
2. **Comunidade Caminho:** `11111111-7524-0001-0002-000000000001` (Termo: *Life / Lifes*)
3. **Igreja Nova Aliança:** `11111111-7524-0001-0003-000000000001` (Termo: *Grupo de Vida / Grupos de Vida*)
4. **Comunidade Fonte de Vida:** `11111111-7524-0001-0004-000000000001` (Termo: *Pequeno Grupo / Pequenos Grupos*)

### 11.2 Auditoria Detalhada dos 60 Usuários Sintéticos em `auth.users`

- **Método de Criação:** Inserção SQL controlada direta em bloco transacional com metadados explícitos `{"synthetic": true, "package": "75.24"}`.
- **Estado de Confirmação:** `email_confirmed_at` preenchido deterministicamente para garantir consistência de leitura do framework, evitando disparos de fluxo de confirmação.
- **Possibilidade de Autenticação Interativa:** **IMPOSSÍVEL**. O hash de senha armazenado é `$2a$10$dummy.synthetic.password.hash.meuchamado`, que não corresponde matematicamente a nenhuma senha plaintext. Ninguém consegue fazer login nessas contas pela tela `/entrar` sem um reset intencional.
- **Metadados:** `raw_app_meta_data` e `raw_user_meta_data` contêm marcações claras de sintetização (`synthetic: true`, `package: "75.24"`).
- **Domínio dos E-mails:** 100% das contas utilizam `@meuchamado.ficticio`. Não existem caixas postais ativas nem registros DNS MX, impossibilitando recepção ou interceptação de e-mails.
- **Permissões Efetivas no Auth:**
  - `is_super_admin`: **false (0)**
  - `role`: `'authenticated'` (nenhum privilégio especial ou `supabase_admin`)
  - `aud`: `'authenticated'`
  - `is_sso_user`: `false`
  - `is_anonymous`: `false`
- **Recuperação de Senha:** `recovery_token` está vazio/nulo (0 tokens). Uma eventual solicitação de recuperação de senha pelo GoTrue falharia no envio de SMTP e não alcançaria nenhum destinatário humano.
- **Risco de Triggers e Comunicações Externas:** O trigger nativo `on_auth_user_created` disparou normalmente executando `handle_new_auth_user()`, criando 60 registros em `public.user_profiles` com status `'active'`, sem nenhum webhook externo, sem integração com Twilio/Resend e sem envio de push notifications.

### 11.3 Matriz de Perfis e Permissões em `church_memberships`

| Perfil / Cargo | Igreja Esperança Viva | Comunidade Caminho | Igreja Nova Aliança | Fonte de Vida | Total Geral | Privilégios no Sistema |
|---|---|---|---|---|---|---|
| **Pastor Sênior** (`pastor`, `primary=true`) | 1 | 1 | 1 | 1 | **4** | Gestão completa da respectiva igreja |
| **Pastor Regional** (`pastor`, `primary=false`) | 1 | 1 | 1 | 1 | **4** | Acesso pastoral e relatórios da sua congregação |
| **Líder** (`leader`, `primary=false`) | 8 | 8 | 8 | 8 | **32** | Gestão de pequenos grupos e pessoas vinculadas |
| **Discipulador / Auxiliar** (`discipler`) | 5 | 5 | 5 | 5 | **20** | Acompanhamento de participantes e discipulado |
| **Total** | **15** | **15** | **15** | **15** | **60** | **Zero sobreposição entre congregações** |

- **Privilégios Superiores:** Nenhum dos usuários possui role `owner` de plataforma ou acesso a congregações alheias.
- **Usuários em Múltiplas Igrejas:** **0**. Cada um dos 60 usuários pertence estritamente a 1 congregação.
- **Usuários Sintéticos em Igrejas Reais:** **0**. Nenhum usuário sintético foi vinculado à *Teste Church* ou a congregações de preview.

### 11.4 Associação Tripartite: `auth.users` ↔ `church_memberships` ↔ `people`

- **Correspondência:** Exatamente 60 memberships apontam 1:1 para 60 usuários de `auth.users` e 60 pessoas de `people`.
- **E-mails Correspondentes:** 100% idênticos entre `people.email` e `auth.users.email` (0 divergências).
- **Igreja Correspondente:** 100% idêntica entre `people.church_id` e `church_memberships.church_id` (0 violações cross-church).
- **Perfis em `user_profiles`:** Exatamente 60 perfis de usuário sincronizados pelo trigger de banco.

### 11.5 Validação de RLS: Sessões Autenticadas vs. Consultas Administrativas

Foram executados ensaios comparativos no PostgreSQL do Staging:

| Consulta / Ação | Visão Administrativa (`service_role`) | Sessão Autenticada Pastor Renato (Esperança Viva) | Sessão Autenticada Pastor Samuel (Comunidade Caminho) |
|---|---|---|---|
| `SELECT COUNT(*) FROM people` | **207** (200 seed + 7 pré-existentes) | **50** (apenas Esperança Viva) | **50** (apenas Comunidade Caminho) |
| `SELECT COUNT(*) FROM lifes` | **20** (todos os grupos) | **5** (apenas Células de EV) | **5** (apenas Lifes de CA) |
| `SELECT COUNT(*) FROM next_steps` | **16** (9 seed + 7 de Leonardo) | **3** (apenas de EV) | **2** (apenas de CA) |
| `SELECT COUNT(*) FROM church_memberships` | **68** (60 seed + 8 pré-existentes) | **15** (apenas membros de EV) | **15** (apenas membros de CA) |
| `UPDATE lifes SET name = ... (outra igreja)` | Permite | **0 linhas afetadas** (bloqueado por RLS) | **0 linhas afetadas** (bloqueado por RLS) |
| `DELETE FROM people WHERE ... (outra igreja)` | Permite | **0 linhas afetadas** (bloqueado por RLS) | **0 linhas afetadas** (bloqueado por RLS) |

### 11.6 Isolamento de Informações Confidenciais
- Dados sensíveis (telefone, e-mail, notas pastorais, motivo de cancelamento em `next_steps`) estão completamente encapsulados sob o RLS de `church_id`.
- Um membro ou líder da *Igreja Esperança Viva* não consegue consultar nem inferir contatos de participantes da *Comunidade Caminho*, *Igreja Nova Aliança* ou *Comunidade Fonte de Vida*.

### 11.7 Nomenclaturas Personalizadas e Recuperação pelas APIs

A rota e o hook [`src/lib/small-group-term.ts`](file:///C:/Projetos/Meu-Chamado-Codex/src/lib/small-group-term.ts) foram testados com o banco real:
- **Esperança Viva:** lê `'Célula'`, resolve singular `'Célula'` e plural `'Células'`.
- **Comunidade Caminho:** lê `'Life'`, resolve singular `'Life'` e plural `'Lifes'`.
- **Igreja Nova Aliança:** lê `'Grupo de Vida'`, resolve singular `'Grupo de Vida'` e plural `'Grupos de Vida'`.
- **Fonte de Vida:** lê `'Pequeno Grupo'`, resolve singular `'Pequeno Grupo'` e plural `'Pequenos Grupos'`.
- As listas de pequenos grupos ([`src/app/lifes/page.tsx`](file:///C:/Projetos/Meu-Chamado-Codex/src/app/lifes/page.tsx)) exibem os 5 grupos de cada organização com seus respectivos títulos, dias e horários sem erros de renderização.

### 11.8 Auditoria do Rollback do Seed

O script [`supabase/seeds/75_24_multi_church_seed_rollback.sql`](file:///C:/Projetos/Meu-Chamado-Codex/supabase/seeds/75_24_multi_church_seed_rollback.sql) foi reauditado para conferência de dependências:
1. `DELETE FROM next_steps WHERE metadata->>'package' = '75.24'`
2. `DELETE FROM life_members WHERE life_id IN (lifes do pacote)`
3. `DELETE FROM lifes WHERE metadata->>'package' = '75.24'`
4. `DELETE FROM church_memberships WHERE metadata->>'package' = '75.24'`
5. `DELETE FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'` (aciona `ON DELETE CASCADE` automático na FK `user_profiles_auth_user_id_fkey`, limpando os 60 perfis sem resíduos)
6. `DELETE FROM people WHERE metadata->>'package' = '75.24'`
7. `DELETE FROM churches WHERE settings->>'package' = '75.24'`
8. Bloco de conferência final com `RAISE EXCEPTION` em caso de resíduos.
- **Garantia:** Não utiliza `TRUNCATE`. Preserva 100% dos dados pré-existentes da *Teste Church* e de *Leonardo Casagrande*.

### 11.9 Procedimento Oficial para Criação de Contas de Demonstração Autenticáveis

Para viabilizar demonstrações interativas nas 4 igrejas sem expor as credenciais do proprietário e sem disparar comunicações reais:

1. **Método Recomendado — Supabase Admin API (`supabase.auth.admin.createUser`):**
   ```typescript
   await supabaseAdmin.auth.admin.createUser({
     email: 'pastor.esperanca@demo.meuchamado.org',
     password: 'SenhaSeguraDemo2026!',
     email_confirm: true, // Não dispara e-mail de confirmação
     user_metadata: {
       full_name: 'Pastor Fictício Renato Esperança',
       demo_church_id: '11111111-7524-0001-0001-000000000001',
       demo_role: 'pastor'
     }
   });
   ```
2. **Método Direto via SQL (Homologação DBA):**
   Atualizar o `encrypted_password` do usuário sintético existente com um hash bcrypt válido de senha conhecida:
   ```sql
   -- Exemplo para atribuir senha 'Demo@2026!' ao Pastor Renato
   UPDATE auth.users
   SET encrypted_password = crypt('Demo@2026!', gen_salt('bf'))
   WHERE id = 'aaaaaaaa-7524-a000-0001-000000000001';
   ```
3. **Regras de Segurança para Contas Demo:**
   - Nunca utilizar endereços de e-mail pessoais do desenvolvedor ou proprietário.
   - Utilizar domínio interno ou reservado (`@demo.meuchamado.org` ou `@meuchamado.ficticio`).
   - Manter as contas restritas via `church_memberships` da congregação correspondente (nunca atribuir papel `owner` global).
   - O SMTP de Staging deve manter rate-limiting e blackhole para o domínio `@*.ficticio`.

### 11.10 Cenários de Navegação e Homologação das Quatro Igrejas

Os seguintes cenários estão estruturados e prontos para navegação guiada no Staging:

#### Cenário 1: Igreja Esperança Viva (Foco: Expansão de Células)
- **Pastor Titular:** Pastor Renato Esperança (`renato.esperanca@meuchamado.ficticio`)
- **Organização:** 5 Células ativas em São Paulo (Mooca, Ipiranga, Lapa, Santana, Pinheiros).
- **Fluxo Pastoral:**
  1. Acompanhamento de Diana (Visitante) com Próximo Passo pendente de convite para integração.
  2. Acompanhamento de Flávia (Membro ausente há 2 meses) com Próximo Passo de cuidado pastoral de alta prioridade.
  3. Membro Xavier com Próximo Passo concluído de inserção na Célula Lapa.

#### Cenário 2: Comunidade Caminho (Foco: Formação de Líderes de Lifes)
- **Pastor Titular:** Pastor Samuel Caminho (`samuel.caminho@meuchamado.ficticio`)
- **Organização:** 5 Lifes ativos em Campinas (Cambuí, Barão Geraldo, Sousas, Taquaral, Nova Campinas).
- **Fluxo Pastoral:**
  1. Auxiliar Zenon em treinamento para assumir liderança de novo Life.
  2. Visita pastoral agendada para o membro Wilson.

#### Cenário 3: Igreja Nova Aliança (Foco: Grupos de Vida e Discipulado)
- **Pastor Titular:** Pastor Thiago Aliança (`thiago.alianca@meuchamado.ficticio`)
- **Organização:** 5 Grupos de Vida ativos em Santos (Gonzaga, Boqueirão, Pompéia, Paquetá, Aparecida).
- **Fluxo Pastoral:**
  1. Entrevista de batismo agendada para Wagner.
  2. Acompanhamento de integração do participante Vinícius.

#### Cenário 4: Comunidade Fonte de Vida (Foco: Acolhimento em Pequenos Grupos)
- **Pastor Titular:** Pastor Daniel Fonte (`daniel.fonte@meuchamado.ficticio`)
- **Organização:** 5 Pequenos Grupos ativos em Ribeirão Preto (Jardim Paulista, Ribeirânia, Sumarezinho, Vila Tibério, Quinta da Boa Vista).
- **Fluxo Pastoral:**
  1. Acompanhamento de novo convertido Valter.
  2. Encaminhamento do participante Uélinton para o Pequeno Grupo Sumarezinho.

---

### 11.11 Parecer Técnico Conclusivo

> ### **PARECER DA ENGENHARIA: ✅ HOMOLOGADO — APTO**
>
> 1. Todas as 4 igrejas, 200 pessoas, 20 grupos, 180 membros e 60 memberships operam com **isolamento absoluto comprovado** no Supabase Staging.
> 2. Os 60 usuários em `auth.users` são estritamente sintéticos, não possuem privilégios elevados, não disparam e-mails e não conseguem autenticar interativamente por senha sem intervenção deliberada.
> 3. As políticas de RLS bloqueiam 100% das leituras e mutações cruzadas entre igrejas.
> 4. As nomenclaturas personalizadas (*Célula*, *Life*, *Grupo de Vida*, *Pequeno Grupo*) são recuperadas e pluralizadas perfeitamente pelas APIs.
> 5. A reversibilidade (rollback) é limpa, segura e atômica.
> 6. A homologação física do APK Android v9 e a base de Produção permanecem **100% intactas e isoladas**.
