# Cutover controlado — convites individuais de equipe

## Objetivo em linguagem simples

Antes, confirmar um e-mail podia liberar mais de um acesso pendente. Agora cada
link pertence a uma única igreja e a uma única função. O link expira, pode ser
revogado e só funciona uma vez. Recuperar senha é uma operação diferente e não
libera acesso ministerial.

## Pré-condições

- backup e rollback operacional aprovados;
- baseline sanitizado e migrações anteriores reproduzidos;
- migração `202607160003_secure_team_invitations.sql` validada no clone de
  esquema controlado;
- URLs `/auth/invite` e `/auth/recovery` permitidas no Supabase Auth;
- templates de convite, magic link e recovery revisados sem PII desnecessária;
- callbacks de convite e magic link confirmados em modo server-compatible por
  `code` ou `token_hash`, sem depender de token em fragmento processado no
  navegador;
- logs e analytics confirmados sem query string sensível;
- janela sem emissão manual de convites durante a troca;
- responsáveis por banco, aplicação, Auth e rollback identificados.

Nenhuma dessas verificações locais substitui aprovação para produção.

## Ordem segura de implantação

1. Suspender operacionalmente novos convites no painel.
2. Registrar métricas agregadas de associações pendentes e convites, sem PII.
3. Aplicar e validar, nesta ordem, `202607160001_security_hardening_grants.sql`,
   `202607160002_require_accepted_membership.sql` e
   `202607160003_secure_team_invitations.sql`. Cada migração deve concluir sem
   erro antes da próxima; o último arquivo já possui transação própria.
4. Publicar a aplicação que chama `prepare_team_invitation` e
   `accept_team_invitation`.
5. Executar smoke test com contas fictícias controladas: usuário novo, usuário
   existente, replay, revogação e duas igrejas.
6. Confirmar que associação pendente continua bloqueada antes do aceite.
7. Reabrir emissão de convites gradualmente e monitorar apenas códigos e
   contagens sanitizadas.

A migração deve preceder a aplicação porque o código novo depende dos RPCs.
Como o código antigo ainda contém o aceite vulnerável, o intervalo entre as
duas etapas deve ocorrer em janela controlada sem novos convites.

## Comportamento esperado

- Novo usuário autentica pelo convite nativo e define senha somente quando
  necessário.
- Usuário existente autentica por magic link e mantém a senha atual.
- O primeiro acesso a `/auth/invite` ocorre em Route Handler server-only; após
  validar autenticação, identidade e convite, responde `303` para
  `/aceitar-convite` sem token na URL.
- A tela mostra somente igreja e papel.
- Expirado, revogado, consumido, alterado ou pertencente a outro usuário recebe
  a mesma mensagem genérica.
- Recuperação redefine senha, mas não aceita associação.

## Verificações pós-implantação

- uma linha de convite vinculada à associação correta;
- somente digest de 32 bytes no banco;
- `accepted_at` alterado apenas na associação alvo;
- exatamente uma auditoria por aceite;
- nenhum trigger de confirmação global em `auth.users`;
- RLS forçada e nenhum grant direto para `anon`/`authenticated`;
- cookies `HttpOnly`, `SameSite=Lax`, `Secure` em produção;
- cookie removido no sucesso e em falhas definitivas, mas preservado em erro
  corrigível de formulário ou indisponibilidade transitória;
- resposta intermediária `303`, `no-store`, `Referrer-Policy: no-referrer` e
  destino sem query string;
- respostas privadas com `no-store` e sem IDs internos ou tokens;
- login, logout, convite, aceite e recovery funcionando separadamente.

## Rollback

O script `supabase/rollback/202607160003_secure_team_invitations_rollback.sql`
preserva usuários, pessoas, associações aceitas, convites e auditorias. Se a
tabela estiver vazia, remove a estrutura nova; se contiver histórico, mantém a
tabela protegida.

O rollback restaura o trigger legado somente como contingência extrema e
reabre explicitamente o risco de um e-mail aceitar associações pendentes de
mais de uma igreja. Portanto:

1. interromper convites antes do rollback;
2. preferir roll-forward corrigindo aplicação ou RPC;
3. usar rollback somente com autorização de segurança e produto;
4. reimplantar o fluxo seguro assim que a causa for resolvida;
5. nunca excluir usuários, pessoas, associações aceitas ou auditoria para
   “limpar” a falha.

## Critérios de abortar o cutover

- migração não compila no baseline controlado;
- grants ou RLS divergentes;
- mais de uma associação alterada por link;
- mais de um consumo/auditoria em concorrência;
- token ou segredo em log, HTML ou JSON;
- token bruto chegando a Client Component, corpo de `fetch` ou URL depois do
  redirecionamento intermediário;
- mais de uma pessoa elegível para o mesmo e-mail e igreja sem resolução
  administrativa;
- recovery altera associação;
- usuário existente é obrigado a trocar senha;
- URLs/templates Auth não foram validados;
- qualquer regressão em TypeScript, lint, build ou suítes anteriores.

## Limitações conhecidas

Supabase Auth e PostgreSQL não formam uma transação distribuída. Uma falha
depois da emissão Auth pode deixar usuário ou mensagem sem convite utilizável,
mas não concede associação: o modelo falha fechado. O envio real, allow-list
de URLs, templates e observabilidade só podem ser comprovados em ambiente
controlado mediante autorização específica.

Duplicidades de pessoa não são deduplicadas pela migração. Zero candidatas
elegíveis cria uma pessoa, uma candidata é reutilizada e múltiplas candidatas
fazem a operação falhar de forma genérica e atômica. O procedimento futuro de
resolução está em `TEAM_INVITATION_DUPLICATE_PEOPLE_RESOLUTION.md` e não faz
parte do cutover automático.

Este documento é um plano. Não executa deploy, SQL remoto, envio real ou
ativação de funcionalidade.
