# Runbook e Checklist de Migração Supervisionada do DBA

**Projeto:** Meu Chamado  
**Data:** 18 de Outubro de 2026  
**Ambiente Alvo:** Supabase PostgreSQL (Homologação / Produção)  
**Status Atual:** PREPARADO PARA EXECUÇÃO HUMANA SUPERVISIONADA (NÃO APLICADO DE FORMA AUTÔNOMA)

---

## 1. Princípios de Segurança e Pré-requisitos
1. **Backup Pré-Migração:** O DBA deve executar um dump completo (`pg_dump`) antes de aplicar qualquer lote de scripts.
2. **Execução Transacional:** Cada script é delimitado por `BEGIN;` e `COMMIT;`. Se qualquer declaração falhar, o rollback é automático na sessão.
3. **Idempotência:** Todas as criações utilizam `IF NOT EXISTS` para evitar conflito com schemas preexistentes.
4. **Isolamento Multi-Tenant:** RLS obrigatório em 100% das novas tabelas com verificação de vínculo em `church_memberships`.

---

## 2. Ordem de Aplicação dos Scripts

| Ordem | Arquivo de Migração | Módulo | Script de Rollback Correspondente |
| :---: | :--- | :--- | :--- |
| **01** | `supabase/proposed_migrations/202610190001_lifes_and_members.sql` | Lifes e Pequenos Grupos | `supabase/rollback/202610190001_lifes_and_members_rollback.sql` |
| **02** | `supabase/proposed_migrations/202610190002_ministry_scales.sql` | Escalas Ministeriais | `supabase/rollback/202610190002_ministry_scales_rollback.sql` |
| **03** | `supabase/proposed_migrations/202610190003_events_and_registrations.sql` | Eventos e Inscrições | `supabase/rollback/202610190003_events_and_registrations_rollback.sql` |
| **04** | `supabase/proposed_migrations/202610190004_courses_and_leadership.sql` | Cursos e Trilhas | `supabase/rollback/202610190004_courses_and_leadership_rollback.sql` |
| **05** | `supabase/proposed_migrations/202610190005_notifications_and_preferences.sql` | Logs de Notificações | `supabase/rollback/202610190005_notifications_and_preferences_rollback.sql` |

---

## 3. Consultas de Verificação Pós-Aplicação

```sql
-- Verificar existência e integridade das tabelas criadas:
SELECT table_name, rowsecurity 
FROM information_schema.tables t
JOIN pg_tables p ON t.table_name = p.tablename
WHERE table_schema = 'public' 
  AND table_name IN ('lifes', 'life_members', 'ministry_scales', 'scale_assignments', 'events', 'event_registrations', 'courses', 'course_modules', 'course_enrollments', 'notification_logs');

-- Confirmar que todas possuem RLS ativado (rowsecurity = true)
```

---

## 4. Procedimento de Rollback de Emergência
Caso ocorra incompatibilidade ou anomalia operacional durante o piloto:
1. Executar os scripts da pasta `supabase/rollback/` na ordem inversa (05 -> 01).
2. O código da aplicação Meu Chamado possui fallback gracioso e banners informativos para ausência dessas tabelas.
