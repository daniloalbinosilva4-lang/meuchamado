# Especificação de convite seguro de equipe

## Problema atual

O link do Supabase autentica o usuário, mas não identifica a associação que
está sendo aceita. O endpoint e o trigger atuais marcam todas as associações
ativas com `accepted_at IS NULL` para o mesmo `auth_user_id`. Recuperação de
senha e convite também compartilham o mesmo transporte e destino.

## Ameaça principal

Um usuário com convites pendentes para Igreja A e Igreja B pode usar um único
link para aceitar ambos. Falhas intermediárias ainda podem deixar senha,
perfil, pessoa, associação e auditoria em estados diferentes.

`church_id`, `membership_id` ou um UUID recebido isoladamente pela URL não são
credenciais e não devem autorizar o aceite.

## Modelo proposto

Tabela `team_invitations`:

- `id uuid primary key` (`invitation_id` público opaco);
- `membership_id uuid not null`;
- `church_id uuid not null`;
- `auth_user_id uuid null`;
- `normalized_email text not null`;
- `token_digest bytea not null unique`;
- `expires_at timestamptz not null`;
- `consumed_at timestamptz null`;
- `revoked_at timestamptz null`;
- `created_by_auth_user_id uuid not null`;
- `created_at` e `updated_at`;
- metadados mínimos de auditoria, sem token puro.

Constraints ou FKs compostas devem provar que membership e church pertencem ao
mesmo tenant. O convite deve apontar para exatamente uma associação.

## Fluxo novo

1. Owner/administrador autenticado solicita convite.
2. O servidor deriva `church_id` da associação administrativa validada.
3. Em transação, cria ou atualiza a associação em estado `invited`, cria o
   convite com token aleatório forte e persiste apenas HMAC/hash.
4. O token bruto é entregue uma única vez ao provedor de e-mail; logs e banco
   nunca o armazenam.
5. O callback estabelece a sessão Auth, mas não aceita a associação.
6. O endpoint de aceite recebe o token fora de logs, calcula o digest e bloqueia
   a linha do convite.
7. Valida expiração, revogação, consumo, identidade/e-mail e correspondência
   exata entre invitation, membership, church e usuário autenticado.
8. Na mesma transação, consome o convite, aceita somente a associação alvo,
   atualiza perfil/pessoa permitidos e registra auditoria.
9. Replays retornam resposta genérica e não alteram estado.

## Regras de negócio

- Uso único, expiração absoluta e revogação explícita.
- Novo convite revoga o anterior para a mesma associação.
- Convites de igrejas diferentes são independentes.
- Usuário suspenso não é reativado automaticamente.
- Mudança de e-mail invalida o convite ou exige nova verificação.
- A associação não concede acesso antes de `accepted_at` e status adequado.
- Erros não revelam existência de usuário, igreja ou convite.
- Rate limiting por origem, destinatário normalizado e igreja.

## Funções e transação

Funções server-side propostas:

- `create_team_invitation(...)`: deriva igreja/ator e cria convite.
- `consume_team_invitation(token_digest, auth_user_id, display_name)`: valida e
  finaliza atomicamente.
- `revoke_team_invitation(invitation_id)`: restrita a owner/administrador da
  mesma igreja.

As funções devem usar `SECURITY DEFINER`, owner controlado, `search_path=''`,
nomes qualificados, locks de linha e grants mínimos. Nenhuma atualização deve
ser confirmada se perfil, associação ou auditoria obrigatória falhar.

## Recuperação de senha

Recuperação usa rota, callback, finalidade e auditoria próprios. Um token de
recovery nunca chama o consumo de convite. Um convite para usuário existente
não deve ser implementado como redefinição de senha.

## Critérios de aceite

- Um link aceita exatamente uma associação.
- Link da Igreja A não altera Igreja B.
- Expirado, revogado e consumido são bloqueados.
- Replay e concorrência resultam em um único consumo/audit log.
- Token puro não aparece em banco, URL persistida, logs ou analytics.
- Associação não aceita ou suspensa não acessa rotas privadas.
- Falha em qualquer etapa reverte toda a transação.
- RLS, RPC e aplicação são testados separadamente com duas igrejas.

## Rollback

- Desativar apenas a emissão do novo convite por flag server-side aprovada.
- Preservar registros para auditoria; não reabrir tokens consumidos.
- Restaurar o endpoint anterior somente como contingência temporária e sem
  reativar o trigger de aceite global.
- Migrações devem permitir remover novas funções/policies sem alterar
  associações já aceitas.

Esta especificação não implementa o novo fluxo e não autoriza SQL remoto.
