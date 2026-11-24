# MEU CHAMADO — PACOTE 75.73.1
## AUDITORIA ARQUITETURAL E ESPECIFICAÇÃO DA JORNADA PERSONALIZÁVEL

**Data de Execução:** 08/11/2026  
**Repositório:** `C:\Projetos\Meu-Chamado-Codex`  
**Ambiente Auditado (Modo Read-Only):**
- **Supabase Staging:** `shdtswqrwrqyzrcvwcgu`
- **Vercel Staging:** `meuchamado-staging` (`https://meuchamado-staging.vercel.app`)

**Ambientes Estritamente Preservados e Proibidos:**
- **Supabase Produção:** `tzhtvtgzxlfdmeupcgpg`
- **Vercel Produção:** `meuchamado`
- **Domínio Oficial de Produção:** `https://www.meuchamado.org`
- **Mobile / Android:** v10 (100% intocado)

---

### 1. OBJETIVO DA MISSÃO

1. **Etapa A — Validação Técnica do Cadastro no Life:**
   - Realizar auditoria exclusivamente READ-ONLY no Supabase Staging para inspecionar o cadastro real realizado pelo proprietário na interface Web Staging no Life Diflen, confirmando a persistência atômica dos dados, integridade relacional, conformidade multi-tenant e ausência de efeitos colaterais.
2. **Etapa B — Auditoria e Especificação da Jornada Personalizável:**
   - Mapear exaustivamente a arquitetura atual da Jornada Ministerial (banco de dados, regras de negócio, RPCs, APIs, Web e Mobile).
   - Produzir uma especificação funcional e arquitetural executável para transformar a Jornada em uma estrutura configurável por igreja, garantindo a preservação imutável do histórico espiritual das pessoas e compatibilidade retroativa com todas as plataformas.
   - **Diretriz Estrita:** Nenhuma alteração de código ou migração remota foi executada nesta missão; escopo focado em auditoria e especificação técnica.

---

### 2. RELATÓRIO DA ETAPA A — AUDITORIA DO CADASTRO REAL NO LIFE DIFLEN

A auditoria foi conduzida via consultas somente leitura no catálogo do PostgreSQL no Supabase Staging (`shdtswqrwrqyzrcvwcgu`).

#### A. Identificação do Grupo e da Igreja
- **Igreja:** `Teste Church` (`id: 91b66075-0300-461f-a731-4f2f337f8332`)
- **Pequeno Grupo:** `Diflen` (`id: fe708325-45c4-4510-a3f4-fe64652073b5`)
- **Status do Grupo:** `is_active: true`, `church_id: 91b66075-0300-461f-a731-4f2f337f8332`

#### B. Registro Recém-Criado Auditado (Dados Pessoais Mascarados)
- **Identificador em `public.people`:** `98efe54f-927d-4337-a5e0-326c1634df69`
- **Identificador em `public.life_members`:** `811478ce-19fa-41e2-aa8a-2ab83cbbdbbf`
- **Data/Hora de Gravação:** `2026-11-08 14:45:50.498859+00`
- **Papel Atribuído:** `role = 'member'` (Participante)
- **Situação Cadastral:** `situation = 'active'`
- **Origem do Cadastro:** `origin = 'life'`
- **Metadados de Auditoria:**
  ```json
  {
    "created_via": "life_detail_modal",
    "life_id": "fe708325-45c4-4510-a3f4-fe64652073b5",
    "created_by_role": "owner"
  }
  ```

#### C. Confirmação dos 10 Critérios de Aceite da Etapa A:

| # | Critério de Aceite | Status | Evidência Técnica |
| :-: | :--- | :-: | :--- |
| **1** | Existência do cadastro em `public.people` | **CONFIRMADO** | Registro localizado com ID `98efe54f-927d-4337-a5e0-326c1634df69`. |
| **2** | Pertencimento à Teste Church | **CONFIRMADO** | `people.church_id = '91b66075-0300-461f-a731-4f2f337f8332'`. |
| **3** | Existência do vínculo em `public.life_members` | **CONFIRMADO** | Registro `811478ce-19fa-41e2-aa8a-2ab83cbbdbbf` ativo. |
| **4** | Pertencimento ao Life Diflen | **CONFIRMADO** | `life_members.life_id = 'fe708325-45c4-4510-a3f4-fe64652073b5'`. |
| **5** | Papel de Participante | **CONFIRMADO** | `life_members.role = 'member'`. |
| **6** | Ausência de duplicidades | **CONFIRMADO** | Exatamente 1 registro em `people` e 1 registro em `life_members` para a pessoa. Total do grupo = 3 membros. |
| **7** | Integridade das chaves estrangeiras | **CONFIRMADO** | FKs válidas e respeitadas (`life_id -> lifes.id`, `person_id -> people.id`). |
| **8** | Compatibilidade com cadastro geral | **CONFIRMADO** | Presente em `public.people`, listada normalmente nas consultas de `/pessoas`. |
| **9** | Ausência de vínculos com outra igreja | **CONFIRMADO** | 100% isolado no tenant `Teste Church`; zero vínculos externos. |
| **10** | Coerência com a interface Web | **CONFIRMADO** | O banco reflete exatamente os 3 membros exibidos na tela. Timestamps de `people` e `life_members` coincidem ao microssegundo (`14:45:50.498859+00`), comprovando persistência atômica via procedure PostgreSQL `create_person_and_add_to_life`. |

---

### 3. RELATÓRIO DA ETAPA B — DIAGNÓSTICO DA ARQUITETURA DA JORNADA ATUAL

A inspeção detalhada do modelo atual revelou o funcionamento dos 12 tópicos fundamentais da Jornada:

#### 1. Definição dos 10 Marcos Atuais
- Os dez marcos estão instanciados no banco na tabela `public.journey_milestones`, vinculados ao modelo padrão da congregação (`public.journey_models`).
- Na congregação *Teste Church*, o modelo ativo (`c3199f52-d3d7-45b6-889c-c0643d92df38`) possui:
  1. `first_contact` — Primeiro Contato (posição 1)
  2. `integration` — Integração (posição 2)
  3. `community_life` — Life (posição 3)
  4. `baptism` — Batismo (posição 4)
  5. `growth` — Crescimento (posição 5)
  6. `spiritual_gifts_test` — Teste de Dons (posição 6)
  7. `calling_discovery` — Descoberta do Chamado (posição 7)
  8. `service` — Serviço (posição 8)
  9. `leadership` — Liderança (posição 9)
  10. `multiplication` — Multiplicação (posição 10)

#### 2. Tabelas de Definição
- `public.journey_models`: define o modelo de jornada da igreja (`church_id`, `name`, `is_default`, `status`, `version`, `settings`).
- `public.journey_milestones`: define cada etapa do modelo (`journey_model_id`, `internal_key`, `display_name`, `description`, `position`, `icon_name`, `is_required`, `is_active`, `completion_criteria`, `suggested_actions`).
- `public.journey_event_types`: define os tipos de eventos do sistema (`journey_milestone_completed`, `journey_started`, `spiritual_gifts_test_completed`).

#### 3. Tabelas de Registro e Conclusão
- `public.person_journeys`: cabeçalho da jornada da pessoa (`church_id`, `person_id`, `journey_model_id`, `current_milestone_id`, `progress_percent`, `status`, `started_at`, `completed_at`).
- `public.person_journey_milestones`: histórico de conclusão por marco (`person_journey_id`, `milestone_id`, `status`, `started_at`, `completed_at`, `completed_by`, `completion_source`, `notes`).
- `public.journey_events`: eventos da timeline imutável (`church_id`, `person_id`, `title`, `description`, `occurred_at`, `metadata`).

#### 4. Cálculo do Progresso Percentual
- **No Banco (`complete_journey_milestone` / `sync_spiritual_gifts_journey_milestone`):**
  $$\text{Progresso} = \text{round}\left(\frac{\text{Concluídos}}{\text{Total Ativos}} \times 100, 2\right)$$
  - Denominador atual: `COUNT(*) FROM journey_milestones WHERE journey_model_id = :id AND is_active = true`.
  - Numerador: `COUNT(*) FROM person_journey_milestones WHERE person_journey_id = :id AND status = 'completed'`.
- **No Mobile (`journeyCalculator.ts`):** `(completed / total) * 100`.
- **Necessidade de Evolução:** Incorporar suporte a etapas opcionais (`is_required = false`) e evitar distorção do percentual quando etapas antigas forem arquivadas após a conclusão da pessoa.

#### 5. Eventos Gerados Automaticamente
- Conclusão de marco: `journey_milestone_completed` contendo nos metadados o marco concluído e o próximo marco recomendado.
- Teste de Dons: `spiritual_gifts_test_completed` com metadados do resultado.
- Inicialização de Jornada: `journey_started`.

#### 6. Regras com Acoplamento a Chaves / Códigos Fixos
- `spiritual_gifts_test` / `spiritual_gifts`: Proteção P0 no servidor. Não permite conclusão manual via interface pastoral (somente avança mediante finalização real do teste de 90 perguntas com 18 pontuações).
- `baptism`: Lógica de fallback para batismo implementada nas telas web.
- `CanonicalMilestoneCode`: Enumeração de 10 chaves fixas em TypeScript no Mobile (`apps/mobile/src/types/journey.ts`).

#### 7. Integração do Teste de Dons com a Jornada
- A RPC `sync_spiritual_gifts_journey_milestone` é invocada após a gravação do resultado de dons:
  - Valida as 90 respostas e 18 pontuações legítimas.
  - Localiza o marco no modelo da igreja por `internal_key IN ('spiritual_gifts_test', 'spiritual_gifts')`.
  - Se a igreja tiver o marco, atualiza `person_journey_milestones` com `completion_source = 'module'`, avança a jornada e grava o evento.
  - **Flexibilidade Existente:** Se a igreja NÃO tiver a etapa de Teste de Dons no seu modelo personalizado, a procedure já responde graciosamente com `no_gifts_milestone_in_model`, preservando o resultado do teste sem quebrar a jornada.

#### 8. Associação dos Próximos Passos
- A tabela `public.next_steps` possui `milestone_id` e `action_key`.
- Ao concluir uma etapa via RPC, o sistema bloqueia se houver ação pastoral pendente associada àquele marco.
- Na tela `/pessoas/[id]/proximo-passo`, os templates sugeridos são filtrados pelo marco atual da pessoa.

#### 9. Preservação dos Históricos Espirituais
- O histórico reside em `person_journey_milestones` e `journey_events`.
- Ao arquivar uma etapa (`is_active = false`), a chave estrangeira permanece intacta e o registro histórico continua acessível com data, autor e anotações.
- **Regra Fundamental:** É proibida a exclusão física (`DELETE`) de etapas que possuam vínculos históricos.

#### 10. Representação no Mobile (Android e iOS)
- O aplicativo mobile atual (`apps/mobile`) utiliza `journeyService.ts` e tenta mapear as etapas retornadas do banco para um conjunto fixo de constantes (`CANONICAL_JOURNEY_MILESTONES`).
- Para suportar modelos personalizados por congregação, o aplicativo móvel precisará renderizar a lista dinâmica de etapas recebida do banco, mantendo os ícones e títulos customizados.

#### 11. Telas que Precisarão de Adaptação
- **Nova:** Editor de Jornada da Igreja (`/admin/jornada` ou `/configuracoes/jornada`).
- **Existentes:**
  - Perfil 360° (`/pessoas/[id]`): renderização dinâmica de etapas e exibição de histórico de etapas arquivadas.
  - Próximos Passos (`/pessoas/[id]/proximo-passo`): seleção de etapa dinâmica da congregação.
  - Central Pastoral (`/central-pastoral`): distribuição de membros por etapas dinâmicas.
  - Discipulado (`/discipulado`): filtro de marcos do modelo da congregação ativa.
  - Painel / Dashboard (`/painel`): métricas dinâmicas.
  - Telas Mobile: `MemberJourneyScreen`, `ActionsScreen`.

#### 12. Contratos Canônicos a Preservar
- Isolamento multi-tenant intransigente (`church_id`).
- Imutabilidade do Teste de Dons (90 perguntas e 18 resultados).
- Integridade referencial das chaves estrangeiras.
- Bloqueio manual do Teste de Dons (Regra P0).

---

### 4. DOCUMENTOS GERADOS NA MISSÃO

Para orientar a futura implementação técnica sem ambiguidades, foram elaborados dois documentos canônicos completos:

1. **Especificação Funcional:**  
   👉 [`docs/ESPECIFICACAO_FUNCIONAL_JORNADA_PERSONALIZAVEL.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/ESPECIFICACAO_FUNCIONAL_JORNADA_PERSONALIZAVEL.md)  
   Contém a visão do produto, requisitos de usuário, regras de negócio para criação, edição, reordenação e arquivamento de etapas, modelos iniciais por denominação e critérios de aceitação.

2. **Especificação Arquitetural e Técnica:**  
   👉 [`docs/ARQUITETURA_JORNADA_PERSONALIZAVEL.md`](file:///C:/Projetos/Meu-Chamado-Codex/docs/ARQUITETURA_JORNADA_PERSONALIZAVEL.md)  
   Contém o diagrama de dados (Mermaid), modelagem de schema, propostas de procedures PostgreSQL com row-level locks, design de APIs/Server Actions, fórmulas para cálculo de progresso com etapas opcionais e arquivadas, análise de impacto em cada módulo, estratégia de migração sem quebra de mobile e plano de fases (MVP, Importante, Futuro).

---

### 5. CONCLUSÃO E PRONTIDÃO

- **Validação do Life Diflen:** 100% homologado no banco e na interface.
- **Diagnóstico da Jornada:** Concluído com mapeamento completo de dependências e salvaguardas.
- **Implementação:** Nenhuma linha de código ou migração da Jornada foi alterada prematuramente. O projeto está 100% preparado e especificado para iniciar o ciclo de desenvolvimento do MVP quando aprovado pelo proprietário.
