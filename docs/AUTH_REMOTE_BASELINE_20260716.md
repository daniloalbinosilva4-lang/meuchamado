# Baseline remoto de autenticação — 2026-07-16

## Escopo e origem

Este documento registra apenas fatos de esquema observados na exportação
`schema-only` realizada em 16 de julho de 2026. Nenhuma linha de `auth.users`,
sessão, identidade, e-mail de usuário ou credencial foi exportada ou
versionada.

O dump bruto permanece em `supabase/.temp` e não faz parte do Git. Seu SHA-256
é `BB80D5C8851F6D3BDBCF9930A649961C45194A944788461BF4DBBB06E838F1F7`.

## Superfície gerenciada observada

- O schema remoto possui 23 tabelas internas de `auth`, 9 tipos e 1 sequence
  gerenciados pelo Supabase.
- Esses objetos foram deliberadamente excluídos do baseline da aplicação.
- O baseline sanitizado pressupõe que `auth.users`, `auth.uid()` e `auth.jwt()`
  sejam fornecidos pelo Supabase. Os testes locais usam um fixture mínimo e
  explicitamente descartável.
- Configurações operacionais como duração de JWT, confirmação de e-mail,
  política de senha e redirect allowlist não são comprováveis por um dump de
  esquema e continuam fora deste baseline.

## Integrações da aplicação com Auth

### Foreign keys para `auth.users`

- `church_memberships.auth_user_id`.
- `user_profiles.auth_user_id`.
- Campos de criação, atualização, início, conclusão e cancelamento de
  `next_steps`.

### Triggers ligados a `auth.users`

- `on_auth_user_created_create_profile`: após INSERT, executa
  `public.handle_new_auth_user()`.
- `after_auth_user_confirms_team_invitation`: após alteração de
  `email_confirmed_at`, executa `public.mark_team_invitation_accepted()`.

O segundo trigger aceita todas as associações ativas e ainda não aceitas do
usuário. Ele não identifica qual convite ou igreja originou a confirmação e é
um risco confirmado de aceite cruzado.

### Funções públicas que consultam Auth

- `public.lookup_auth_user_id_by_email(text)` consulta `auth.users` por e-mail.
- `public.has_active_church_membership(uuid)` usa `auth.uid()`.
- `public.has_church_role(uuid, text[])` usa `auth.uid()`.
- RPCs de jornada e próximos passos usam `auth.uid()` e validam o papel na
  igreja derivada do registro alvo.

Todas as funções sensíveis observadas usam owner remoto `postgres`. As funções
`SECURITY DEFINER` usam `search_path` vazio, reduzindo risco de object shadowing.

## Dependências no código

- Login por senha e sessão: `@supabase/ssr` e `auth.getUser()`.
- Callback: troca server-side de `code` por sessão.
- Convite: `inviteUserByEmail`, `verifyOtp`, troca de código e atualização de
  senha.
- Usuário já existente: o fluxo atual usa recuperação de senha como transporte
  de convite; essa sobreposição deve ser removida.
- Gestão administrativa: cliente `service_role` no servidor e lookup de usuário
  por e-mail.

## Grants e riscos observados

- `lookup_auth_user_id_by_email` estava executável por `anon` e
  `authenticated`, apesar de ser `SECURITY DEFINER` e não validar o chamador.
  Isso permite enumeração de contas.
- Funções pastorais autenticadas estavam executáveis por `anon`; seus corpos
  rejeitam `auth.uid()` nulo, mas o grant viola privilégio mínimo.
- Trigger functions estavam diretamente executáveis por papéis de API sem
  necessidade funcional.
- O hardening correspondente está preparado apenas localmente na migração
  `202607160001_security_hardening_grants.sql`.

## Exclusões deliberadas

- Conteúdo de `auth.users`, identidades, sessões, refresh tokens e MFA.
- DDL das tabelas internas de Auth.
- Credenciais, URLs, tokens e configuração remota não expressa no schema.
- Owners e privilégios padrão internos não portáveis.
