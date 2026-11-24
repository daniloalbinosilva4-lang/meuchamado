# PROJECT STATE — Meu Chamado (Consolidação Operacional)

## 1. Stack & Arquitetura
- **Framework:** Next.js `16.2.10` (App Router, Turbopack, Server Actions, `src/proxy.ts`)
- **UI & Gráficos:** React `19.2.4`, TypeScript `^5`, Tailwind CSS `v4`, `lucide-react`, `recharts`
- **Banco & Auth:** Supabase (`@supabase/supabase-js` `^2.110.1`, `@supabase/ssr` `^0.12.0`, PostgreSQL 17, RLS + RPCs `SECURITY DEFINER`)
- **E-mail:** Resend API via `fetch` (`src/lib/email/teamInvitation.ts`, `src/lib/notifications/service.ts`)
- **Saúde Atual:** `npx tsc --noEmit` (0 erros) e `npm run build` (0 erros)

## 2. Ambientes Oficiais
- **Supabase Staging:** `shdtswqrwrqyzrcvwcgu` | **Web Staging:** `meuchamado-staging` (`meuchamado-staging.vercel.app`)
- **Supabase Produção:** `tzhtvtgzxlfdmeupcgpg` | **Web Produção:** `meuchamado` (`www.meuchamado.org`) — **INTOCÁVEL sem ordem explícita**
- **Mobile Android & iOS (`apps/mobile` — Prontidão para Lojas):** `app.json` padronizado (`org.meuchamado.app`, permissões mínimas `POST_NOTIFICATIONS`/`CAMERA`, `ios.infoPlist` PT-BR), `eas.json` (`preview` `.apk`/iOS físico + `production` `.aab`/autoIncrement apontando para Staging até aprovação de Prod), `.env.example`, visual alinhado à Web (`#F8FAFC`/`#FFFFFF`/`slate-200`, Login contrastado `#0F172A`, botões flexíveis em Escalas sem vazamento), seletor multi-igreja, queries corrigidas (`getVisitors`, `getPendingActions`, `getLifeMembers`), Life com marcação de presença do membro x validação explícita do líder + sugestão/upload de louvores (`202611210012` / `life-worship-assets`), Ministérios com critérios da Jornada 360°, `pushNotificationService.ts` + migration `202611210011`, conformidade LGPD e `apps/mobile/MOBILE_RELEASE_RUNBOOK.md`.

## 3. Mapa de Módulos (Estado Atual)

### `[PRONTO]` (UI + Server Actions/API + Persistência/RPC — Aguardando Migração no Staging)
- **Auth, Multi-tenancy & Convites:** `/entrar`, `/cadastro-igreja`, `/aceitar-convite`, `/recuperar-senha`, `/redefinir-senha`, `/api/auth/*` (`/api/auth/my-churches` via `src/lib/auth/my-churches.ts`, `/api/auth/select-church` e `require-current-church-context.ts` com fallback seguro via `adminClient` estritamente autenticado por `user.id`, dedupe por igreja e aceitação de UUIDs determinísticos), `/api/admin/team` e seletor multi-igreja na sidebar de `AuthenticatedShell.tsx`
- **Onboarding Único Guiado + Planilha Excel (`.xlsx`):** `/onboarding/[token]`, `/api/onboarding/[token]` (`GET`/`PUT`/`POST`), `/api/platform/churches/[churchId]/onboarding-link` (+ botão no `/platform/churches`), `src/lib/onboarding/{token,types,validation,excel,import-service,server-handlers,platform-link-service}.ts` e migration `supabase/proposed_migrations/202611210014_church_onboarding_links_and_drafts.sql` (+ rollback) para tokens hash SHA-256 isolados por `church_id`, rascunho automático (`localStorage` + banco), validação flexível não bloqueante, download/upload `.xlsx` (`xlsx`) com prévia e importação idempotente.
- **Documentação de Produção (`meuchamado.org`):** Checklist completo de verificação de banco, variáveis server/public, domínio `www.meuchamado.org` / `meuchamado.org` e deploy seguro em `docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md`.
- **Layout & Consistência Visual:** `<PageHeader />` (`src/components/layout/PageHeader.tsx`) + visual `#F8FAFC`/`#FFFFFF` full-width (`w-full px-4 lg:px-6`) padronizado em `/painel` (Dashboard Executivo com 4 KPIs, Funil de Integração e Distribuição por Etapas em HTML/CSS responsivo), `/central-pastoral`, `/relatorios`, `/pessoas/[id]`, `/lifes`, `/lifes/[id]`, `/ministerios`, `/escalas`, `/cursos`, `/eventos`, `/comunicacao` e `/financeiro`
- **Plataforma (Onboarding de Igrejas):** `/platform`, `/platform/churches`, `/api/platform/churches/*`
- **Teste Público de Dons & Resultados:** `/teste`, `/resultado`, `/api/public-test/{start,finish,result}`
- **Pessoas & Perfil 360°:** `/pessoas`, `/pessoas/[id]` (layout full-width `w-full px-4 lg:px-6` em visual `#F8FAFC`/`#FFFFFF`, link `+ Novo próximo passo` funcional no cabeçalho ao lado de `Central Pastoral`, correção da coluna `responsible_person_id` em `/proximo-passo`, Jornada horizontal `overflow-x-auto`, `profile-guidance.ts`, orientação operacional determinística, SLA 24h, LGPD, Life e isolamento de `visibility = 'pastoral'`), `/pessoas/[id]/proximo-passo`, `/api/pessoas/*`, `/api/next-steps/*`, `STAGING_RUNBOOK.md`
- **Visitantes, LGPD & SLA 24h (`75.74.1` + `75.74.2` + fix homologação):** `/visitantes`, `src/app/visitantes/actions.ts`, `/api/visitantes/*` (tentativas em `welcome_contact_attempts`, `wa.me` condicionado, escalonamento via RPC incluindo cuidadores aprovados, alertas `<4h`/vencido e proteção contra silenciamento de erro/duplicidade)
- **Cuidador de Referência (`75.74.3`):** `/cuidados`, `src/app/cuidados/actions.ts`, `CaregiverAssignmentManager` em `/pessoas/[id]` (`caregiver_profiles`, `person_caregiver_assignments`, vínculo restrito ativo sem alterar `primary_leader_id`)
- **Discipulado Funcional (Fase 1 Comercial):** `/discipulado`, `src/app/discipulado/actions.ts`, `DiscipleshipClient`, `src/lib/discipleship/eligible-disciplers.ts` (atribuição de discipulador incluindo líderes de Life e cuidadores aprovados, fallback idempotente de `journey_responsible_changed`, encontros em `journey_events`, filtros por papel e ocultação de `visibility = 'pastoral'`)
- **Jornada Personalizável & Motor:** `/admin/jornada`, `/api/journey/{start,responsible}`, `/api/journey/milestones/{start,complete}`
- **Pequenos Grupos (Lifes):** `/lifes`, `/lifes/[id]`, `src/app/lifes/actions.ts`, `LifeMeetingsAndMultiplication` (encontros em `life_meetings`, presença em `life_meeting_attendances` com contador de visitantes e multiplicação com preservação histórica via `202611210007`)
- **Ministérios, Painel & Admin:** `/ministerios`, `/ministerios/[id]`, `/painel`, `/admin` (painéis principais padronizados em `#FFFFFF` / `#F8FAFC` com sidebar `#0B1D36`)
- **Seed Idempotente Paz Church Mogi das Cruzes (`202611210006`) & Simulação Completa (`202611210010` + limpeza `202611210013`):** `supabase/proposed_migrations/202611210006_seed_paz_church_mogi_das_cruzes.sql` (já aplicada no Staging com 13 ministérios reais, 4 Life Groups reais e Jornada 10 marcos), `supabase/proposed_migrations/202611210010_seed_full_simulation_staging.sql` (mantendo apenas vínculo `owner` na `Paz Church Mogi das Cruzes` sem dados fictícios, e populando Blocos 1–5 completos nas outras 6 igrejas alvo: `Kadosh Mogi`, `Comunidade Caminho`, `Igreja Esperança Viva`, `Comunidade Fonte de Vida`, `Igreja Nova Aliança` e `Teste Church`, preservando `Igreja Estrangeira %` e `Igreja Homologação Preview %`) e `supabase/proposed_migrations/202611210013_cleanup_paz_church_simulation_staging.sql` para limpar eventual simulação prévia da `Paz Church Mogi das Cruzes` sem afetar ministérios/Lifes reais.

- **Escalas, Cursos & Eventos (Fases 6, 7 e 8 — Bloco 3):** `/escalas` (`createMinistryScaleAction`, detecção de conflito, confirmação/substituição via `confirmation_status`), `/cursos` (criação de curso/módulos, matrículas e conclusão granular), `/eventos` (criação, inscrição de membros/visitantes/infantil e check-in rápido) — via `202611210008_scales_courses_events_full_workflow.sql`

- **Central Pastoral (`/central-pastoral`):** Alertas `<4h`/vencido, ocultação de sigilo pastoral e visão/filtro **Cobertura P1** (membros >30 dias sem interação & voluntários sem cuidador/discipulador).
- **Comunicação & Cron SLA (`/comunicacao`, `/api/cron/sla-alerts`):** Disparos segmentados (Ministério, Life, Visitantes consentidos LGPD) com `notification_logs`, `RESEND_LIVE_ENABLED` e endpoint autenticado por `CRON_SECRET`.
- **Relatórios / BI Executivo & Recomendações (`/relatorios`):** Retenção de visitantes, funil `Visitante -> Life -> Discipulado`, engajamento ministerial e cruzamento determinístico Dons x Ministérios.
- **Financeiro Isolado (Fase 14 — Bloco 5):** `/financeiro`, `/api/financeiro/export` e `202611210009_church_financial_core.sql` (`financial_categories`, `financial_cost_centers`, `financial_transactions` com RLS via `has_church_financial_access` restrita a `owner`, `administrator` ou `metadata.financial_access = 'true'`, resumo do período e exportação CSV).

### `[PARCIAL]`
- As migrações estruturais `202611210001`..`202611210009` estão presentes no schema do Supabase Staging (`shdtswqrwrqyzrcvwcgu`, verificado por inspeção somente leitura; tabelas paralelas `care_cases`, `care_interactions` e `discipleship_meetings` não existem no schema canônico). A seed `202611210010_seed_full_simulation_staging.sql` (atualizada sem fictícios na Paz Church e restrita a Staging), as migrations `202611210011`..`202611210013` (Staging), `202611210014_church_onboarding_links_and_drafts.sql` e `202611210015_ensure_platform_operator_danilo_staging.sql` (`platform_operators` + ativação de `daniloalbino@live.com`) aguardam execução no SQL Editor do Staging.

### `[MOCK/VAZIO]`
- **Páginas Estáticas / Vitrine:** `/`, `/cadastro`, `/fundacao`, `/termos`, `/acesso-negado`, `/design-system`
- **Worker de Notificações (`src/lib/notifications/service.ts`):** `isDryRun ?? true` por padrão; sem cron job ativo.

## 4. Regras Críticas & Guardrails Inegociáveis
1. **Isolamento Multi-tenant & RLS:** Toda query/escrita filtra por `church_id` validado via `resolveCurrentChurchContext`. RLS ativo em 100% das tabelas; RPCs `SECURITY DEFINER` com `SET search_path = public, pg_temp`.
2. **Privacidade & Sigilo Pastoral:** Consentimento LGPD em `person_contact_consents` (ausência = `'denied'`). Cuidadores veem apenas seus vínculos ativos operacionais; registros com `visibility = 'pastoral'` ficam estritamente ocultos para quem não é `pastor` ou `owner`. Nunca sobrescrever `people.primary_leader_id` ao designar cuidador.
3. **Zero Motores Paralelos:** Reutilizar `next_steps` (`origin = 'module'`), `person_journeys`, `journey_events` (`origin = 'discipleship'`) e `lifes`.
4. **Teste de Dons P0 & Jornada Intactos:** Preservar 90 perguntas / 18 dons (`spiritual_gifts_test`) e `recompact_church_journey_milestones_positions`.
5. **Escopo & Git:** Não apontar ambientes para Produção (`tzhtvtgzxlfdmeupcgpg` / `www.meuchamado.org`) nem quebrar contratos v10 de `apps/mobile`; nunca executar `checkout`, `reset`, `clean`, `rebase`, commit ou push sem ordem explícita.
