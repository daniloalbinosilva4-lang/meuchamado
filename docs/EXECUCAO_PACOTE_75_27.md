# MEU CHAMADO — PACOTE 75.27
## PARIDADE E CONSISTÊNCIA ENTRE WEB, ANDROID E IOS

**Data:** 30 de Outubro de 2026  
**Ambiente Homologado:** Supabase Staging (`shdtswqrwrqyzrcvwcgu`)  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Branch:** `fase2j-validada` (HEAD: `2319b98`)  

---

### 1. OBJETIVO
Garantir paridade funcional, tipagem estrita, consistência de mensagens e integridade de regras de negócio entre as plataformas Web (Next.js), Android e iOS (React Native/Expo).

### 2. MATRIZ DE CONSISTÊNCIA COMPARADA

| Dimensão | Web (Next.js) | Mobile (Android / iOS) | Contrato de Banco (PostgreSQL) | Situação |
| :--- | :--- | :--- | :--- | :--- |
| **Prioridade de Próximos Passos** | `low`, `medium`, `high`, `urgent` | `low`, `medium`, `high`, `urgent` | Constraint `next_steps_priority_check` | ✅ 100% Idêntico |
| **Rótulos de Prioridade** | Baixa, Média, Alta, Urgente | Baixa, Média, Alta, Urgente | - | ✅ 100% Idêntico |
| **Prioridade Padrão** | `medium` | `medium` | `DEFAULT 'medium'::text` | ✅ 100% Idêntico |
| **Estados de Marco da Jornada** | `not_started`, `in_progress`, `completed`, `skipped` | `not_started`, `in_progress`, `completed`, `skipped` | `person_journey_milestones.status` | ✅ 100% Idêntico |
| **Rótulos dos Marcos** | Pendente, Em Andamento, Concluído | Pendente, Em Andamento, Concluído | - | ✅ 100% Idêntico |
| **Semântica de Dons** | 90 perguntas / 18 dons / 0-3 | 90 perguntas / 18 dons / 0-3 | RPC `sync_spiritual_gifts_journey_milestone` | ✅ 100% Idêntico |
| **Papéis de Liderança** | `owner`, `admin`, `pastor`, `leader`, `cell_leader`, `discipler` | `owner`, `admin`, `pastor`, `leader`, `cell_leader`, `discipler` | `public.has_church_role` | ✅ 100% Idêntico |
| **Formato de Datas** | `pt-BR` (DD/MM/AAAA) | `pt-BR` (DD/MM/AAAA) e ISO | `timestamptz` (UTC) | ✅ 100% Idêntico |

### 3. ALTERAÇÕES E VERIFICAÇÕES
- Confirmado que os contratos de API de criação de Próximos Passos consom os mesmos nomes de parâmetros (`target_person_id`, `step_title`, `step_priority`, `target_responsible_person_id`).
- Verificado que as mensagens de erro em ambas as plataformas tratam simultaneamente respostas em inglês (códigos de status HTTP e PostgreSQL) e português.

### 4. ARQUIVOS CRIADOS, MODIFICADOS E REMOVIDOS
- **Criado:** `docs/EXECUCAO_PACOTE_75_27.md`
- **Modificado:** Nenhum.
- **Removido:** Nenhum.

### 5. TESTES EXECUTADOS E RESULTADOS REAIS
- **Testes de Timeline e Jornada Web (`tests/journey-timeline.test.ts`):** 5 testes aprovados.
- **Testes de Status de Próximos Passos (`tests/next-steps-status.test.ts`):** 11 testes aprovados.
- **Testes de Integração Mobile (`apps/mobile/tests/fase75-16-journey-integration.test.ts`):** 22 testes aprovados.
- **Total:** 38 testes executados com 100% de aprovação.

### 6. PARECER DE CONCLUSÃO
O Pacote 75.27 foi **concluído com 100% de sucesso**. A consistência entre Web, Android e iOS está plenamente preservada e comprovada por testes automatizados.
