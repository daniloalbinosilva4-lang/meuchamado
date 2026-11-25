# PRODUCTION DEPLOYMENT RUNBOOK — `meuchamado.org`

> **Ambiente Alvo:** Vercel Produção (`prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H` / projeto `meuchamado`, domínio `https://www.meuchamado.org` + redirect `308` de `meuchamado.org`) + Supabase Produção (`tzhtvtgzxlfdmeupcgpg`).
> **Regra Inviolável:** **NUNCA** executar seeds fictícias ou scripts específicos de Staging (`202610240002`, `202610260001`, `202611210006`, `202611210010`, `202611210013`, `202611210015`) nem apagar dados reais em Produção (`tzhtvtgzxlfdmeupcgpg`).

---

## 1. Pré-Check & Separação Estrita de Ambientes

1. Confirmar que o projeto Vercel de Produção aponta exclusivamente para `NEXT_PUBLIC_SUPABASE_URL` de `tzhtvtgzxlfdmeupcgpg` (nunca `shdtswqrwrqyzrcvwcgu`).
2. Confirmar que `src/lib/env.ts` (`validateEnvironmentSecurity`) não recebe flags de staging em Produção (`IS_STAGING_PROJECT` ausente/`false`, `NEXT_PUBLIC_ENVIRONMENT=production`).
3. Confirmar que o Preview Barrier de Staging **está desativado** em Produção (`PREVIEW_ACCESS_PASSWORD` e `PREVIEW_BARRIER_SECRET` vazios ou não definidos no ambiente Production da Vercel).
4. Garantir backup recente e ponto de restauração do banco de Produção antes de aplicar qualquer SQL.

---

## 2. Verificação Segura do Banco de Produção (`tzhtvtgzxlfdmeupcgpg`)

Antes e depois das migrações estruturais aprovadas para Produção, executar apenas consultas de **leitura** no SQL Editor do projeto `tzhtvtgzxlfdmeupcgpg`:

```sql
-- 2.1 Verificar tabelas essenciais existentes e status do RLS (deve retornar relrowsecurity = true)
SELECT
  c.relname AS tabela,
  c.relrowsecurity AS rls_ativo,
  c.relforcerowsecurity AS force_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'churches',
    'church_memberships',
    'church_team_invitations',
    'church_team_initial_password_intents',
    'church_onboarding_links',
    'platform_operators',
    'platform_church_onboardings',
    'platform_onboarding_auth_intents',
    'platform_church_owner_invitation_dispatches',
    'people',
    'ministries',
    'ministry_memberships',
    'leadership_levels',
    'leadership_assignments',
    'leadership_movement_log',
    'lifes',
    'life_members',
    'life_meetings',
    'life_meeting_attendances',
    'life_worship_songs',
    'ministry_scales',
    'scale_assignments',
    'courses',
    'course_modules',
    'course_enrollments',
    'events',
    'event_registrations',
    'person_journeys',
    'person_journey_milestones',
    'journey_events',
    'next_steps',
    'welcome_contact_attempts',
    'person_contact_consents',
    'caregiver_profiles',
    'person_caregiver_assignments',
    'notification_logs',
    'financial_categories',
    'financial_cost_centers',
    'financial_transactions',
    'device_push_tokens'
  )
ORDER BY c.relname;

-- 2.1b Verificar objetos no schema private (202607150001 / 20261001183000 / 202610240001)
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema = 'private'
  AND table_name IN ('public_result_sessions', 'public_result_session_events', 'photo_validation_keys')
ORDER BY table_name;

-- 2.2 Confirmar que NÃO existem dados fictícios de simulação de Staging em Produção
SELECT COUNT(*) AS pessoas_simulacao_staging
FROM public.people
WHERE metadata->>'seeded_by' = '202611210010_seed_full_simulation_staging'
   OR email LIKE '%@meuchamado.staging';

-- 2.3 Confirmar funções críticas intactas (Jornada + Financeiro + Recepção + Presença Life)
SELECT proname
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND proname IN (
    'has_active_church_membership',
    'has_church_role',
    'has_church_financial_access',
    'platform_create_church_with_auth_intents',
    'recompact_church_journey_milestones_positions',
    'register_visitor_with_consent',
    'mark_life_meeting_attendance',
    'validate_life_meeting_attendances'
  )
ORDER BY proname;
```

---

## 2B. Sequência Exata de Migrations Estruturais para Produção (`tzhtvtgzxlfdmeupcgpg`)

Auditoria de referência: o schema `public` atual de Produção já possui as **19 tabelas base** (`admins`, `church_memberships`, `church_team_audit_logs`, `church_team_invitations`, `churches`, `journey_event_types`, `journey_events`, `journey_milestones`, `journey_models`, `ministries`, `ministry_memberships`, `next_steps`, `participants`, `people`, `person_journey_milestones`, `person_journeys`, `person_photo_intents`, `results`, `user_profiles`).

> **Pré-check do schema `private`:** Caso a query `2.1b` indique ausência de `private.public_result_sessions` ou `private.photo_validation_keys`, aplicar antes da sequência abaixo `supabase/migrations/202607150001_public_result_sessions.sql` (e `202607150002_public_result_session_cutover.sql` somente após validar `PUBLIC_RESULT_SESSION_ENABLED`), `20261001103000_setup_profile_photos_storage.sql`, `20261001183000_photo_hmac.sql` e `20261009091000_secure_rpc_grants.sql`.

Aplicar no SQL Editor do projeto `tzhtvtgzxlfdmeupcgpg` **exatamente nesta ordem** (respeitando FKs, RPCs e políticas RLS; **nenhuma** contém dados fictícios):

### Bloco A — Plataforma & Provisionamento de Igrejas (`supabase/migrations/`)
1. `supabase/migrations/20261012180000_platform_operators.sql` → cria `public.platform_operators` (RLS forçada; `SELECT` restrito a `service_role`)
2. `supabase/migrations/20261012193000_platform_create_church_with_owner_invitation.sql` → cria `public.platform_church_onboardings` e RPCs iniciais de criação de igreja
3. `supabase/migrations/20261012213000_platform_onboarding_auth_intents.sql` → cria `public.platform_onboarding_auth_intents` e RPCs (depende de `20261012180000`)
4. `supabase/migrations/20261012220000_platform_create_church_with_auth_intents.sql` → integra intenções Auth na criação de igreja (depende de `20261012193000` e `20261012213000`)
5. `supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql` → cria `public.platform_church_owner_invitation_dispatches` e RPCs de despacho (depende de `20261012180000` e `20261012193000`)
6. `supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql` → cria `public.church_team_initial_password_intents` e máquina de estados de aceite (depende de `20261012180000` e `20261013200000`)

### Bloco B — Módulos Estruturais Web & Mobile (`supabase/proposed_migrations/` e `supabase/proposed_rpc/`)
7. `supabase/proposed_migrations/202610190001_lifes_and_members.sql` → cria `public.lifes` e `public.life_members`
8. `supabase/proposed_migrations/202610190002_ministry_scales.sql` → cria `public.ministry_scales` e `public.scale_assignments`
9. `supabase/proposed_migrations/202610190003_events_and_registrations.sql` → cria `public.events` e `public.event_registrations`
10. `supabase/proposed_migrations/202610190004_courses_and_leadership.sql` → cria `public.courses`, `public.course_modules` e `public.course_enrollments`
11. `supabase/proposed_migrations/202610190005_notifications_and_preferences.sql` → cria `public.notification_logs`
12. `supabase/proposed_rpc/202610210001_link_church_membership_person.sql` → cria `public.link_church_membership_person` (vinculação segura Mobile/Web) e `idx_church_memberships_unique_active_person`
13. `supabase/proposed_migrations/202610240001_photo_self_service_and_hmac_sync.sql` → garante bucket/tabela/expiração de fotos de perfil, sincroniza `private.photo_validation_keys`, HMAC 7 parâmetros, self-service e guarda `to_regprocedure` para eventual assinatura legada de 4 parâmetros
14. `supabase/proposed_rpc/202610270001_review_milestone_completion.sql` → cria `public.review_journey_milestone_completion`
15. `supabase/proposed_rpc/202610270002_create_manual_next_step_with_milestone.sql` → cria `public.create_manual_next_step_v2` e mantém `create_manual_next_step` (compatível com Web e Mobile)
16. `supabase/proposed_rpc/202610270004_auto_complete_gifts_milestone_on_finish.sql` → cria `public.sync_spiritual_gifts_journey_milestone` (P0 automático do Teste de Dons)
17. `supabase/proposed_migrations/202610290001_leadership_hierarchy_configurable.sql` → cria `public.leadership_levels`, `public.leadership_assignments` e `public.leadership_movement_log`
18. `supabase/proposed_migrations/202611050001_ensure_spiritual_gifts_journey_event_type.sql` → garante o tipo de evento global `spiritual_gifts_test_completed`
19. `supabase/proposed_rpc/202611050002_atomic_life_leadership_and_roles.sql` → cria `set_life_leader`, `set_life_auxiliary` e `update_life_member_role`
20. `supabase/proposed_rpc/202611060001_atomic_create_person_and_add_to_life.sql` → cria `public.create_person_and_add_to_life`
21. `supabase/proposed_migrations/202611080001_configurable_church_journey_milestones.sql` → colunas configuráveis em `journey_milestones` + 6 RPCs
22. `supabase/proposed_migrations/202611090001_fix_reorder_church_journey_milestones.sql` → corrige `reorder_church_journey_milestones` (depende de `202611080001`)
23. `supabase/proposed_migrations/202611090002_atomic_journey_position_management.sql` → cria `recompact_church_journey_milestones_positions` (depende de `202611080001` e `202611090001`)
24. `supabase/proposed_migrations/202611130001_visitor_consent_and_reception_foundation.sql` → cria `public.person_contact_consents` + RPCs de acolhimento LGPD
25. `supabase/proposed_migrations/202611130002_fix_visitor_next_steps_origin_and_visibility.sql` → corrige `origin = 'module'` e `visibility = 'pastoral'` em `register_visitor_with_consent` (depende de `202611130001`)
26. `supabase/proposed_migrations/202611210001_welcome_contact_attempts_and_sla.sql` → cria `public.welcome_contact_attempts` + SLA 24h (depende de `202611130001` e `202611130002`)
27. `supabase/proposed_migrations/202611210002_caregiver_profiles_and_assignments.sql` → cria `public.caregiver_profiles` e `public.person_caregiver_assignments`
28. `supabase/proposed_migrations/202611210003_discipleship_meetings_and_visibility.sql` → RPC `record_discipleship_meeting` e atualização de `assign_journey_responsible`
29. `supabase/proposed_migrations/202611210004_visitor_visibility_and_caregiver_responsibles.sql` → visibilidade recepção + cuidadores aprovados em `next_steps` (depende de `202611130001`, `202611210001` e `202611210002`)
30. `supabase/proposed_migrations/202611210005_fix_journey_responsible_event_type.sql` → garante `journey_responsible_changed` e aceita líderes/auxiliares de `lifes` e cuidadores (depende de `202610190001`, `202611210002` e `202611210004`)
31. `supabase/proposed_migrations/202611210007_life_meetings_attendance_and_multiplication.sql` → evolui `lifes` + cria `public.life_meetings` e `public.life_meeting_attendances` (depende de `202610190001`)
32. `supabase/proposed_migrations/202611210008_scales_courses_events_full_workflow.sql` → consolida RLS e workflow de `scale_assignments`, `course_enrollments` e `event_registrations` (depende de `202610190002`, `202610190003` e `202610190004`)
33. `supabase/proposed_migrations/202611210009_church_financial_core.sql` → cria `public.financial_categories`, `public.financial_cost_centers`, `public.financial_transactions` e `has_church_financial_access`
34. `supabase/proposed_migrations/202611210011_mobile_device_push_tokens.sql` → cria `public.device_push_tokens` com RLS
35. *(Condicionada à aprovação explícita para promover o pacote Mobile v2)* `supabase/proposed_migrations/202611210012_life_attendance_worship_and_ministry_criteria.sql` → **apenas DDL/RPC estrutural** (zero dados fictícios: colunas `attendance_status` em `life_meeting_attendances`, tabela `life_worship_songs`, bucket `life-worship-assets`, RPCs de validação e `ministries.journey_criteria`; depende de `202611210007`). **Observação:** o arquivo atual possui trava/aviso de Staging nas linhas 12–31 (`app.supabase_project_ref = 'tzhtvtgzxlfdmeupcgpg'`); revisar e aprovar antes de aplicar em Produção.
36. `supabase/proposed_migrations/202611210014_church_onboarding_links_and_drafts.sql` → cria `public.church_onboarding_links` para `/onboarding/[token]`
37. `supabase/proposed_migrations/202611240001_journey_nomenclature_and_independent_lifecycle.sql` → adiciona `churches.small_group_term`, libera ciclo de vida independente nas etapas da jornada (incluindo `complete_next_step_with_optional_milestone` e bloqueio P0 do Teste de Dons), garante auto-criação de `journey_models` em `apply_journey_model_template` / `create_church_journey_milestone` e emite `NOTIFY pgrst, 'reload schema';`
38. `supabase/proposed_migrations/202611250001_life_second_leader_support.sql` → adiciona `lifes.secondary_leader_person_id` (suporte a até 2 líderes por Pequeno Grupo / casal) + RPC `public.set_life_secondary_leader` + atualização de `set_life_leader`, `set_life_auxiliary` e `update_life_member_role` + `NOTIFY pgrst, 'reload schema';`

> **Pacote Consolidado Idempotente (Recomendado para Aplicar Bloco A + Estruturais de Bloco B em 1 execução):** `supabase/manual_scripts/apply_pending_structural_migrations.sql` consolida em ordem exata de dependências as **37 migrations/RPCs estruturais** (itens 1–34, 36, 37 e 38 acima, mantendo `202611210012` separada para promoção explícita), exclui integralmente seeds fictícias/Staging (incluindo `202610270005` e `202611210006`/`0010`/`0013`/`0015`) e termina com `NOTIFY pgrst, 'reload schema';` dentro de `BEGIN; ... COMMIT;`.

### Bloco B2 — Saneamento Cirúrgico Inicial (Execução Manual no SQL Editor de `tzhtvtgzxlfdmeupcgpg`)
- `supabase/manual_scripts/sanitize_production_tzhtvtgzxlfdmeupcgpg.sql` → script transacional (`BEGIN; ... COMMIT;`) para remover as 2 igrejas antigas de teste (`DA SILVA` e `Paz Mogi 1 - teste`) respeitando todas as FKs `ON DELETE RESTRICT` e limpar registros antigos de teste (`people`, `results`, `participants`, `person_journeys`, `next_steps`) da `Paz Church Mogi` (`4584223c-b995-4837-9976-5385ff6f6d27`), preservando integralmente a própria igreja `Paz Church Mogi`, seus `ministries`, `journey_models`, `church_memberships` (`daniloalbino@live.com` como `owner` com `person_id = NULL`) e `public.platform_operators`.

### Bloco C — Estritamente PROIBIDAS em Produção (`tzhtvtgzxlfdmeupcgpg`)
- `202610240002_upgrade_teste_church_journey_to_9_milestones.sql` (específica da `Teste Church`)
- `202610260001_upgrade_teste_church_journey_to_10_milestones.sql` (específica da `Teste Church`)
- `202611210006_seed_paz_church_mogi_das_cruzes.sql` (seed de Staging)
- `202611210010_seed_full_simulation_staging.sql` (seed fictícia de Staging)
- `202611210013_cleanup_paz_church_simulation_staging.sql` (limpeza de simulação de Staging)
- `202611210015_ensure_platform_operator_danilo_staging.sql` (marcada como Staging; usar o SQL dedicado da seção 2C abaixo em Produção)

---

## 2C. SQL Seguro e Idempotente para Ativar Operador da Plataforma em Produção

Executar no SQL Editor de `tzhtvtgzxlfdmeupcgpg` **somente após** aplicar `supabase/migrations/20261012180000_platform_operators.sql` (e confirmar que `daniloalbino@live.com` já existe em `auth.users` da Produção):

```sql
BEGIN;

DO $$
DECLARE
    v_operator_email CONSTANT TEXT := 'daniloalbino@live.com';
    v_auth_user_id UUID;
BEGIN
    SELECT au.id
    INTO v_auth_user_id
    FROM auth.users au
    WHERE lower(pg_catalog.btrim(coalesce(au.email, ''))) = lower(v_operator_email)
      AND au.deleted_at IS NULL
    ORDER BY au.created_at ASC
    LIMIT 1;

    IF v_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'Usuário "%" não encontrado em auth.users de Produção; faça o login/cadastro inicial antes de ativar.', v_operator_email;
    END IF;

    INSERT INTO public.platform_operators (auth_user_id, status)
    VALUES (v_auth_user_id, 'active')
    ON CONFLICT (auth_user_id) DO UPDATE
    SET status = 'active';

    RAISE NOTICE 'Operador "%" (%) ativado com status = ''active'' em public.platform_operators.', v_operator_email, v_auth_user_id;
END $$;

COMMIT;
```

---

## 3. Variáveis de Ambiente de Produção (Vercel Production)

Configurar exclusivamente no painel protegido da Vercel (`Environment: Production`), sem jamais versionar segredos:

### Públicas (`NEXT_PUBLIC_*`)
- `NEXT_PUBLIC_ENVIRONMENT=production`
- `NEXT_PUBLIC_SUPABASE_URL` → URL do projeto `tzhtvtgzxlfdmeupcgpg`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` → Chave `anon/publishable` de `tzhtvtgzxlfdmeupcgpg`
- `NEXT_PUBLIC_SITE_URL=https://www.meuchamado.org`
- `NEXT_PUBLIC_APP_URL=https://www.meuchamado.org`

### Server-Only (nunca usar prefixo `NEXT_PUBLIC_`)
- `SUPABASE_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY` de transição) → Chave `service_role` de `tzhtvtgzxlfdmeupcgpg`
- `PUBLIC_TEST_CHURCH_ID` → UUID oficial da igreja usada no Teste de Dons público em Produção
- `RESULT_SESSION_PEPPER` → segredo de >= 32 bytes único de Produção
- `PUBLIC_RESULT_SESSION_ENABLED=true` (somente após cutover `202607150002` validado)
- `PHOTO_VALIDATION_KEY_ID` e `PHOTO_VALIDATION_SECRET` → segredos HMAC para fotos de perfil
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_LIVE_ENABLED=true` (para convites e notificações reais)
- `CRON_SECRET` → segredo forte para proteger `/api/cron/sla-alerts`
- **Desativadas / ausentes em Produção:** `PREVIEW_ACCESS_PASSWORD`, `PREVIEW_BARRIER_SECRET`, `AUTO_CONFIRM_TEST_USERS`, `IS_STAGING_PROJECT`.

---

## 4. Domínio `meuchamado.org` e Auth Redirects

1. **Vercel Domains:**
   - Domínio primário canônico: `www.meuchamado.org`
   - Domínio apex: `meuchamado.org` (com redirect `308` para `www.meuchamado.org` tanto no DNS/Vercel quanto reforçado por `src/proxy.ts` para rotas de convite e recuperação).
2. **Supabase Auth (`tzhtvtgzxlfdmeupcgpg` → Authentication → URL Configuration):**
   - `Site URL`: `https://www.meuchamado.org`
   - `Redirect URLs`:
     - `https://www.meuchamado.org/auth/callback`
     - `https://www.meuchamado.org/aceitar-convite`
     - `https://www.meuchamado.org/redefinir-senha`
     - `https://www.meuchamado.org/central-pastoral`

---

## 5. Checklist de Deploy em Produção

1. **Qualidade & Contrato:** `npx tsc --noEmit`, `npm run test:unit`, `npm run test:mobile` e `npm run build` verdes localmente no commit aprovado.
2. **Banco:** Migrações estruturais da Seção 2B e SQL de operador da Seção 2C aplicados em `tzhtvtgzxlfdmeupcgpg`; query `2.2` retornando `0` registros fictícios.
3. **Vercel Env & Domínio:** Todas as variáveis da seção 3 conferidas e `www.meuchamado.org` / `meuchamado.org` com SSL válido.
4. **Publicação (somente após autorização explícita do fundador):**
   Confirmar que `.vercel/project.json` aponta para `prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H` (`projectName: "meuchamado"`) e executar na raiz `C:\Projetos\Meu-Chamado-Codex`:

   ```powershell
   npx vercel deploy --prod --yes
   ```

   *(Nunca rodar `scripts/execute-isolated-deploy.mjs` ou `scripts/deploy-staging-project.mjs` para Produção — aqueles scripts são exclusivos de `meuchamado-staging`.)*
5. **Smoke Test Pós-Deploy em `https://www.meuchamado.org`:**
   - Acessar `https://meuchamado.org` e confirmar redirecionamento para `https://www.meuchamado.org`.
   - Testar login em `/entrar` e troca de igreja na sidebar.
   - Gerar link `/onboarding/[token]` em `/platform/churches`, baixar planilha `.xlsx`, preencher rascunho/planilha e validar importação idempotente.
   - Validar isolamento multi-tenant, sigilo pastoral (`visibility = 'pastoral'`), `/teste` (Teste de Dons) e ausência de erros HTTP 500 nos logs da Vercel.
