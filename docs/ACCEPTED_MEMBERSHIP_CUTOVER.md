# Cutover de associação aceita

## Situação

O Ciclo 2.2A está preparado e testado somente no ambiente local. Ele não foi
aplicado ao Supabase remoto e não autoriza deploy. A mudança impede que uma
associação apenas marcada como `active`, mas ainda sem aceite, abra a área
interna de uma igreja.

Antes do corte, as policies e RPCs consideravam somente usuário, igreja,
status e papel. Depois do corte, o banco exige também `accepted_at` preenchido
e perfil ativo. A aplicação repete a validação no servidor, escolhe uma igreja
sem ambiguidade e filtra leituras por `church_id`.

## Consulta prévia somente de contagens

Esta consulta é deliberadamente agregada: não retorna nome, e-mail, telefone,
UUID ou qualquer outro dado pessoal. Ela deve ser executada apenas por uma
pessoa autorizada, em uma janela separada e aprovada, antes do cutover remoto.

```sql
select
  case when grouping(role) = 1 then '__TOTAL__' else role end as agrupamento,
  count(*) as associacoes_ativas,
  count(*) filter (where accepted_at is not null) as aceitas,
  count(*) filter (where accepted_at is null) as sem_aceite,
  count(*) filter (
    where role = 'owner' and accepted_at is null
  ) as proprietarios_sem_aceite
from public.church_memberships
where status = 'active'
group by grouping sets ((), (role))
order by agrupamento;
```

Os números reais não são conhecidos localmente. Nenhum valor deve ser
presumido a partir dos fixtures de teste.

## Compatibilidade e tratamento de legado

- Não executar backfill genérico de `accepted_at`.
- Cada associação ativa sem aceite deve ter evidência verificável de aceite ou
  passar novamente pelo fluxo de convite.
- Proprietários sem aceite são bloqueadores operacionais: garantir ao menos um
  proprietário elegível por igreja antes do corte, por processo auditado.
- Contas confirmadas atualmente podem receber `accepted_at` imediatamente ao
  serem adicionadas pela gestão de equipe. Isso é compatibilidade legada, não
  comprova aceite individual do novo vínculo e deve ser revisto em outro ciclo.
- `POST /api/auth/accept-invite` e o trigger `mark_team_invitation_accepted`
  ainda aceitam todas as associações ativas pendentes do usuário. O Ciclo 2.2A
  não altera esse contrato vulnerável para evitar uma mudança de produto sem
  aprovação.

## Ordem segura proposta

1. Fazer backup e registrar inventário agregado autorizado.
2. Resolver explicitamente proprietários e acessos essenciais sem aceite.
3. Validar em ambiente controlado os fluxos de login, convite e Admin.
4. Aplicar `202607160002_require_accepted_membership.sql`.
5. Confirmar catálogo, grants, RLS e negação de contas pendentes.
6. Publicar a aplicação compatível somente após o gate anterior.
7. Monitorar apenas métricas sem PII e manter o rollback disponível.

## Critérios de aceite do cutover remoto

- Nenhum proprietário essencial permanece sem aceite.
- Associação ativa e aceita com perfil ativo acessa apenas sua igreja.
- Associações pendentes, suspensas e perfis não ativos são negados.
- UUID conhecido de outra igreja não revela existência nem conteúdo.
- `anon` não executa as helpers; `authenticated` e `service_role` preservam os
  grants estritamente necessários.
- Login, Admin, Central Pastoral, Pessoas e mutações pastorais passam em teste
  controlado.
- Logs e respostas não expõem SQL, credenciais ou dados pessoais.

## Rollback

O arquivo
`supabase/rollback/202607160002_require_accepted_membership_rollback.sql`
restaura as duas helpers anteriores e preserva os grants endurecidos. Seu uso
reabre acesso para associações ativas sem aceite e, portanto, exige aprovação
de incidente e avaliação de isolamento. O rollback do banco deve ser coordenado
com a versão da aplicação; não é um mecanismo para corrigir dados legados.

## Pendências separadas

- Tornar o aceite vinculado a um convite/associação individual.
- Definir a transição segura para usuários confirmados convidados a outra
  igreja.
- Decidir, com testes de operação administrativa, se `FORCE RLS` é apropriado.
- Executar a análise agregada e o ensaio controlado somente mediante nova
  autorização; nenhum acesso remoto ocorreu neste ciclo.
