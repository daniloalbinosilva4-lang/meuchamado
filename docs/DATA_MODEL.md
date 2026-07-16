# Modelo de Dados — Princípios

## Entidades centrais

- Igreja (`churches`).
- Unidade ou campus.
- Usuário autenticado e associação à igreja.
- Pessoa (`people`).
- Participante público (`participants`) enquanto necessário.
- Família e relacionamentos.
- Jornada da pessoa.
- Tipo de evento da jornada.
- Evento da jornada (`journey_events`).
- Próximo passo e ação.
- Avaliação e resultado de dons (`results`).
- Ministério, equipe e participação.

## Estado comprovado no repositório

- A migração `202607150001_public_result_sessions.sql` cria `private.public_result_sessions` e `private.public_result_session_assessments`.
- Os RPCs legados versionados referenciam `churches`, `people`, `participants`, `results`, `journey_models`, `journey_milestones`, `person_journeys`, `person_journey_milestones`, `journey_event_types` e `journey_events`.
- `participants.public_access_token` ainda existe e é usado pelo contrato legado e pelos wrappers durante a transição.
- `results` vincula resultado, participante, pessoa e igreja; os wrappers adicionam o vínculo seguro entre sessão, tentativa e resultado.
- `supabase_schema.sql` contém apenas um snapshot legado e parcial de `participants`, `results` e `admins`.
- As definições completas atuais das tabelas públicas usadas pelos RPCs não estão consolidadas em migrações de produção neste repositório. O arquivo em `supabase/tests/fixtures` serve exclusivamente aos testes locais e não comprova sozinho o esquema remoto.

## Multi-igreja

- Toda linha pertencente a uma igreja deve possuir ou derivar `church_id` de forma não ambígua.
- FKs compostas ou triggers podem proteger coerência entre igreja e entidades relacionadas.
- RLS deve validar associação do usuário e papel.
- IDs fornecidos pelo cliente não concedem acesso.

## Pessoa como núcleo

- Evitar cadastros duplicados entre visitante, membro, voluntário e líder.
- Mudança de estágio altera atributos e jornada, não cria uma nova pessoa.
- Participante público deve ser associado à pessoa com regras explícitas.

## Jornada

- Eventos são imutáveis ou auditáveis.
- Estado atual pode ser derivado ou materializado com regra documentada.
- Metadados devem ter esquema controlado e não acumular PII desnecessária.

## Retenção e auditoria

- Definir retenção por categoria.
- Exclusão e anonimização devem respeitar integridade e LGPD.
- Ações privilegiadas devem produzir trilha de auditoria sem segredos.

## Pendência

Antes do piloto, versionar um baseline completo e sanitizado do esquema público real e, a partir dele, gerar o diagrama e o dicionário técnico.
