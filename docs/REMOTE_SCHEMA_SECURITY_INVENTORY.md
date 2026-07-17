# Inventário de segurança do esquema remoto

## Proveniência

Inventário derivado do dump somente de esquema de 16 de julho de 2026. O dump
bruto contém 38 tabelas: 23 gerenciadas em `auth` e 15 da aplicação em
`public`. O baseline versionável contém somente `public` e dois triggers da
aplicação ligados a `auth.users`.

Todos os objetos sensíveis abaixo tinham owner remoto `postgres`. Nenhuma das
15 tabelas públicas usa `FORCE ROW LEVEL SECURITY`.

## Tabelas sensíveis

| Objeto | RLS / policies relevantes | anon | authenticated | service_role | Risco observado |
|---|---|---|---|---|---|
| `admins` | RLS; leitura pública e acesso por administrador legado baseado em e-mail | `ALL`; SELECT permitido pela policy | `ALL`; policy autorreferente por e-mail | `ALL` | Crítico: enumeração pública; após remover a policy pública, a policy legada autorreferente não é um mecanismo utilizável de administração. |
| `church_memberships` | RLS; SELECT apenas da própria associação por `auth.uid()` | `ALL`, sem policy aplicável | `ALL`, limitado pela RLS | `ALL` | No baseline remoto, as helpers não exigem `accepted_at`; a migração local `202607160002` corrige essa condição. |
| `user_profiles` | RLS; SELECT/UPDATE do próprio perfil | `ALL`, sem policy aplicável | `ALL`, limitado pela RLS | `ALL` | Perfil pode ficar ativo em aceite parcial de convite. |
| `people` | RLS; SELECT para owner, administrator e pastor da mesma igreja | `ALL`, sem policy aplicável | `ALL`, limitado pela RLS | `ALL` | Código deve manter filtro defensivo por tenant. |
| `person_journeys` | mesma matriz de owner/administrator/pastor | `ALL`, sem policy aplicável | `ALL`, limitado pela RLS | `ALL` | UUID alvo exige defesa de aplicação e RPC. |
| `journey_events` | mesma matriz de owner/administrator/pastor | `ALL`, sem policy aplicável | `ALL`, limitado pela RLS | `ALL` | Dados religiosos/pastorais sensíveis. |
| `next_steps` | mesma matriz de owner/administrator/pastor | privilégios amplos, sem policy aplicável | privilégios amplos, limitados pela RLS | `ALL` | Ações pastorais dependem também das verificações dos RPCs. |
| `participants` | RLS; policies legadas de INSERT público e acesso de admin por e-mail | sem INSERT efetivo no grant exportado | sem INSERT efetivo no grant exportado | `ALL` | Policies legadas devem ser revistas no cutover público. |
| `results` | RLS; policies legadas equivalentes | sem INSERT efetivo no grant exportado | sem INSERT efetivo no grant exportado | `ALL` | Resultado religioso sensível; acesso legado por tabela deve ser eliminado. |

RLS protege as consultas com o papel normal da API. Owners de tabela e
`service_role` podem ignorá-la; por isso o cliente administrativo deve existir
somente no servidor e sempre derivar a igreja de contexto validado.

## Funções sensíveis

| Função | Modo / search_path | Grants remotos relevantes | Validação interna | Risco |
|---|---|---|---|---|
| `lookup_auth_user_id_by_email` | DEFINER / vazio | anon, authenticated, service_role | nenhuma validação de chamador | Crítico: enumeração de conta por e-mail. |
| `has_active_church_membership` | DEFINER / vazio | anon, authenticated, service_role | No remoto: `auth.uid()`, status ativo | A migração local `202607160002` acrescenta aceite explícito e perfil ativo; o remoto permanece inalterado. |
| `has_church_role` | DEFINER / vazio | anon, authenticated, service_role | No remoto: usuário, igreja, status e papel | A migração local `202607160002` acrescenta aceite explícito e perfil ativo; o hardening local remove o grant anon. |
| `create_manual_next_step` | DEFINER / vazio | anon, authenticated, service_role | exige usuário e papel na igreja do alvo | Grant anon excessivo; corpo bloqueia uso anônimo. |
| `change_next_step_status` | DEFINER / vazio | anon, authenticated, service_role | exige usuário e papel na igreja do passo | Grant anon excessivo. |
| `assign_journey_responsible` | DEFINER / vazio | anon, authenticated, service_role | exige usuário e papel na igreja da jornada | Grant anon excessivo. |
| `complete_journey_milestone` | DEFINER / vazio | anon, authenticated, service_role | exige usuário e papel na igreja da jornada | Grant anon excessivo. |
| `handle_new_auth_user` | DEFINER / vazio | anon, authenticated, service_role | trigger | Execução direta desnecessária. |
| `mark_team_invitation_accepted` | DEFINER / vazio | anon, authenticated, service_role | trigger em confirmação de e-mail | Aceita todas as associações pendentes do usuário. |
| `start_spiritual_gifts_assessment` | DEFINER / vazio | fluxo público legado | valida igreja e entrada | Manter até o cutover seguro já preparado. |
| `complete_spiritual_gifts_assessment` | DEFINER / vazio | fluxo público legado | valida participante/token e payload | Manter até o cutover seguro já preparado. |

## Policies e grants

- 19 policies remotas foram preservadas no baseline.
- 93 instruções de grant/revoke explícitas do schema público foram preservadas.
- Privilégios padrão ligados ao owner remoto `postgres` foram documentados e
  removidos do baseline por não serem portáveis. Cada objeto mantém seus grants
  explícitos.
- O hardening local remove a policy pública de `admins`, SELECT de `anon` e
  execução pública dos RPCs internos. Ele não altera os RPCs do teste público
  nem os wrappers da Fase 2B/2C.

## Riscos ainda abertos

1. Convite sem vínculo individual e aceite não atômico.
2. O endpoint de aceite e o trigger legado aceitam todas as associações ativas
   pendentes do usuário, sem identificar um convite individual.
3. Os helpers remotos ainda não exigem `accepted_at`; a correção está somente
   preparada e validada localmente.
4. Ausência de `FORCE RLS`; decisões sobre sua adoção exigem teste de owners e
   operações administrativas.
5. Papéis leader/discipler/cell leader não possuem matriz de leitura equivalente
   nas policies exportadas.
6. As migrações privadas da sessão pública ainda não existem no remoto.

## Ciclo 2.2A validado localmente

- `202607160002_require_accepted_membership.sql` preserva assinatura, owner
  `postgres`, `SECURITY DEFINER`, estabilidade, `search_path` vazio e grants
  endurecidos das duas helpers.
- As helpers passam a exigir simultaneamente associação ativa, `accepted_at`
  preenchido e perfil ativo.
- O contexto server-side seleciona uma única igreja: prefere uma única
  associação primária elegível e falha de forma fechada diante de ambiguidade.
- Central Pastoral, Pessoas, detalhe por UUID, novo próximo passo, Admin e APIs
  pastorais resolvem o contexto aceito antes do acesso; consultas de entidades
  tenant-aware foram filtradas explicitamente por `church_id`.
- O UUID conhecido de outra igreja retorna estado genérico de não encontrado.
- A validação local reproduziu o acesso pendente anterior, comprovou o bloqueio
  posterior, exercitou rollback e reaplicou a migração em banco descartável.
- Nenhuma dessas alterações foi aplicada ao Supabase remoto.
