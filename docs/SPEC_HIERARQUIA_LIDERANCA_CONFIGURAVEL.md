# Especificação — Hierarquia de Liderança Configurável
## Pacote 75.24 — Fase 4 (ESPECIFICAÇÃO, NÃO IMPLEMENTADA)

> [!IMPORTANT]
> Esta especificação é um documento de planejamento. **Nenhuma migração foi aplicada remotamente.**
> A implementação completa da hierarquia deverá ser aprovada como pacote separado, conforme diretriz da missão 75.24.

---

## 1. Contexto e Motivação

O Meu Chamado atende igrejas com estruturas de liderança radicalmente diferentes:

| Igreja Exemplo A | Igreja Exemplo B | Igreja Exemplo C |
|---|---|---|
| Pastor Sênior | Apóstolo | Diretor Geral |
| Pastor de Região | Pastor Regional | Pastor |
| Coordenador de PGs | Supervisor | Coordenador de Zona |
| Supervisor | Líder de Célula | Líder de Célula |
| Líder de PG | Membro | Voluntário |
| Membro | | Membro |

A plataforma não pode impor estrutura fixa. Cada igreja deve configurar seus próprios **níveis hierárquicos**, **nomes** e **relacionamentos** sem alterar o modelo de dados central.

---

## 2. Princípio Arquitetural Fundamental

> **NÃO CONFUNDIR:**
>
> **A. Papel no sistema (`church_memberships.role`)**
> Determina o que a pessoa pode fazer tecnicamente (ex: `pastor`, `leader`, `viewer`).
> Já existe — não deve ser modificado.
>
> **B. Função ministerial**
> Descreve o que a pessoa exerce na vida da igreja (ex: "Pastor Sênior", "Coordenador de Rede").
> Campo descritivo, configurável por igreja.
>
> **C. Posição hierárquica**
> Determina quem supervisiona, acompanha ou reporta a quem.
> Estrutura em grafo acíclico dirigido (DAG), configurável.
>
> **D. Escopo de atuação**
> Define quais grupos, pessoas, ministérios ou regiões a posição cobre.
> Vinculado à posição hierárquica.

Esses quatro conceitos **devem permanecer tecnicamente separados**.

---

## 3. Modelo de Dados Proposto

### 3.1 Tabela: `leadership_levels`

Define os **tipos de posição hierárquica** configuráveis por igreja.

```sql
CREATE TABLE public.leadership_levels (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id     UUID        NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name          TEXT        NOT NULL,             -- "Pastor Sênior", "Coordenador de Rede"
    description   TEXT,
    rank          INTEGER     NOT NULL,             -- Maior = mais alto na hierarquia (ex: 100=Pastor, 10=Membro)
    is_leadership BOOLEAN     NOT NULL DEFAULT false, -- true = considera-se liderança formal
    color_hex     TEXT,                             -- Para visualização em organigramas
    metadata      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_active     BOOLEAN     NOT NULL DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT leadership_levels_rank_positive CHECK (rank > 0),
    CONSTRAINT leadership_levels_name_unique_per_church UNIQUE (church_id, name)
);

-- Índice para ordenação hierárquica
CREATE INDEX idx_leadership_levels_church_rank ON public.leadership_levels(church_id, rank DESC);
```

### 3.2 Tabela: `leadership_assignments`

Atribui uma posição hierárquica a uma pessoa, com validade temporal e escopo.

```sql
CREATE TABLE public.leadership_assignments (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id       UUID        NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    person_id       UUID        NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    level_id        UUID        NOT NULL REFERENCES public.leadership_levels(id) ON DELETE RESTRICT,
    supervisor_assignment_id UUID  REFERENCES public.leadership_assignments(id) ON DELETE SET NULL,
    -- Scope (opcional — pode ser nulo para escopo global da igreja)
    scope_type      TEXT,       -- 'group', 'region', 'ministry', 'global'
    scope_id        UUID,       -- FK polimórfica ao objeto do escopo
    -- Validade temporal
    started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at        TIMESTAMPTZ,
    -- Auditoria
    assigned_by_person_id UUID REFERENCES public.people(id),
    notes           TEXT,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT la_valid_period CHECK (ended_at IS NULL OR ended_at > started_at),
    CONSTRAINT la_scope_consistency CHECK (
        (scope_type IS NULL AND scope_id IS NULL) OR
        (scope_type IS NOT NULL AND scope_id IS NOT NULL)
    )
);

-- Anti-circularidade: validada por trigger (ver seção 3.4)
-- Índices
CREATE INDEX idx_la_church_person  ON public.leadership_assignments(church_id, person_id);
CREATE INDEX idx_la_church_level   ON public.leadership_assignments(church_id, level_id);
CREATE INDEX idx_la_supervisor     ON public.leadership_assignments(supervisor_assignment_id);
CREATE INDEX idx_la_active         ON public.leadership_assignments(church_id, person_id) WHERE ended_at IS NULL;
```

### 3.3 Tabela: `leadership_movement_log`

Trilha de auditoria imutável de todas as movimentações hierárquicas.

```sql
CREATE TABLE public.leadership_movement_log (
    id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id            UUID        NOT NULL REFERENCES public.churches(id),
    assignment_id        UUID        NOT NULL REFERENCES public.leadership_assignments(id),
    person_id            UUID        NOT NULL REFERENCES public.people(id),
    action               TEXT        NOT NULL, -- 'assigned', 'transferred', 'promoted', 'ended', 'supervisor_changed'
    previous_level_id    UUID        REFERENCES public.leadership_levels(id),
    new_level_id         UUID        REFERENCES public.leadership_levels(id),
    previous_supervisor_assignment_id UUID,
    new_supervisor_assignment_id UUID,
    actor_person_id      UUID        REFERENCES public.people(id),
    actor_auth_user_id   UUID,
    reason               TEXT,
    occurred_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata             JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX idx_lml_church_person ON public.leadership_movement_log(church_id, person_id);
CREATE INDEX idx_lml_occurred_at   ON public.leadership_movement_log(occurred_at DESC);
```

---

## 4. Prevenção de Hierarquias Circulares

A circularidade (A supervisiona B que supervisiona A) deve ser prevenida antes do INSERT/UPDATE.

**Estratégia:** Trigger BEFORE INSERT/UPDATE em `leadership_assignments` que executa CTE recursiva:

```sql
-- Pseudocódigo do trigger:
-- 1. Ao definir supervisor_assignment_id = X para assignment Y:
-- 2. Verificar se Y aparece como ancestral de X via CTE recursiva
-- 3. Se Y é ancestral de X → circularidade detectada → RAISE EXCEPTION
```

A profundidade máxima de recursão é limitada a 50 níveis para performance.

---

## 5. Proteção contra Líderes Órfãos

Ao remover um supervisor (ended_at preenchido), o sistema deve:

1. **Notificar** todos os subordinados diretos ativos (via `leadership_assignments` onde `supervisor_assignment_id` aponta para o assignment que está sendo encerrado).
2. **Nunca deletar** automaticamente o supervisor — apenas registrar `ended_at`.
3. **Marcar** os subordinados com `supervisor_assignment_id = NULL` (órfãos) — campo nullable por design.
4. **Registrar** a movimentação no `leadership_movement_log`.

---

## 6. Isolamento Multi-Igrejas

- `leadership_levels.church_id` garante que níveis são privados a cada igreja.
- `leadership_assignments.church_id` garante que atribuições são privadas.
- RLS deve ser habilitado em ambas as tabelas com políticas equivalentes às de `people` e `church_memberships`.

---

## 7. Análise de Impacto

| Área | Impacto | Ação Necessária |
|---|---|---|
| Gestão de Pessoas | Alto | Exibir posição hierárquica no perfil e listas |
| Pequenos Grupos | Alto | Líderes de grupo aparecem na hierarquia |
| Ministérios | Médio | Líderes ministeriais têm escopo próprio |
| Pastoreio | Alto | Relacionamentos supervisor/subordinado definem quem pastoreia quem |
| Dashboard | Médio | Filtros por nível hierárquico |
| Relatórios | Médio | Relatórios de liderança por nível e região |
| Convites | Baixo | Posição pode ser atribuída no convite |
| Autenticação | Nenhum | `church_memberships.role` não muda |
| Permissões | Alto | Escopo de visibilidade pode ser derivado da posição hierárquica |
| APIs | Médio | Novas RPCs para consulta de subordinados e supervisores |
| Banco de dados | Alto | 3 novas tabelas + triggers + RLS |
| Notificações | Baixo | Alertas de movimentação |
| Web | Médio | Visualização de organigrama |
| Android | Médio | Exibição de posição no perfil |
| iOS | Médio | Compatibilidade planejada |
| Auditoria | Alto | `leadership_movement_log` imutável |

---

## 8. RPCs Necessárias (Propostas)

```sql
-- Retorna a árvore de subordinados de uma pessoa (profundidade configurável)
get_leadership_subordinates(person_id, church_id, max_depth DEFAULT 5)

-- Retorna a cadeia de supervisores até a raiz
get_leadership_ancestry(assignment_id, church_id)

-- Atribui uma posição com histórico
assign_leadership_level(person_id, level_id, supervisor_assignment_id, scope_type, scope_id, notes)

-- Encerra uma atribuição e notifica subordinados
end_leadership_assignment(assignment_id, reason)

-- Transfere subordinados de um supervisor para outro
transfer_subordinates(from_assignment_id, to_assignment_id, notes)
```

---

## 9. Performance com Escala

Com centenas ou milhares de membros:
- Índices compostos `(church_id, rank DESC)` e `(church_id, person_id)` garantem O(log n) nas consultas mais comuns.
- CTE recursiva de anti-circularidade limitada a profundidade 50.
- Materialização de caminhos pode ser considerada se árvores excederem 1.000 nós (futuro).

---

## 10. Decisões de Escopo

> [!WARNING]
> Esta hierarquia **NÃO deve ser implementada no Pacote 75.24**.
> Cada um dos itens abaixo requer aprovação separada:
> - Migração das 3 novas tabelas
> - Triggers de anti-circularidade
> - Políticas RLS
> - RPCs
> - Interface Web
> - Interface Mobile

**Classificação:** Importante — Versão 1.0 (alinhado ao roadmap: "Pastoreio ampliado").

---

## 11. Próximos Passos (Quando Aprovado)

1. Executar migração em Staging com aprovação explícita.
2. Validar triggers de anti-circularidade com cenários de teste.
3. Criar interface de configuração de níveis por administrador da igreja.
4. Integrar ao perfil 360° da pessoa.
5. Criar visualização de organigrama na Web.
6. Adaptar Mobile para exibir posição hierárquica.

---

*Documento gerado em 29 de outubro de 2026 — Pacote 75.24, Fase 4.*
*Nenhum SQL foi executado remotamente. Este arquivo é somente especificação.*
