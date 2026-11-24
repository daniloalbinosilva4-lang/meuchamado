# STAGING RUNBOOK — Acolhimento, Cuidados, Discipulado e Perfil 360°

> **Escopo exclusivo de Staging:** Projeto Supabase `shdtswqrwrqyzrcvwcgu` e Vercel Staging `https://meuchamado-staging.vercel.app`.
> **NUNCA** executar este runbook contra Produção (`tzhtvtgzxlfdmeupcgpg` / `www.meuchamado.org`).

---

## 0. Pré-check do Ambiente Staging

1. **Supabase Staging (`shdtswqrwrqyzrcvwcgu`):**
   - Confirmar no Supabase Dashboard se o projeto `shdtswqrwrqyzrcvwcgu` está ativo (se estiver pausado por inatividade / `NXDOMAIN`, restaurar/unpause primeiro e aguardar o healthcheck do Auth/REST).
   - Confirmar se as migrações anteriores do Pacote `75.74.1` (`202611130001_visitor_consent_and_reception_foundation.sql` e `202611130002` — aplicadas em `2026-11-13`) permanecem aplicadas após eventual restauração.
2. **Preservação de Contratos:**
   - Não alterar tabelas/RPCs da Jornada Personalizável (`recompact_church_journey_milestones_positions`), do Teste de Dons (`spiritual_gifts_test` / `descobrir_dons`), nem quebrar o contrato base v10 de `apps/mobile`.

---

## 1. Ordem Exata de Aplicação das Migrações SQL (Staging)

Aplicar no SQL Editor do Supabase Staging (`shdtswqrwrqyzrcvwcgu`) **exatamente nesta ordem**:

1. **SLA 24h & Tentativas de Contato (Pacote 75.74.2):**
   - Migração: `supabase/proposed_migrations/202611210001_welcome_contact_attempts_and_sla.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210001_welcome_contact_attempts_and_sla_rollback.sql`

2. **Cuidadores de Referência & Matriz de Cuidados (Pacote 75.74.3):**
   - Migração: `supabase/proposed_migrations/202611210002_caregiver_profiles_and_assignments.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210002_caregiver_profiles_and_assignments_rollback.sql`

3. **Encontros de Discipulado & Visibilidade Pastoral (Discipulado Fase 1):**
   - Migração: `supabase/proposed_migrations/202611210003_discipleship_meetings_and_visibility.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210003_discipleship_meetings_and_visibility_rollback.sql`

4. **Correções de Homologação (Visibilidade de Visitantes & Cuidadores como Responsáveis):**
   - Migração: `supabase/proposed_migrations/202611210004_visitor_visibility_and_caregiver_responsibles.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210004_visitor_visibility_and_caregiver_responsibles_rollback.sql`

5. **Seed de Evento de Responsável & Discipuladores Elegíveis (Líderes de Life + Cuidadores Aprovados):**
   - Migração: `supabase/proposed_migrations/202611210005_fix_journey_responsible_event_type.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210005_fix_journey_responsible_event_type_rollback.sql`

6. **Seed Idempotente Paz Church Mogi das Cruzes (Igreja + Owner + Jornada + 13 Ministérios + 4 Life Groups):**
   - Migração: `supabase/proposed_migrations/202611210006_seed_paz_church_mogi_das_cruzes.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210006_seed_paz_church_mogi_das_cruzes_rollback.sql`

7. **Encontros, Presença & Multiplicação de Lifes (Fase 3):**
   - Migração: `supabase/proposed_migrations/202611210007_life_meetings_attendance_and_multiplication.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210007_life_meetings_attendance_and_multiplication_rollback.sql`

8. **Escalas Ministeriais, Cursos & Formação e Eventos + Check-in (Fases 6, 7 e 8):**
   - Migração: `supabase/proposed_migrations/202611210008_scales_courses_events_full_workflow.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210008_scales_courses_events_full_workflow_rollback.sql`

9. **Módulo Financeiro da Igreja (Fase 14 — RLS Estrita):**
   - Migração: `supabase/proposed_migrations/202611210009_church_financial_core.sql`
   - Rollback (caso necessário): `supabase/rollback/202611210009_church_financial_core_rollback.sql`

10. **Seed Idempotente de Simulação Completa (Blocos 1–5 nas 6 Igrejas de Simulação + Owner na Paz Church):**
    - Migração: `supabase/proposed_migrations/202611210010_seed_full_simulation_staging.sql`
    - Rollback (caso necessário): `supabase/rollback/202611210010_seed_full_simulation_staging_rollback.sql`
    - *Escopo estrito:* Na `Paz Church Mogi das Cruzes`, garante apenas o vínculo `owner` ativo de `daniloalbino@live.com` (preservando exclusivamente seus ministérios reais e Life Groups reais da `202611210006`, sem criar pessoas/dados fictícios). Popula simulação completa nas demais 6 igrejas alvo (`Kadosh Mogi`, `Comunidade Caminho`, `Igreja Esperança Viva`, `Comunidade Fonte de Vida`, `Igreja Nova Aliança` e `Teste Church`), preservando igrejas sintéticas de teste automatizado (`Igreja Estrangeira %`, `Igreja Homologação Preview %`) intactas.

11. **Tokens Push Mobile Android & iOS (`device_push_tokens` — Sprint Mobile):**
    - Migração: `supabase/proposed_migrations/202611210011_mobile_device_push_tokens.sql`
    - Rollback (caso necessário): `supabase/rollback/202611210011_mobile_device_push_tokens_rollback.sql`
    - *Escopo:* Cria `public.device_push_tokens` com constraint única `(auth_user_id, expo_push_token)` e RLS estrita (`auth.uid() = auth_user_id` + vínculo ativo `church_id`).

12. **Presença no Life com Validação do Líder, Louvores/Cifras & Critérios Jornada 360° nos Ministérios:**
    - Migração: `supabase/proposed_migrations/202611210012_life_attendance_worship_and_ministry_criteria.sql`
    - Rollback (caso necessário): `supabase/rollback/202611210012_life_attendance_worship_and_ministry_criteria_rollback.sql`
    - *Escopo:* Adiciona `attendance_status`/`validated_by_person_id`/`validated_at` e RPCs `mark_life_meeting_attendance` + `validate_life_meeting_attendances` em `life_meeting_attendances`, tabela `life_worship_songs` + bucket privado `life-worship-assets` isolado por `church_id`, e `ministries.journey_criteria`.

13. **Limpeza Cirúrgica de Dados Fictícios na Paz Church Mogi das Cruzes (Staging):**
    - Migração: `supabase/proposed_migrations/202611210013_cleanup_paz_church_simulation_staging.sql`
    - Nota de reversão: `supabase/rollback/202611210013_cleanup_paz_church_simulation_staging_rollback.sql`
    - *Escopo:* Remove qualquer pessoa fictícia, visitante, próximo passo, tentativa, cuidador, jornada, evento de timeline, resultado de dons, encontro de Life, escala, curso, evento, log de notificação e lançamento financeiro semeados pela `202611210010` especificamente na `Paz Church Mogi das Cruzes`, preservando 100% dos 13 ministérios reais, dos 4 Life Groups reais e do vínculo `owner` ativo de `daniloalbino@live.com` (`person_id` real ou `NULL`).

14. **Onboarding Único por Token + Planilha Excel (`.xlsx`):**
    - Migração: `supabase/proposed_migrations/202611210014_church_onboarding_links_and_drafts.sql`
    - Rollback (caso necessário): `supabase/rollback/202611210014_church_onboarding_links_and_drafts_rollback.sql`
    - *Escopo:* Cria `public.church_onboarding_links` com `token_hash` SHA-256, expiração, revogação, `draft_payload` JSONB e RLS para `/onboarding/[token]`, `/api/onboarding/[token]` e `/api/platform/churches/[churchId]/onboarding-link`. *(Documentação para Produção em `docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md` mantendo `202611210010` e `202611210013` estritamente em Staging.)*

15. **Operador da Plataforma (`public.platform_operators` — Staging):**
    - Migração: `supabase/proposed_migrations/202611210015_ensure_platform_operator_danilo_staging.sql`
    - Rollback (caso necessário): `supabase/rollback/202611210015_ensure_platform_operator_danilo_staging_rollback.sql`
    - *Escopo:* Garante `public.platform_operators` (espelhando `20261012180000_platform_operators.sql`) e cadastra/ativa `daniloalbino@live.com` para acesso a `/platform/churches` e geração de links `/onboarding/[token]`.

---

## 2. Verificação Pós-Migração no Banco (Staging)

Executar uma checagem rápida no SQL Editor do Staging para confirmar:
- Existência das novas tabelas/colunas e políticas RLS com isolamento por `church_id`.
- Integridade das constraints de `next_steps` (incluindo origem de acolhimento) e `journey_events.visibility` (`'pastoral'` vs operacional).
- Presença de `person_contact_consents` íntegro para cadastros de visitantes.
- Existência da tabela `public.device_push_tokens` com RLS ativa para autenticação mobile Android/iOS.
- Existência de `life_meeting_attendances.attendance_status`, `public.life_worship_songs` (+ bucket `life-worship-assets`) e `public.ministries.journey_criteria`.
- Vínculo ativo (`role = 'owner'`, `status = 'active'`, `accepted_at IS NOT NULL`) de `daniloalbino@live.com` nas 7 igrejas alvo (com `person_id IS NOT NULL` nas 6 igrejas de simulação e sem pessoas/dados fictícios na `Paz Church Mogi das Cruzes`), preservação dos 13 ministérios e 4 Life Groups reais da `Paz Church Mogi das Cruzes`, e zero alteração nas igrejas sintéticas `Igreja Estrangeira %` e `Igreja Homologação Preview %`.

---

## 3. Deploy Isolado no Vercel Staging

Executar o deploy isolado a partir do diretório do repositório (`C:\Projetos\Meu-Chamado-Codex`) **sem** alterar `.vercel/project.json` local:

```powershell
node scripts/execute-isolated-deploy.mjs
```

*(O script utiliza o diretório isolado configurado para Staging, preservando o link de Produção intacto.)*

---

## 4. Checklist de Homologação Visual e Funcional (Staging)

Validar na URL `https://meuchamado-staging.vercel.app` usando perfis distintos (`owner`/`pastor` vs `leader`/membro comum):

1. **Visitantes e SLA 24h (`/visitantes` e `/central-pastoral`):**
   - Cadastrar visitante com e sem consentimento LGPD (`person_contact_consents`).
   - Confirmar que visitante com consentimento gera tarefa de primeiro contato com contagem de SLA 24h.
   - Registrar tentativa de contato (`RegisterAttemptModal`) e escalonamento (`EscalateStepModal`), validando transição de badge (`Em dia`, `<4h`, `Atrasado`).
2. **Cuidadores de Referência (`/cuidados`):**
   - Atribuir Cuidador de Referência a uma pessoa e validar que `people.primary_leader_id` **não** é sobrescrito.
3. **Discipulado (`/discipulado`):**
   - Acessar o painel de discipulado, registrar encontro e confirmar que notas operacionais aparecem na linha do tempo comum enquanto notas `visibility = 'pastoral'` ficam isoladas.
4. **Perfil 360° (`/pessoas/[id]`):**
   - **Header 360°:** Verificar exibição de estágio na Jornada, vínculo com Life (quando ativo), badge de consentimento LGPD e controle `Discipulador / Líder Responsável` (`ResponsibleLeaderManager`) sem conflitar com `CaregiverAssignmentManager`.
   - **Próxima Ação & Orientação Operacional:** Conferir card destacado de próximo passo com badge de SLA 24h e checklist determinístico `"Orientação Operacional"`.
   - **Linha do Tempo:** Verificar rolagem (`max-h-[460px]`) exibindo apenas eventos operacionais para perfis não pastorais.
   - **Dons e Chamado:** Confirmar exibição apenas de pontuações reais do banco (top 3 + gráfico `<GiftsChart />`), sem notas inventadas e mantendo o bloqueio do Teste de Dons (`spiritual_gifts_test` / `descobrir_dons`).
   - **Observações Pastorais:** Logar como `owner`/`pastor` e confirmar exibição de `person_journeys.notes` + eventos `visibility = 'pastoral'`; logar como outro perfil e confirmar que aparece apenas o card `"Área restrita"`.
5. **Lifes, Escalas, Cursos, Eventos, Comunicação, BI, Financeiro & Mobile (Blocos 2–6):**
   - Validar registro de encontro + presença + multiplicação em `/lifes/[id]`.
   - Validar seletor multi-igreja na sidebar (`daniloalbino@live.com` alternando entre as 7 igrejas alvo: `Paz Church Mogi das Cruzes`, `Kadosh Mogi`, `Comunidade Caminho`, `Igreja Esperança Viva`, `Comunidade Fonte de Vida`, `Igreja Nova Aliança` e `Teste Church`), novo Dashboard Executivo em `/painel` e consistência visual `#F8FAFC`/`#FFFFFF` + `<PageHeader />` em `/lifes`, `/ministerios`, `/escalas`, `/cursos`, `/eventos`, `/comunicacao`, `/relatorios` e `/financeiro`.
   - Validar criação e alocação com conflito em `/escalas`, trilhas em `/cursos`, inscrições/check-in em `/eventos`.
   - Validar filtro **Cobertura P1** em `/central-pastoral`, comunicados em `/comunicacao` (`RESEND_LIVE_ENABLED` / `CRON_SECRET` em `/api/cron/sla-alerts`) e BI + Dons x Ministérios em `/relatorios`.
   - Validar acesso restrito a `/financeiro` (permitido para `owner`/`administrator` ou `metadata.financial_access = 'true'`; negado para `leader`/`member`/`pastor` sem flag) e exportação `/api/financeiro/export`.
   - Validar `npm run test:mobile` com contratos Web v1 alinhados.
