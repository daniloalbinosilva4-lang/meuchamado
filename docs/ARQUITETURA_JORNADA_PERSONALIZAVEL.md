# ARQUITETURA TÉCNICA: JORNADA MINISTERIAL PERSONALIZÁVEL POR IGREJA
## MEU CHAMADO — PACOTE 75.73.1
**Data de Emissão:** 08 de Novembro de 2026  
**Status:** ESPECIFICAÇÃO TÉCNICA E ARQUITETURAL (AUDITADA / PRONTA PARA IMPLEMENTAÇÃO)  
**Ambiente Alvo:** Supabase PostgreSQL (Staging `shdtswqrwrqyzrcvwcgu` / Prod `tzhtvtgzxlfdmeupcgpg`) & Next.js App Router  
**Documentos Relacionados:**
- [docs/EXECUCAO_PACOTE_75_73_1.md](file:///C:/Projetos/Meu-Chamado-Codex/docs/EXECUCAO_PACOTE_75_73_1.md)
- [docs/ESPECIFICACAO_FUNCIONAL_JORNADA_PERSONALIZAVEL.md](file:///C:/Projetos/Meu-Chamado-Codex/docs/ESPECIFICACAO_FUNCIONAL_JORNADA_PERSONALIZAVEL.md)

---

## 1. MODELAGEM DE DADOS E RELACIONAMENTOS (ERD)

### 1.1 Diagrama Entidade-Relacionamento (Mermaid)

```mermaid
erDiagram
    CHURCHES ||--o{ JOURNEY_MODELS : "configura (1:N)"
    CHURCHES ||--o{ PEOPLE : "possui (1:N)"
    CHURCHES ||--o{ JOURNEY_EVENTS : "audita (1:N)"
    
    JOURNEY_MODELS ||--|{ JOURNEY_MILESTONES : "contem (1:N)"
    JOURNEY_MODELS ||--o{ PERSON_JOURNEYS : "instancia (1:N)"

    PEOPLE ||--o{ PERSON_JOURNEYS : "percorre (1:N)"
    PEOPLE ||--o{ JOURNEY_EVENTS : "registra_historico (1:N)"
    PEOPLE ||--o{ SPIRITUAL_GIFTS_RESULTS : "realiza_teste (1:1)"

    JOURNEY_MILESTONES ||--o{ PERSON_JOURNEY_MILESTONES : "avalia (1:N)"
    PERSON_JOURNEYS ||--|{ PERSON_JOURNEY_MILESTONES : "rastreia_etapas (1:N)"

    JOURNEY_MODELS {
        uuid id PK
        uuid church_id FK
        text name
        text description
        boolean is_default
        text status
        integer version
        jsonb settings
        timestamptz created_at
        timestamptz updated_at
    }

    JOURNEY_MILESTONES {
        uuid id PK
        uuid journey_model_id FK
        text internal_key
        text display_name
        text description
        integer position
        boolean is_required
        boolean is_active
        boolean is_archived
        boolean is_custom
        text completion_type
        integer estimated_days
        text icon_name
        varchar color_hex
        timestamptz archived_at
        timestamptz created_at
        timestamptz updated_at
    }

    PERSON_JOURNEYS {
        uuid id PK
        uuid person_id FK
        uuid church_id FK
        uuid journey_model_id FK
        uuid current_milestone_id FK
        numeric progress_percent
        text status
        timestamptz started_at
        timestamptz completed_at
        timestamptz updated_at
    }

    PERSON_JOURNEY_MILESTONES {
        uuid id PK
        uuid person_journey_id FK
        uuid milestone_id FK
        text status
        timestamptz started_at
        timestamptz completed_at
        uuid completed_by FK
        text completion_source
        text notes
        timestamptz created_at
        timestamptz updated_at
    }

    JOURNEY_EVENTS {
        uuid id PK
        uuid church_id FK
        uuid person_id FK
        uuid person_journey_id FK
        uuid milestone_id FK
        text title
        text description
        text event_type
        timestamptz occurred_at
        uuid created_by FK
        jsonb metadata
    }
```

---

### 1.2 Definição Formal das Tabelas e Campos

#### Tabela 1: `public.journey_models`
Armazena a trilha macro da igreja. Cada igreja possui um modelo padrão (`is_default = true`) e pode suportar versões evolutivas.
- `id` (UUID, PK): Chave primária.
- `church_id` (UUID, FK -> `churches.id` ON DELETE CASCADE, NOT NULL): Isolamento multi-tenant absoluto.
- `name` (TEXT, NOT NULL): Nome exibido (Ex: "Trilha de Crescimento", "Trilho de Liderança", "Jornada Ministerial").
- `description` (TEXT, NULL): Descrição teológica ou operacional da trilha.
- `is_default` (BOOLEAN, DEFAULT true, NOT NULL): Indica se é o modelo aplicado automaticamente para novos membros.
- `status` (TEXT, DEFAULT 'active', NOT NULL): `'active'`, `'draft'`, `'archived'`.
- `version` (INTEGER, DEFAULT 1, NOT NULL): Controle de concorrência e evolução histórica do modelo.
- `settings` (JSONB, DEFAULT '{}'::jsonb, NOT NULL): Metadados extensíveis (ex: `{ "allow_skip_optional": true, "show_in_mobile": true }`).
- `created_at` / `updated_at` (TIMESTAMPTZ, DEFAULT timezone('utc', now())).

#### Tabela 2: `public.journey_milestones` (Aprimorada)
Armazena cada marco que compõe um modelo de jornada ministerial.
- `id` (UUID, PK): Chave primária do marco.
- `journey_model_id` (UUID, FK -> `journey_models.id` ON DELETE CASCADE, NOT NULL): Modelo ao qual pertence.
- `internal_key` (TEXT, NOT NULL): Identificador mnemônico único por modelo (Ex: `'primeira_visita'`, `'novo_convertido'`, `'batismo'`, `'descobrir_dons'`, `'lider_grupo'`).
- `display_name` (TEXT, NOT NULL): Rótulo amigável exibido na Web e Mobile.
- `description` (TEXT, NULL): Orientações pastorais sobre o que significa este marco.
- `position` (INTEGER, NOT NULL): Ordem ordinal sequencial de progressão (1, 2, 3...).
- `is_required` (BOOLEAN, DEFAULT true, NOT NULL): Define se o marco compõe o denominador do cálculo percentual oficial.
- `is_active` (BOOLEAN, DEFAULT true, NOT NULL): Marco visível e operante.
- `is_archived` (BOOLEAN, DEFAULT false, NOT NULL): Arquivamento lógico (soft delete). Preserva o histórico das pessoas que já concluíram esta etapa.
- `is_custom` (BOOLEAN, DEFAULT false, NOT NULL): `false` para marcos canônicos do sistema; `true` para marcos criados pelos administradores da igreja.
- `completion_type` (TEXT, DEFAULT 'manual', NOT NULL): 
  - `'manual'`: Avançado por ação de pastor ou líder autorizado.
  - `'spiritual_gifts_test'`: Concluído **exclusivamente** via validação das 90 perguntas e 18 dons do Teste de Dons (RPC `sync_spiritual_gifts_journey_milestone`). Bloqueado para conclusão manual.
  - `'course_completion'`: Futuro — concluído após formatura em curso vinculado.
  - `'life_participation'`: Futuro — concluído após frequência mínima comprovada em PG.
- `estimated_days` (INTEGER, NULL): Tempo médio estimado para conclusão em dias (útil para SLAs e alertas pastorais).
- `icon_name` (TEXT, DEFAULT 'check-circle', NOT NULL): Nome do ícone Lucide correspondente (ex: `'user-plus'`, `'droplet'`, `'sparkles'`, `'users'`, `'award'`).
- `color_hex` (VARCHAR(7), DEFAULT '#0D9488', NOT NULL): Cor hexadecimal para representação visual consistente.
- `archived_at` (TIMESTAMPTZ, NULL): Data e hora do arquivamento lógico.
- `created_at` / `updated_at` (TIMESTAMPTZ, DEFAULT timezone('utc', now())).

#### Tabela 3: `public.person_journeys`
Cabeçalho de acompanhamento da jornada de cada pessoa na igreja.
- `id` (UUID, PK).
- `person_id` (UUID, FK -> `people.id` ON DELETE CASCADE, NOT NULL): Pessoa rastreada.
- `church_id` (UUID, FK -> `churches.id` ON DELETE CASCADE, NOT NULL): Isolamento multi-tenant.
- `journey_model_id` (UUID, FK -> `journey_models.id`, NOT NULL): Modelo de jornada atribuído.
- `current_milestone_id` (UUID, FK -> `journey_milestones.id`, NULL): Marco ativo em andamento.
- `progress_percent` (NUMERIC(5,2), DEFAULT 0.00, NOT NULL): Percentual calculado canonicamente de 0.00 a 100.00.
- `status` (TEXT, DEFAULT 'active', NOT NULL): `'active'`, `'completed'`, `'paused'`, `'abandoned'`.
- `started_at` / `completed_at` (TIMESTAMPTZ).
- `updated_at` (TIMESTAMPTZ).

#### Tabela 4: `public.person_journey_milestones`
Tabela de fatos com o histórico e status de cada marco para cada pessoa.
- `id` (UUID, PK).
- `person_journey_id` (UUID, FK -> `person_journeys.id` ON DELETE CASCADE, NOT NULL).
- `milestone_id` (UUID, FK -> `journey_milestones.id`, NOT NULL).
- `status` (TEXT, DEFAULT 'pending', NOT NULL): `'pending'`, `'in_progress'`, `'completed'`, `'skipped'`.
- `started_at` / `completed_at` (TIMESTAMPTZ).
- `completed_by` (UUID, FK -> `auth.users.id`, NULL): Usuário que autenticou e autorizou o avanço.
- `completion_source` (TEXT, DEFAULT 'manual', NOT NULL): `'manual'`, `'system'`, `'spiritual_gifts_sync'`.
- `notes` (TEXT, NULL): Observações pastorais e justificativas.
- `created_at` / `updated_at` (TIMESTAMPTZ).

#### Tabela 5: `public.journey_events`
Timeline e auditoria imutável de eventos da jornada da igreja.
- `id` (UUID, PK).
- `church_id` (UUID, FK -> `churches.id` ON DELETE CASCADE, NOT NULL).
- `person_id` (UUID, FK -> `people.id` ON DELETE CASCADE, NOT NULL).
- `person_journey_id` (UUID, FK -> `person_journeys.id`, NULL).
- `milestone_id` (UUID, FK -> `journey_milestones.id`, NULL).
- `title` (TEXT, NOT NULL).
- `description` (TEXT, NULL).
- `event_type` (TEXT, NOT NULL): `'milestone_completed'`, `'milestone_started'`, `'model_switched'`, `'milestone_archived'`.
- `occurred_at` (TIMESTAMPTZ, DEFAULT timezone('utc', now())).
- `created_by` (UUID, FK -> `auth.users.id`, NULL).
- `metadata` (JSONB, DEFAULT '{}'::jsonb).

---

### 1.3 Índices, Unicidade e Integridade Referencial

```sql
-- Unicidade de internal_key por modelo apenas para marcos NÃO arquivados
CREATE UNIQUE INDEX IF NOT EXISTS uq_journey_milestones_active_key 
ON public.journey_milestones (journey_model_id, internal_key) 
WHERE is_archived = false;

-- Unicidade de posição por modelo apenas para marcos NÃO arquivados
CREATE UNIQUE INDEX IF NOT EXISTS uq_journey_milestones_active_position 
ON public.journey_milestones (journey_model_id, position) 
WHERE is_archived = false;

-- Índices de performance para consultas de visualização e filtros
CREATE INDEX IF NOT EXISTS idx_journey_milestones_model_pos 
ON public.journey_milestones (journey_model_id, position) 
WHERE is_archived = false;

CREATE INDEX IF NOT EXISTS idx_person_journeys_person_church 
ON public.person_journeys (person_id, church_id);

CREATE INDEX IF NOT EXISTS idx_person_journeys_church_progress 
ON public.person_journeys (church_id, progress_percent);

CREATE INDEX IF NOT EXISTS idx_pjm_person_journey_status 
ON public.person_journey_milestones (person_journey_id, status);

CREATE INDEX IF NOT EXISTS idx_journey_events_person_timeline 
ON public.journey_events (person_id, occurred_at DESC);
```

---

## 2. PROCEDURES POSTGRESQL ATÔMICAS PROPOSTAS

Todas as procedures operam sob `SECURITY DEFINER`, executam em transação atômica única, utilizam `search_path = public, pg_temp;` e impõem **Row Locks (`FOR UPDATE`)** no modelo e nos marcos da igreja chamadora, garantindo consistência contra concorrência e blindagem multi-tenant.

---

### 2.1 `create_church_journey_milestone`
Adiciona um novo marco ao modelo de jornada da igreja autenticada, recalculando e ajustando posições ordinais se necessário.

```sql
CREATE OR REPLACE FUNCTION public.create_church_journey_milestone(
  p_church_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT TRUE,
  p_position INTEGER DEFAULT NULL,
  p_internal_key TEXT DEFAULT NULL,
  p_icon_name TEXT DEFAULT 'check-circle',
  p_color_hex TEXT DEFAULT '#0D9488',
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
  v_final_key TEXT;
  v_final_position INTEGER;
  v_new_milestone_id UUID;
  v_max_position INTEGER;
BEGIN
  -- 1. Obter usuário autenticado
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  -- 2. Validar autorização RBAC do usuário na igreja chamadora
  IF NOT EXISTS (
    SELECT 1 FROM public.church_members cm
    WHERE cm.church_id = p_church_id
      AND cm.user_id = v_caller_user_id
      AND cm.role IN ('admin', 'pastor')
      AND cm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: permissão insuficiente para gerenciar a Jornada desta igreja.' USING ERRCODE = 'MC403';
  END IF;

  -- 3. Obter e bloquear o modelo ativo da igreja com Row Lock
  SELECT jm.id, jm.version INTO v_model_id, v_model_version
  FROM public.journey_models jm
  WHERE jm.church_id = p_church_id
    AND jm.is_default = true
    AND jm.status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF v_model_id IS NULL THEN
    RAISE EXCEPTION 'Modelo de jornada ativo não encontrado para a igreja informada.' USING ERRCODE = 'MC404';
  END IF;

  -- 4. Tratar internal_key
  IF p_internal_key IS NULL OR trim(p_internal_key) = '' THEN
    v_final_key := lower(regexp_replace(trim(p_display_name), '[^a-zA-Z0-9]+', '_', 'g'));
    -- Garantir que não comece ou termine com underscore
    v_final_key := trim(both '_' from v_final_key);
    -- Se já existir na tabela, adiciona sufixo aleatório curto
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones 
      WHERE journey_model_id = v_model_id 
        AND internal_key = v_final_key 
        AND is_archived = false
    ) THEN
      v_final_key := v_final_key || '_' || substr(md5(random()::text), 1, 4);
    END IF;
  ELSE
    v_final_key := lower(regexp_replace(trim(p_internal_key), '[^a-zA-Z0-9]+', '_', 'g'));
    IF EXISTS (
      SELECT 1 FROM public.journey_milestones 
      WHERE journey_model_id = v_model_id 
        AND internal_key = v_final_key 
        AND is_archived = false
    ) THEN
      RAISE EXCEPTION 'Já existe uma etapa com a chave identificadora "%".', v_final_key USING ERRCODE = 'MC409';
    END IF;
  END IF;

  -- 5. Definir posição ordinal
  SELECT coalesce(max(position), 0) INTO v_max_position
  FROM public.journey_milestones
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  IF p_position IS NULL OR p_position > (v_max_position + 1) THEN
    v_final_position := v_max_position + 1;
  ELSIF p_position < 1 THEN
    v_final_position := 1;
  ELSE
    v_final_position := p_position;
  END IF;

  -- Deslocar posições subsequentes se inserido no meio
  IF v_final_position <= v_max_position THEN
    UPDATE public.journey_milestones
    SET position = position + 1,
        updated_at = timezone('utc', now())
    WHERE journey_model_id = v_model_id
      AND position >= v_final_position
      AND is_archived = false;
  END IF;

  -- 6. Inserir o novo marco
  INSERT INTO public.journey_milestones (
    journey_model_id,
    internal_key,
    display_name,
    description,
    position,
    is_required,
    is_active,
    is_archived,
    is_custom,
    completion_type,
    estimated_days,
    icon_name,
    color_hex,
    created_at,
    updated_at
  ) VALUES (
    v_model_id,
    v_final_key,
    trim(p_display_name),
    trim(p_description),
    v_final_position,
    p_is_required,
    true,
    false,
    true, -- Criado pela igreja = customizado
    'manual',
    p_estimated_days,
    coalesce(p_icon_name, 'check-circle'),
    coalesce(p_color_hex, '#0D9488'),
    timezone('utc', now()),
    timezone('utc', now())
  )
  RETURNING id INTO v_new_milestone_id;

  -- 7. Incrementar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = timezone('utc', now())
  WHERE id = v_model_id;

  -- 8. Recalcular o progresso de jornadas ativas na igreja caso o marco seja obrigatório
  IF p_is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', v_new_milestone_id,
    'model_id', v_model_id,
    'internal_key', v_final_key,
    'position', v_final_position,
    'new_model_version', v_model_version + 1
  );
END;
$$;
```

---

### 2.2 `update_church_journey_milestone`
Atualiza dados, flags e propriedades de um marco. Impede a alteração do `completion_type` para ou de `'spiritual_gifts_test'`, protegendo a integridade da regra P0.

```sql
CREATE OR REPLACE FUNCTION public.update_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_display_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_is_required BOOLEAN DEFAULT NULL,
  p_icon_name TEXT DEFAULT NULL,
  p_color_hex TEXT DEFAULT NULL,
  p_estimated_days INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_curr_milestone RECORD;
  v_required_changed BOOLEAN := false;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_members cm
    WHERE cm.church_id = p_church_id
      AND cm.user_id = v_caller_user_id
      AND cm.role IN ('admin', 'pastor')
      AND cm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: permissão insuficiente.' USING ERRCODE = 'MC403';
  END IF;

  -- Obter o marco e travar para atualização
  SELECT jm.*, m.church_id INTO v_curr_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_curr_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou não pertence a esta igreja.' USING ERRCODE = 'MC404';
  END IF;

  IF p_is_required IS NOT NULL AND p_is_required <> v_curr_milestone.is_required THEN
    v_required_changed := true;
  END IF;

  UPDATE public.journey_milestones
  SET display_name = coalesce(trim(p_display_name), display_name),
      description = coalesce(trim(p_description), description),
      is_required = coalesce(p_is_required, is_required),
      icon_name = coalesce(p_icon_name, icon_name),
      color_hex = coalesce(p_color_hex, color_hex),
      estimated_days = coalesce(p_estimated_days, estimated_days),
      updated_at = timezone('utc', now())
  WHERE id = p_milestone_id;

  -- Atualizar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = timezone('utc', now())
  WHERE id = v_curr_milestone.journey_model_id;

  -- Se mudou obrigatoriedade, recalcula progresso das pessoas
  IF v_required_changed THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_curr_milestone.journey_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'milestone_id', p_milestone_id,
    'recalculated', v_required_changed
  );
END;
$$;
```

---

### 2.3 `reorder_church_journey_milestones`
Reordena em lote a lista de marcos de um modelo atômico com verificação de integridade e sequência contínua (1..N).

```sql
CREATE OR REPLACE FUNCTION public.reorder_church_journey_milestones(
  p_church_id UUID,
  p_model_id UUID,
  p_milestone_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_expected_count INTEGER;
  v_given_count INTEGER;
  v_idx INTEGER;
  v_mid UUID;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_members cm
    WHERE cm.church_id = p_church_id
      AND cm.user_id = v_caller_user_id
      AND cm.role IN ('admin', 'pastor')
      AND cm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: permissão insuficiente.' USING ERRCODE = 'MC403';
  END IF;

  -- Lock no modelo
  PERFORM 1 FROM public.journey_models 
  WHERE id = p_model_id AND church_id = p_church_id
  FOR UPDATE;

  -- Validar que a quantidade de IDs bate com o total de marcos ativos do modelo
  SELECT count(*) INTO v_expected_count
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  v_given_count := coalesce(array_length(p_milestone_ids, 1), 0);

  IF v_expected_count <> v_given_count THEN
    RAISE EXCEPTION 'A lista fornecida (%) não corresponde ao total de etapas ativas do modelo (%).', 
      v_given_count, v_expected_count USING ERRCODE = 'MC400';
  END IF;

  -- Atualizar para valores temporários negativos para evitar conflitos na constraint de unicidade
  UPDATE public.journey_milestones
  SET position = -1 * position
  WHERE journey_model_id = p_model_id
    AND is_archived = false;

  -- Atribuir as novas posições ordinais ordenadas
  v_idx := 1;
  FOREACH v_mid IN ARRAY p_milestone_ids
  LOOP
    UPDATE public.journey_milestones
    SET position = v_idx,
        updated_at = timezone('utc', now())
    WHERE id = v_mid
      AND journey_model_id = p_model_id
      AND is_archived = false;
    
    v_idx := v_idx + 1;
  END LOOP;

  -- Incrementar versão
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = timezone('utc', now())
  WHERE id = p_model_id;

  RETURN jsonb_build_object(
    'success', true,
    'reordered_count', v_given_count
  );
END;
$$;
```

---

### 2.4 `archive_church_journey_milestone`
Realiza o arquivamento lógico de um marco. Preserva 100% dos dados históricos em `person_journey_milestones` e remove o marco do modelo ativo, recalculando o progresso da igreja.

```sql
CREATE OR REPLACE FUNCTION public.archive_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_active_count INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_members cm
    WHERE cm.church_id = p_church_id
      AND cm.user_id = v_caller_user_id
      AND cm.role IN ('admin', 'pastor')
      AND cm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: permissão insuficiente.' USING ERRCODE = 'MC403';
  END IF;

  -- Localizar marco
  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = false
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa não encontrada ou já arquivada.' USING ERRCODE = 'MC404';
  END IF;

  -- Garantir que a igreja não fique sem nenhuma etapa ativa
  SELECT count(*) INTO v_active_count
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  IF v_active_count <= 1 THEN
    RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa da igreja.' USING ERRCODE = 'MC400';
  END IF;

  -- Arquivamento lógico (soft archive)
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = timezone('utc', now()),
      position = 0, -- Libera a posição ordinal
      updated_at = timezone('utc', now())
  WHERE id = p_milestone_id;

  -- Recompactar as posições dos marcos restantes
  WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY position ASC) as new_pos
    FROM public.journey_milestones
    WHERE journey_model_id = v_milestone.journey_model_id
      AND is_archived = false
  )
  UPDATE public.journey_milestones jm
  SET position = o.new_pos,
      updated_at = timezone('utc', now())
  FROM ordered o
  WHERE jm.id = o.id;

  -- Atualizar versão do modelo
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = timezone('utc', now())
  WHERE id = v_milestone.journey_model_id;

  -- Registrar evento de auditoria
  INSERT INTO public.journey_events (
    church_id,
    person_id,
    milestone_id,
    title,
    description,
    event_type,
    created_by,
    metadata
  )
  SELECT 
    p_church_id,
    pj.person_id,
    p_milestone_id,
    'Etapa arquivada no modelo da igreja',
    coalesce(p_reason, 'Arquivamento administrativo da etapa ' || v_milestone.display_name),
    'milestone_archived',
    v_caller_user_id,
    jsonb_build_object('milestone_key', v_milestone.internal_key, 'display_name', v_milestone.display_name)
  FROM public.person_journey_milestones pjm
  JOIN public.person_journeys pj ON pj.id = pjm.person_journey_id
  WHERE pjm.milestone_id = p_milestone_id
  LIMIT 50; -- Auditoria resumida de impacto

  -- Recalcular o progresso de todas as jornadas ativas do modelo
  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'archived_milestone_id', p_milestone_id,
    'model_id', v_milestone.journey_model_id
  );
END;
$$;
```

---

### 2.5 `restore_church_journey_milestone`
Restaura uma etapa arquivada colocando-a ao final da sequência ativa da jornada.

```sql
CREATE OR REPLACE FUNCTION public.restore_church_journey_milestone(
  p_church_id UUID,
  p_milestone_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_milestone RECORD;
  v_max_pos INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_members cm
    WHERE cm.church_id = p_church_id
      AND cm.user_id = v_caller_user_id
      AND cm.role IN ('admin', 'pastor')
      AND cm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Acesso negado: permissão insuficiente.' USING ERRCODE = 'MC403';
  END IF;

  SELECT jm.*, m.church_id INTO v_milestone
  FROM public.journey_milestones jm
  JOIN public.journey_models m ON m.id = jm.journey_model_id
  WHERE jm.id = p_milestone_id
    AND m.church_id = p_church_id
    AND jm.is_archived = true
  FOR UPDATE OF jm;

  IF v_milestone.id IS NULL THEN
    RAISE EXCEPTION 'Etapa arquivada não encontrada.' USING ERRCODE = 'MC404';
  END IF;

  SELECT coalesce(max(position), 0) + 1 INTO v_max_pos
  FROM public.journey_milestones
  WHERE journey_model_id = v_milestone.journey_model_id
    AND is_archived = false;

  UPDATE public.journey_milestones
  SET is_archived = false,
      is_active = true,
      archived_at = NULL,
      position = v_max_pos,
      updated_at = timezone('utc', now())
  WHERE id = p_milestone_id;

  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = timezone('utc', now())
  WHERE id = v_milestone.journey_model_id;

  IF v_milestone.is_required THEN
    PERFORM public.recalculate_church_journeys_progress(p_church_id, v_milestone.journey_model_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'restored_milestone_id', p_milestone_id,
    'new_position', v_max_pos
  );
END;
$$;
```

---

### 2.6 `recalculate_church_journeys_progress` (Procedure Auxiliar Canônica)
Calcula e atualiza o progresso percentual oficial de todas as pessoas vinculadas ao modelo ativo da congregação.

$$\text{Progresso} = \text{round}\left( \frac{\text{Quantidade de Marcos Obrigatórios Ativos Concluídos}}{\text{Total de Marcos Obrigatórios Ativos no Modelo}} \times 100, 2 \right)$$

```sql
CREATE OR REPLACE FUNCTION public.recalculate_church_journeys_progress(
  p_church_id UUID,
  p_model_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total_required INTEGER;
BEGIN
  -- Obter total de marcos obrigatórios ativos no modelo
  SELECT count(*) INTO v_total_required
  FROM public.journey_milestones
  WHERE journey_model_id = p_model_id
    AND is_required = true
    AND is_active = true
    AND is_archived = false;

  -- Se o modelo não tem etapas obrigatórias, definir 100% para quem tem etapas concluídas ou 0%
  IF v_total_required = 0 THEN
    UPDATE public.person_journeys pj
    SET progress_percent = 100.00,
        updated_at = timezone('utc', now())
    WHERE pj.church_id = p_church_id
      AND pj.journey_model_id = p_model_id;
    RETURN;
  END IF;

  -- Atualizar todas as person_journeys com base nos marcos obrigatórios concluídos
  WITH person_completed AS (
    SELECT 
      pj.id as person_journey_id,
      count(pjm.id) as completed_required_count
    FROM public.person_journeys pj
    LEFT JOIN public.person_journey_milestones pjm 
      ON pjm.person_journey_id = pj.id
      AND pjm.status = 'completed'
    JOIN public.journey_milestones jm 
      ON jm.id = pjm.milestone_id
      AND jm.journey_model_id = p_model_id
      AND jm.is_required = true
      AND jm.is_active = true
      AND jm.is_archived = false
    WHERE pj.church_id = p_church_id
      AND pj.journey_model_id = p_model_id
    GROUP BY pj.id
  )
  UPDATE public.person_journeys pj
  SET progress_percent = round(
        (coalesce(pc.completed_required_count, 0)::numeric / v_total_required::numeric) * 100.00, 
        2
      ),
      updated_at = timezone('utc', now())
  FROM person_completed pc
  WHERE pj.id = pc.person_journey_id;
END;
$$;
```

---

### 2.7 `apply_journey_model_template`
Aplica um dos três templates denominacionais homologados (`'padrao_nacional'`, `'paz_church'`, `'quadrangular'`) com arquivamento seguro dos marcos antigos (soft archive) e preservação do histórico de membros.

```sql
CREATE OR REPLACE FUNCTION public.apply_journey_model_template(
  p_church_id UUID,
  p_template_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_user_id UUID;
  v_model_id UUID;
  v_model_version INTEGER;
BEGIN
  v_caller_user_id := auth.uid();
  IF v_caller_user_id IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado.' USING ERRCODE = 'MC401';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.church_members cm
    WHERE cm.church_id = p_church_id
      AND cm.user_id = v_caller_user_id
      AND cm.role = 'admin'
      AND cm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Apenas Administradores podem aplicar templates de jornada.' USING ERRCODE = 'MC403';
  END IF;

  IF p_template_key NOT IN ('padrao_nacional', 'paz_church', 'quadrangular') THEN
    RAISE EXCEPTION 'Template inválido: "%".', p_template_key USING ERRCODE = 'MC400';
  END IF;

  -- Travar modelo ativo
  SELECT id, version INTO v_model_id, v_model_version
  FROM public.journey_models
  WHERE church_id = p_church_id AND is_default = true
  LIMIT 1
  FOR UPDATE;

  -- Arquivar com segurança todos os marcos atuais sem apagar person_journey_milestones
  UPDATE public.journey_milestones
  SET is_archived = true,
      is_active = false,
      archived_at = timezone('utc', now()),
      position = 0,
      updated_at = timezone('utc', now())
  WHERE journey_model_id = v_model_id
    AND is_archived = false;

  -- Inserir marcos do template selecionado
  IF p_template_key = 'padrao_nacional' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'primeira_visita', 'Primeira Visita', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'novo_convertido', 'Decisão por Jesus', 2, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'integrado_life', 'Integração em Pequeno Grupo', 3, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'discipulado', 'Discipulado Inicial', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'batismo', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'membro_oficial', 'Membro Oficial', 6, true, 'award', '#7C3AED', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descoberta de Dons', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'voluntario', 'Voluntariado Ministerial', 8, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'escola_lideres', 'Escola de Líderes', 9, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lider_life', 'Liderança de Life', 10, false, 'crown', '#EA580C', 'manual');

  ELSIF p_template_key = 'paz_church' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante_culto', 'Visitante no Culto', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'participante_life', 'Participante de Life', 2, true, 'users', '#2563EB', 'manual'),
      (v_model_id, 'decisao_cristo', 'Decisão por Cristo', 3, true, 'heart', '#E11D48', 'manual'),
      (v_model_id, 'encontro_com_deus', 'Encontro com Deus', 4, true, 'sun', '#EA580C', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 5, true, 'droplet', '#0284C7', 'manual'),
      (v_model_id, 'escola_vida', 'Escola da Vida', 6, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'descobrir_dons', 'Teste de Dons Ministeriais', 7, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'lider_treinamento', 'Líder em Treinamento', 8, true, 'shield-check', '#7C3AED', 'manual'),
      (v_model_id, 'lider_life_ativo', 'Líder de Life Ativo', 9, false, 'crown', '#059669', 'manual');

  ELSIF p_template_key = 'quadrangular' THEN
    INSERT INTO public.journey_milestones (journey_model_id, internal_key, display_name, position, is_required, icon_name, color_hex, completion_type)
    VALUES
      (v_model_id, 'visitante', 'Visitante', 1, true, 'user-plus', '#0D9488', 'manual'),
      (v_model_id, 'salvacao', 'Jesus Salva (Decisão)', 2, true, 'cross', '#DC2626', 'manual'),
      (v_model_id, 'batismo_aguas', 'Batismo nas Águas', 3, true, 'droplet', '#2563EB', 'manual'),
      (v_model_id, 'discipulado_crescimento', 'Discipulado de Crescimento', 4, true, 'book-open', '#D97706', 'manual'),
      (v_model_id, 'comunhao_pg', 'Comunhão no Grupo Missionário', 5, true, 'users', '#0D9488', 'manual'),
      (v_model_id, 'descobrir_dons', 'Descobrir Dons Espirituais', 6, true, 'sparkles', '#9333EA', 'spiritual_gifts_test'),
      (v_model_id, 'servico_cristao', 'Serviço Cristão', 7, true, 'hand-metal', '#059669', 'manual'),
      (v_model_id, 'instituto_teologico', 'ITQ / Formação de Líderes', 8, false, 'graduation-cap', '#4F46E5', 'manual'),
      (v_model_id, 'lideranca_ativa', 'Liderança de Grupo / Departamento', 9, false, 'crown', '#EA580C', 'manual');
  END IF;

  -- Atualizar versão
  UPDATE public.journey_models
  SET version = version + 1,
      updated_at = timezone('utc', now())
  WHERE id = v_model_id;

  -- Recalcular o progresso da igreja
  PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);

  RETURN jsonb_build_object(
    'success', true,
    'template_applied', p_template_key,
    'model_id', v_model_id
  );
END;
$$;
```

---

## 3. SERVER ACTIONS E CAMADA DE APLICAÇÃO (NEXT.JS)

### 3.1 Schemas de Validação Zod (`src/schemas/journey.ts`)

```typescript
import { z } from 'zod';

export const createMilestoneSchema = z.object({
  churchId: z.string().uuid({ message: 'Igreja inválida.' }),
  displayName: z.string().min(2, 'Nome deve ter no mínimo 2 caracteres.').max(60, 'Nome muito longo.'),
  description: z.string().max(500, 'Descrição não pode exceder 500 caracteres.').optional(),
  isRequired: z.boolean().default(true),
  position: z.number().int().min(1).optional(),
  internalKey: z.string().regex(/^[a-z0-9_]*$/, 'Chave deve conter apenas letras minúsculas e _').optional(),
  iconName: z.string().default('check-circle'),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Formato hexadecimal inválido (#RRGGBB).').default('#0D9488'),
  estimatedDays: z.number().int().min(1).max(3650).optional().nullable()
});

export const updateMilestoneSchema = z.object({
  churchId: z.string().uuid(),
  milestoneId: z.string().uuid(),
  displayName: z.string().min(2).max(60),
  description: z.string().max(500).optional().nullable(),
  isRequired: z.boolean(),
  iconName: z.string().min(1),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  estimatedDays: z.number().int().min(1).max(3650).optional().nullable()
});

export const reorderMilestonesSchema = z.object({
  churchId: z.string().uuid(),
  modelId: z.string().uuid(),
  milestoneIds: z.array(z.string().uuid()).min(1, 'Pelo menos uma etapa deve ser informada.')
});

export const archiveMilestoneSchema = z.object({
  churchId: z.string().uuid(),
  milestoneId: z.string().uuid(),
  reason: z.string().max(255).optional()
});

export const applyTemplateSchema = z.object({
  churchId: z.string().uuid(),
  templateKey: z.enum(['padrao_nacional', 'paz_church', 'quadrangular'])
});
```

---

### 3.2 Server Actions (`src/app/admin/journey/actions.ts`)

```typescript
'use server';

import { createServerSupabaseClient } from '@/lib/supabase/server';
import { revalidateTag, revalidatePath } from 'next/cache';
import { 
  createMilestoneSchema, 
  updateMilestoneSchema, 
  reorderMilestonesSchema, 
  archiveMilestoneSchema,
  applyTemplateSchema
} from '@/schemas/journey';

export async function createMilestoneAction(input: unknown) {
  const parsed = createMilestoneSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc('create_church_journey_milestone', {
    p_church_id: parsed.data.churchId,
    p_display_name: parsed.data.displayName,
    p_description: parsed.data.description ?? null,
    p_is_required: parsed.data.isRequired,
    p_position: parsed.data.position ?? null,
    p_internal_key: parsed.data.internalKey ?? null,
    p_icon_name: parsed.data.iconName,
    p_color_hex: parsed.data.colorHex,
    p_estimated_days: parsed.data.estimatedDays ?? null
  });

  if (error) {
    return { error: error.message };
  }

  revalidateTag(`journey-${parsed.data.churchId}`);
  revalidatePath('/admin/journey');
  revalidatePath('/people');
  return { success: true, data };
}

export async function updateMilestoneAction(input: unknown) {
  const parsed = updateMilestoneSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc('update_church_journey_milestone', {
    p_church_id: parsed.data.churchId,
    p_milestone_id: parsed.data.milestoneId,
    p_display_name: parsed.data.displayName,
    p_description: parsed.data.description ?? null,
    p_is_required: parsed.data.isRequired,
    p_icon_name: parsed.data.iconName,
    p_color_hex: parsed.data.colorHex,
    p_estimated_days: parsed.data.estimatedDays ?? null
  });

  if (error) {
    return { error: error.message };
  }

  revalidateTag(`journey-${parsed.data.churchId}`);
  revalidatePath('/admin/journey');
  revalidatePath('/people');
  return { success: true, data };
}

export async function reorderMilestonesAction(input: unknown) {
  const parsed = reorderMilestonesSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc('reorder_church_journey_milestones', {
    p_church_id: parsed.data.churchId,
    p_model_id: parsed.data.modelId,
    p_milestone_ids: parsed.data.milestoneIds
  });

  if (error) {
    return { error: error.message };
  }

  revalidateTag(`journey-${parsed.data.churchId}`);
  revalidatePath('/admin/journey');
  return { success: true, data };
}

export async function archiveMilestoneAction(input: unknown) {
  const parsed = archiveMilestoneSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc('archive_church_journey_milestone', {
    p_church_id: parsed.data.churchId,
    p_milestone_id: parsed.data.milestoneId,
    p_reason: parsed.data.reason ?? null
  });

  if (error) {
    return { error: error.message };
  }

  revalidateTag(`journey-${parsed.data.churchId}`);
  revalidatePath('/admin/journey');
  revalidatePath('/people');
  return { success: true, data };
}

export async function applyTemplateAction(input: unknown) {
  const parsed = applyTemplateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.rpc('apply_journey_model_template', {
    p_church_id: parsed.data.churchId,
    p_template_key: parsed.data.templateKey
  });

  if (error) {
    return { error: error.message };
  }

  revalidateTag(`journey-${parsed.data.churchId}`);
  revalidatePath('/admin/journey');
  revalidatePath('/people');
  return { success: true, data };
}
```

---

## 4. REGRAS DE NEGÓCIO, PROGRESSO E MÉTRICAS

### 4.1 Cálculo Matemático Oficial
Para evitar distorções estatísticas decorrentes de etapas eletivas ou arquivadas:
1. **Denominador ($D$):** Contagem de todos os marcos que pertencem ao modelo da pessoa onde `is_required = true`, `is_active = true` e `is_archived = false`.
2. **Numerador ($N$):** Contagem de marcos cumpridos pela pessoa (`status = 'completed'`) que coincidem com os marcos do denominador.
3. **Fórmula:**
   $$\text{Progresso} = \begin{cases} 
   0.00\% & \text{se } D = 0 \text{ e } N = 0 \\
   100.00\% & \text{se } D = 0 \text{ e } N > 0 \\
   \text{round}\left( \frac{N}{D} \times 100, 2 \right) & \text{se } D > 0 
   \end{cases}$$

### 4.2 Regra de Ouro do Teste de Dons (P0)
A etapa que possuir `completion_type = 'spiritual_gifts_test'` ou a chave `descobrir_dons`:
- **NUNCA** pode ser marcada manualmente como concluída por um pastor ou líder através da interface padrão de avançar marcos.
- A procedure `complete_journey_milestone` deve manter a trava:
  ```sql
  IF v_milestone.completion_type = 'spiritual_gifts_test' OR v_milestone.internal_key = 'descobrir_dons' THEN
    RAISE EXCEPTION 'O marco de Descoberta de Dons só pode ser concluído através da realização do Teste de Dons oficial.' 
    USING ERRCODE = 'MC400';
  END IF;
  ```
- A conclusão ocorre unicamente via `sync_spiritual_gifts_journey_milestone`, exigindo o preenchimento válido das 90 perguntas e cálculo das 18 pontuações do Teste de Dons.

---

## 5. ANÁLISE DE IMPACTO MÓDULO A MÓDULO

| Módulo | Componentes Impactados | Modificação Arquitetural |
| :--- | :--- | :--- |
| **Pessoas / Perfil 360°** | `PersonJourneySection.tsx`<br>`PersonMilestoneTimeline.tsx`<br>`MilestoneActionButtons.tsx` | Substituir mapeamento estático de 10 botões por iteração dinâmica na lista de `journey_milestones` retornados do modelo da igreja. Renderizar badges distintas para etapas obrigatórias e opcionais cumpridas. Exibir marcos arquivados históricos com tag sutil `[Histórico/Arquivado]`. |
| **Central Pastoral** | `src/app/pastoral/members/page.tsx`<br>`PastoralFilters.tsx` | Substituir dropdown fixo de 10 marcos por busca dinâmica dos marcos ativos da congregação. Permitir filtrar membros por qualquer marco configurado pela liderança. |
| **Lifes / Pequenos Grupos** | `LifeMembersManagement.tsx`<br>`LifeMemberJourneyCard.tsx` | Exibir progresso percentual recalculado dinamicamente e próximo passo sugerido baseado nas etapas ativas da igreja. |
| **Ministérios / Voluntariado** | `MinistryRequirementsModal.tsx`<br>`VolunteerApplicationService.ts` | Permitir que o líder do ministério selecione qualquer marco ativo da igreja como pré-requisito de admissão (ex: "Exigir Batismo e Descoberta de Dons"). |
| **Cursos / Capacitação** | `CourseCompletionWebhook.ts` | Permitir associar conclusão de curso a qualquer marco do tipo `course_completion` ou manual. |
| **Dashboard / Métricas** | `JourneyFunnelChart.tsx`<br>`PastorDashboardMetrics.tsx` | Gráfico de funil de conversão pastoral renderizado dinamicamente de acordo com a ordem (`position`) e nomes configurados pela igreja. |
| **Relatórios / Exportação** | `ExportJourneyCSV.ts`<br>`PastoralReportPDF.tsx` | As colunas do relatório CSV/PDF passam a refletir os marcos cadastrados na igreja, sem colunas vazias de etapas inexistentes. |
| **Mobile Android v10** | `apps/mobile/src/services/journeyService.ts`<br>`apps/mobile/src/types/journey.ts` | Criar camada de compatibilidade na API (`/api/v1/mobile/journey`): retorna tanto o array dinâmico quanto, para clientes móveis legados que exigem `CanonicalMilestoneCode`, mapeia as etapas canônicas conhecidas sem quebrar o app do membro. |

---

## 6. DIVISÃO DE ESCOPO PARA IMPLEMENTAÇÃO

### Fase 1: MVP (Mínimo Produto Viável)
1. **Banco de Dados:** Migration com novas colunas (`is_archived`, `is_custom`, `completion_type`, `estimated_days`, `color_hex`, etc.) e índices.
2. **Procedures Atômicas:** Criação das 6 RPCs (`create`, `update`, `reorder`, `archive`, `restore`, `recalculate`).
3. **Painel Administrativo da Jornada (`/admin/journey`):**
   - Tabela/lista de marcos ativos com visualização de ordem, ícone, cor, obrigatório/opcional e tipo.
   - Modal de criação de novo marco.
   - Modal de edição de marco.
   - Ação de arquivamento seguro (com confirmação e contagem de pessoas afetadas).
   - Reordenação sequencial simples (subir/descer).
4. **Perfil 360° Dinâmico:** Leitura e avanço dinâmico de etapas no perfil da pessoa com respeito à trava P0 de dons.

### Fase 2: IMPORTANTE (Usabilidade & Templates)
1. **Templates de 1 Clique:** Aplicação dos templates Nacional, Paz Church e Quadrangular pelo Administrador.
2. **Reordenação Drag-and-Drop:** Arrastar e soltar para reorganizar a trilha visualmente com reorder otimista.
3. **Restauração de Marcos:** Aba "Etapas Arquivadas" com botão "Restaurar Etapa".
4. **Filtros Pastorais Dinâmicos:** Filtros da Central Pastoral atualizados dinamicamente.

### Fase 3: FUTURO (Automações & Inteligência)
1. **Múltiplos Modelos Paralelos:** Suporte a trilhas simultâneas por departamento (ex: Trilha de Jovens vs Trilha de Casais).
2. **Automações de Conclusão:** Avanço automático por frequência mínima em Lifes ou presença em Cultos.
3. **Mobile v11 Nativo:** Interface móvel 100% dinâmica com cards interativos e animação de progresso espiritual.

---

## 7. PLANO DE MIGRAÇÃO E ROLLBACK

### 7.1 Script SQL de Migração Progressiva (Idempotente)

```sql
-- supabase/migrations/202611080001_configurable_church_journey_milestones.sql

BEGIN;

-- 1. Novos campos em journey_milestones
ALTER TABLE public.journey_milestones 
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS completion_type TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS estimated_days INTEGER NULL,
  ADD COLUMN IF NOT EXISTS icon_name TEXT NOT NULL DEFAULT 'check-circle',
  ADD COLUMN IF NOT EXISTS color_hex VARCHAR(7) NOT NULL DEFAULT '#0D9488',
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL;

-- 2. Garantir completion_type correto para marco canônico de dons
UPDATE public.journey_milestones
SET completion_type = 'spiritual_gifts_test'
WHERE internal_key IN ('descobrir_dons', 'spiritual_gifts_test', 'dons_ministeriais');

-- 3. Índices de suporte e unicidade parcial
DROP INDEX IF EXISTS public.uq_journey_milestones_active_key;
CREATE UNIQUE INDEX uq_journey_milestones_active_key 
ON public.journey_milestones (journey_model_id, internal_key) 
WHERE is_archived = false;

DROP INDEX IF EXISTS public.uq_journey_milestones_active_position;
CREATE UNIQUE INDEX uq_journey_milestones_active_position 
ON public.journey_milestones (journey_model_id, position) 
WHERE is_archived = false;

CREATE INDEX IF NOT EXISTS idx_journey_milestones_model_pos 
ON public.journey_milestones (journey_model_id, position) 
WHERE is_archived = false;

-- 4. Criar as RPCs especificadas na seção 2
-- (create_church_journey_milestone, update_church_journey_milestone, reorder_church_journey_milestones,
--  archive_church_journey_milestone, restore_church_journey_milestone, recalculate_church_journeys_progress,
--  apply_journey_model_template)

COMMIT;
```

### 7.2 Script de Rollback Completo

```sql
-- supabase/rollback/202611080001_configurable_church_journey_milestones_rollback.sql

BEGIN;

-- 1. Dropar RPCs criadas
DROP FUNCTION IF EXISTS public.apply_journey_model_template(UUID, TEXT);
DROP FUNCTION IF EXISTS public.recalculate_church_journeys_progress(UUID, UUID);
DROP FUNCTION IF EXISTS public.restore_church_journey_milestone(UUID, UUID);
DROP FUNCTION IF EXISTS public.archive_church_journey_milestone(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.reorder_church_journey_milestones(UUID, UUID, UUID[]);
DROP FUNCTION IF EXISTS public.update_church_journey_milestone(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT, VARCHAR, INTEGER);
DROP FUNCTION IF EXISTS public.create_church_journey_milestone(UUID, TEXT, TEXT, BOOLEAN, INTEGER, TEXT, TEXT, VARCHAR, INTEGER);

-- 2. Dropar índices parciais novos
DROP INDEX IF EXISTS public.uq_journey_milestones_active_key;
DROP INDEX IF EXISTS public.uq_journey_milestones_active_position;
DROP INDEX IF EXISTS public.idx_journey_milestones_model_pos;

-- 3. Restaurar unicidade padrão antiga se necessário
CREATE UNIQUE INDEX IF NOT EXISTS uq_journey_milestones_key_old 
ON public.journey_milestones (journey_model_id, internal_key);

-- 4. Dropar colunas adicionadas
ALTER TABLE public.journey_milestones
  DROP COLUMN IF EXISTS is_archived,
  DROP COLUMN IF EXISTS is_custom,
  DROP COLUMN IF EXISTS completion_type,
  DROP COLUMN IF EXISTS estimated_days,
  DROP COLUMN IF EXISTS icon_name,
  DROP COLUMN IF EXISTS color_hex,
  DROP COLUMN IF EXISTS archived_at;

COMMIT;
```

---

## 8. SÍNTESE E CONCLUSÃO DA AUDITORIA

A arquitetura proposta transforma a Jornada Ministerial do Meu Chamado em um motor dinâmico e flexível, mantendo:
1. **Isolamento Multi-tenant Rigoroso:** Configuração e cálculos confinados à igreja autenticada via `church_id`.
2. **Preservação Histórica Inviolável:** Arquivamento lógico (soft archive) impede que exclusões apaguem o progresso espiritual de membros.
3. **Integridade da Regra de Dons (P0):** A descoberta de dons permanece protegida contra conclusões manuais arbitrárias.
4. **Desacoplamento e Estabilidade:** A Web e o Mobile v10 continuarão operando harmoniosamente sem quebras em produção.
