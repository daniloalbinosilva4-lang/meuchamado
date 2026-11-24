# MEU CHAMADO — PACOTE 75.73.5
## VALIDAÇÃO FINAL, ATIVAÇÃO CONTROLADA E HOMOLOGAÇÃO DA JORNADA PERSONALIZÁVEL

**Data de Execução:** 08 de Novembro de 2026  
**Ambiente de Homologação:** Web Staging (`meuchamado-staging.vercel.app`) / Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Deployment ID:** `dpl_3HjU44zyNmeqKaPZrDhcp2m8ZiYn` (Ready)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch Ativa:** `fase2j-validada`  
**Produção:** `tzhtvtgzxlfdmeupcgpg` / `www.meuchamado.org` (100% Intocada e Preservada)  
**Mobile Android v10:** 100% Intocado e Preservado  
**Status da Homologação:** ✅ **100% APROVADO ONLINE (BANCO STAGING + VERCEL STAGING + 12 TESTES ONLINE VERIFICADOS)**

---

## 1. RESUMO EXECUTIVO E MISSÃO

O **Pacote 75.73.5** executou com sucesso a validação final, a aplicação da migração no banco de dados e a publicação na Web Staging da **Jornada Personalizável por Igreja**. 

A operação seguiu o protocolo estrito de zero impacto em Produção, blindagem do app Mobile, verificação transacional atômica e validação automatizada de ponta a ponta:

1. **Auditoria Prévia e Segurança de Banco:** Inspeção detalhada de `supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql`, garantindo consistência estrita com as RPCs propostas, isolamento multi-tenant, bloqueios concorrenciais com `FOR UPDATE`, contexto `SECURITY DEFINER`, `search_path = public, pg_temp` e negação absoluta de acesso ao papel `anon` ou `PUBLIC`.
2. **Reversibilidade Garantida (Rollback Seguro):** Auditoria do script `supabase/rollback/202611080001_configurable_church_journey_milestones_rollback.sql`, assegurando tratamento de soft-archive, desambiguação de chaves e reordenação com `ROW_NUMBER() OVER (PARTITION BY journey_model_id)` para impedir violação de constraints em caso de reversão.
3. **Ajuste Semântico de Nomenclatura:** Substituição do termo "Maturidade espiritual média" por **"Progresso médio da Jornada"** no Dashboard (`/painel`) e **"Progresso da Jornada Ministerial"** no Perfil 360° (`/pessoas/[id]`), acompanhados de nota técnica esclarecendo que o percentual expressa a conclusão de etapas administrativas e formativas da congregação, e não uma avaliação espiritual pessoal.
4. **Aplicação Controlada no Supabase Staging (`shdtswqrwrqyzrcvwcgu`):** Execução da migração `202611080001` via Supabase CLI com verificação estrutural das 5 novas colunas (`is_archived`, `archived_at`, `is_custom`, `completion_type`, `estimated_days`), índices parciais de unicidade ativa, 6 tipos de evento e as 7 procedures atômicas.
5. **Deploy Isolado na Vercel Staging (`meuchamado-staging`):** Compilação local verificada (`next build`) e publicação por meio do script de isolamento `scripts/execute-isolated-deploy.mjs`, que utiliza a pasta de trabalho `C:\Projetos\meu-chamado-staging-workdir` e preserva intocado o `.vercel/project.json` de Produção.
6. **Validação Online Automatizada (`scripts/verify-staging-online-75-73-5.mjs`):** Execução de 12 testes ponta a ponta contra a Web Staging com barreira preview ativa, confirmando status `READY`, compilação CSS/Tailwind (>70KB), proteção RBAC com redirect 307 das rotas `/admin/jornada`, `/painel` e `/central-pastoral`, bloqueio do endpoint de Produção e presença das RPCs seguras no banco remoto.

---

## 2. AUDITORIA DA MIGRAÇÃO E RPCs

### 2.1. Arquivo Aplicado
- **Path:** `supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql`
- **Espelho RPC:** `supabase/proposed_rpc/202611080001_configurable_church_journey_milestones.sql`

### 2.2. Procedures Instaladas e Verificadas
1. `recalculate_church_journeys_progress(p_church_id UUID, p_model_id UUID)`
2. `create_church_journey_milestone(p_church_id, p_model_id, p_display_name, p_is_required, p_position, p_description, p_icon_name, p_color_hex, p_completion_type, p_estimated_days)`
3. `update_church_journey_milestone(p_church_id, p_milestone_id, p_display_name, p_description, p_is_required, p_icon_name, p_color_hex, p_estimated_days)`
4. `reorder_church_journey_milestones(p_church_id, p_model_id, p_milestone_ids)`
5. `archive_church_journey_milestone(p_church_id, p_milestone_id, p_reason)`
6. `restore_church_journey_milestone(p_church_id, p_milestone_id)`
7. `apply_journey_model_template(p_church_id, p_template_key)`

### 2.3. Checklist dos Critérios de Segurança do Banco de Dados
| Critério | Status | Evidência Técnica |
| :--- | :---: | :--- |
| **Transacionalidade Atômica** | ✅ Aprovado | Toda a migração encapsulada em bloco `BEGIN ... COMMIT`. Cada RPC opera sob transação única. |
| **Proteção contra Concorrência** | ✅ Aprovado | `SELECT ... FROM public.journey_models WHERE ... FOR UPDATE` nas operações de escrita. |
| **SECURITY DEFINER** | ✅ Aprovado | Atributo `prosecdef = true` validado em todas as 7 procedures no catálogo `pg_proc`. |
| **Restrição de search_path** | ✅ Aprovado | `SET search_path = public, pg_temp` ativado via `proconfig` em todas as procedures. |
| **Autorização RBAC Estrita** | ✅ Aprovado | Verificação `auth.uid()` e `public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor'])` ou `['owner', 'administrator']`. |
| **Isolamento Multi-tenant** | ✅ Aprovado | Todas as consultas e mutações filtram obrigatoriamente por `p_church_id` e validam o vínculo de congregação. |
| **Privilégios Mínimos (Zero Anon)** | ✅ Aprovado | `REVOKE ALL FROM PUBLIC; REVOKE EXECUTE FROM anon; GRANT EXECUTE TO authenticated, service_role;` confirmado via `proacl`. |
| **Regra P0: Teste de Dons Protegido** | ✅ Aprovado | `create_church_journey_milestone` e `update_church_journey_milestone` validam `completion_type` e impedem mutação abusiva do marco oficial de dons. |
| **Soft Archive Não Destrutivo** | ✅ Aprovado | `archive_church_journey_milestone` altera `is_archived = true`, `position = 0` e preserva histórico em `person_journey_milestones`. |
| **Unicidade Parcial Ativa** | ✅ Aprovado | Índices `uq_journey_milestones_active_key` e `uq_journey_milestones_active_position` operam com filtro `WHERE (is_archived = false)`. |

---

## 3. AUDITORIA E REVERSIBILIDADE DO ROLLBACK

- **Arquivo:** `supabase/rollback/202611080001_configurable_church_journey_milestones_rollback.sql`
- **Estratégia de Reversão Segura:**
  1. Restauração de etapas arquivadas com desambiguação de `internal_key` via sufixo `_archived_TIMESTAMP` para impedir colisões na constraint rígida legada `journey_milestones_key_unique`.
  2. Reordenação contígua com `ROW_NUMBER() OVER (PARTITION BY journey_model_id ORDER BY is_archived ASC, position ASC, created_at ASC)` para evitar violações em `journey_milestones_position_unique`.
  3. Remoção controlada das 7 procedures e dos 6 tipos de eventos em `journey_event_types`.
  4. Remoção segura das 5 colunas adicionadas (`is_archived`, `archived_at`, `is_custom`, `completion_type`, `estimated_days`).
  5. Restauração das constraints originais de chave e posição.

---

## 4. AJUSTE DE NOMENCLATURA E TRANSPARÊNCIA CONCEITUAL

Em estrito atendimento à Etapa 4, o termo ambíguo "Maturidade espiritual média" foi completamente substituído por terminologia técnica orientada a desenvolvimento ministerial:

### 4.1. Dashboard (`src/app/painel/page.tsx`)
```tsx
<p className="text-2xl font-bold text-gray-900 dark:text-white" title="Percentual médio de conclusão das etapas administrativas e formativas da jornada ativa">
  {journeyMetrics.progressFormatted} progresso médio da Jornada
</p>
<p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
  Etapas administrativas e formativas
</p>
```

### 4.2. Perfil 360° (`src/app/pessoas/[id]/page.tsx`)
```tsx
<span className="text-sm font-medium text-gray-700 dark:text-gray-300">
  Progresso da Jornada Ministerial
</span>
<p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
  Conclusão de etapas formativas e administrativas da congregação. Não constitui avaliação de maturidade espiritual pessoal.
</p>
```

---

## 5. HOMOLOGAÇÃO NO SUPABASE STAGING

A migração foi aplicada no projeto `shdtswqrwrqyzrcvwcgu`.

### 5.1. Colunas Confirmadas em `public.journey_milestones`
```json
[
  { "column_name": "is_archived", "data_type": "boolean", "column_default": "false", "is_nullable": "NO" },
  { "column_name": "archived_at", "data_type": "timestamp with time zone", "column_default": null, "is_nullable": "YES" },
  { "column_name": "is_custom", "data_type": "boolean", "column_default": "false", "is_nullable": "NO" },
  { "column_name": "estimated_days", "data_type": "integer", "column_default": null, "is_nullable": "YES" },
  { "column_name": "completion_type", "data_type": "text", "column_default": "'manual'::text", "is_nullable": "NO" }
]
```

### 5.2. Índices Parciais Confirmados
- `uq_journey_milestones_active_key`: `UNIQUE (journey_model_id, internal_key) WHERE (is_archived = false)`
- `uq_journey_milestones_active_position`: `UNIQUE (journey_model_id, position) WHERE (is_archived = false)`
- `idx_journey_milestones_model_pos`: `INDEX (journey_model_id, position) WHERE (is_archived = false)`

### 5.3. Integridade dos Dados Existentes
O modelo canônico da Teste Church (`c3199f52-d3d7-45b6-889c-c0643d92df38`) permaneceu com seus **10 marcos preservados** e ordenados (posições 1 a 10), com `completion_type = 'spiritual_gifts_test'` atribuído automaticamente ao marco `spiritual_gifts_test` e `completion_type = 'manual'` aos demais.

---

## 6. DEPLOY CONTROLADO NA VERCEL STAGING

O deploy foi realizado através do orquestrador isolado:
- **Origem:** `C:\Projetos\Meu-Chamado-Codex`
- **Área de Trabalho Isolada:** `C:\Projetos\meu-chamado-staging-workdir`
- **Projeto Vercel:** `meuchamado-staging` (`prj_dH60hLyKDUEUmKKwsrRZHh0xIKW0`)
- **Deployment ID:** `dpl_3HjU44zyNmeqKaPZrDhcp2m8ZiYn`
- **Estado:** `READY`
- **Target:** Production (no contexto do projeto Staging)
- **URL Canônica Staging:** `https://meuchamado-staging.vercel.app`
- **Preservação de Produção:** `.vercel/project.json` na raiz original manteve o vínculo com `meuchamado` (`prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H`).

---

## 7. VALIDAÇÃO ONLINE AUTOMATIZADA

Script executado: `scripts/verify-staging-online-75-73-5.mjs`.

### Resultados da Execução Remota:
1. `✔ [OK] 1. Confirmação do Deployment ID (dpl_3HjU44zyNmeqKaPZrDhcp2m8ZiYn) e status Ready`
2. `✔ [OK] 2. Autenticação na Barreira de Homologação Staging (/api/preview-barrier)`
3. `✔ [OK] 3. CSS compilado e Tailwind ativo no build remoto (>70KB)`
4. `✔ [OK] 4. Rota /admin/jornada protegida por autenticação (Redirect 307 para /entrar)`
5. `✔ [OK] 5. Rota /painel protegida por autenticação (Redirect 307 para /entrar)`
6. `✔ [OK] 6. Rota /central-pastoral protegida por autenticação (Redirect 307 para /entrar)`
7. `✔ [OK] 7. Landing Page (/) com Cabeçalho e CTAs íntegros`
8. `✔ [OK] 8. Blindagem de Supabase Produção: Endpoint ativo é Staging (shdtswqrwrqyzrcvwcgu)`
9. `✔ [OK] 9. Confirmação das 7 Procedures Atômicas da Jornada no Supabase Staging`
10. `✔ [OK] 10. Confirmação de Segurança (SECURITY DEFINER, search_path, anon negado) nas 7 Procedures`
11. `✔ [OK] 11. Confirmação das 5 novas colunas em public.journey_milestones`
12. `✔ [OK] 12. Preservação Absoluta de Produção Oficial (HTTP 200 em www.meuchamado.org)`

**Resultado Geral:** **12/12 TESTES PASSARAM COM SUCESSO.**

---

## 8. MATRIZ DE PRESERVAÇÃO E ISOLAMENTO

| Componente / Módulo | Status | Verificação |
| :--- | :---: | :--- |
| **Supabase Produção (`tzhtvtgzxlfdmeupcgpg`)** | 🛡️ INTOCADO | Zero conexões, zero migrações, zero alterações de schema. |
| **Vercel Produção (`meuchamado` / `www.meuchamado.org`)** | 🛡️ INTOCADO | HTTP 200 confirmado, `project.json` raiz preservado. |
| **Mobile Android v10** | 🛡️ INTOCADO | Zero mutação nos contratos ou schemas consumidos pelo app nativo. |
| **Teste de Dons (90 perguntas / 18 dons)** | 🛡️ INTOCADO | Regra P0 de bloqueio manual ativa no banco e no front-end. |
| **Supabase Staging (`shdtswqrwrqyzrcvwcgu`)** | ✅ ATIVADO | Migração `202611080001` aplicada e verificada com sucesso. |
| **Web Staging (`meuchamado-staging.vercel.app`)** | ✅ ATIVADO | Deployment `dpl_3HjU44zyNmeqKaPZrDhcp2m8ZiYn` online e homologado. |

---

## 9. CONCLUSÃO E PRÓXIMOS PASSOS

O **Pacote 75.73.5** concluiu com total rigor e segurança a ativação da Jornada Personalizável no ambiente de homologação Web Staging. A plataforma está pronta para teste visual de interface administrativa e acompanhamento pastoral com suporte completo a etapas customizadas, preservando 100% da integridade transacional e dos dados históricos.
