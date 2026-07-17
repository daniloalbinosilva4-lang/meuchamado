# Convite seguro de equipe — especificação implementada localmente

## Problema corrigido

O fluxo anterior usava confirmação de e-mail e recuperação de senha como se
fossem aceite ministerial. Tanto o endpoint quanto um trigger em `auth.users`
podiam preencher `accepted_at` em todas as associações pendentes do usuário.
Um único link poderia, portanto, liberar associações de igrejas diferentes.

## Entidade e vínculo individual

`public.church_team_invitations` representa um convite para exatamente uma
associação e uma igreja. A FK composta `(membership_id, church_id)` impede
troca de tenant. O registro contém e-mail normalizado, usuário Auth convidado,
expiração, consumo, revogação, atores e metadados mínimos.

O token bruto possui 256 bits aleatórios, é entregue ao fluxo Auth e permanece
por poucos minutos em cookie `HttpOnly`, `SameSite=Lax` e `Secure` em produção.
O banco recebe apenas SHA-256 de 32 bytes. Token bruto não é persistido em
tabela, auditoria, resposta JSON ou componente cliente.

Existe no máximo um convite aberto por associação. Novo convite revoga o
anterior; expirado, revogado, consumido, alterado ou atribuído a outra
identidade é rejeitado com resposta genérica.

## Preparação atômica

`prepare_team_invitation` recebe a associação administrativa já resolvida no
servidor e valida novamente ator, perfil e papel no banco. A igreja é derivada
dessa associação, nunca do formulário. Owner e administrator podem convidar;
somente owner concede administrator.

Na mesma transação PostgreSQL, a função:

1. serializa convites equivalentes com lock transacional;
2. localiza ou cria a pessoa na igreja correta;
3. localiza ou cria a associação pendente;
4. revoga convite aberto anterior;
5. cria o convite individual;
6. registra auditoria.

Falha de auditoria ou de qualquer escrita reverte pessoa, associação e
convite. Criação do usuário e envio de e-mail pertencem ao Supabase Auth e não
podem participar dessa transação PostgreSQL; esse limite é tratado no cutover.

## Aceite atômico

`accept_team_invitation` bloqueia convite e associação com `FOR UPDATE`,
confere digest, validade, revogação, consumo, e-mail, usuário Auth, igreja,
associação, perfil e status. Em uma transação, atualiza perfil e pessoa
vinculada quando permitido, aceita somente a associação alvo, consome somente
o convite alvo e grava uma auditoria.

Nenhum `UPDATE` global por `auth_user_id AND accepted_at IS NULL` permanece no
fluxo seguro. O trigger legado de confirmação é removido pela migração.

## Usuário novo e existente

- Usuário novo: o Supabase Auth envia o convite nativo; após autenticação, o
  usuário define senha e consome somente o convite individual.
- Usuário existente: recebe magic link de autenticação separado, mantém a
  senha atual e consome somente o convite individual.
- Confirmação de e-mail estabelece identidade Auth, mas não concede papel
  ministerial.

## Recuperação de senha

Recuperação usa `/recuperar-senha`, `/auth/recovery`,
`/redefinir-senha` e endpoints próprios. A resposta de solicitação é genérica
para evitar enumeração. O fluxo altera somente a senha: não lê nem escreve
associação, `accepted_at`, convite ou auditoria de convite.

## RLS, owners e grants

A tabela usa RLS e `FORCE ROW LEVEL SECURITY`, sem policies de acesso direto.
`anon` e `authenticated` não possuem grants de tabela ou execução das funções.
As funções são `SECURITY DEFINER`, owner `postgres`, `search_path=''`, nomes
qualificados e execução exclusiva de `service_role`. A aplicação só as chama
em rotas server-side após autenticação e validação de contexto.

## Testes comprovados localmente

- duas igrejas e duas associações do mesmo usuário;
- aceite de apenas uma associação e permanência da outra pendente;
- expiração, revogação, replay, token alterado, identidade/e-mail divergentes;
- associação suspensa, inexistente e igreja divergente;
- falhas forçadas em auditoria e perfil com rollback total;
- confirmação de e-mail sem aceite automático;
- preparação transacional de pessoa, associação e convite;
- duas sessões PostgreSQL concorrentes com um sucesso, uma rejeição, um
  consumo e uma auditoria;
- catálogos, owners, `SECURITY DEFINER`, `search_path`, RLS e grants;
- contratos da aplicação, cookie, mensagens genéricas e ausência de segredo em
  componentes cliente.

Os testes não enviam e-mail real. A preservação de senha do usuário existente
é comprovada pelo contrato da aplicação; o fixture Auth sanitizado não possui
coluna de senha e, portanto, não simula o armazenamento interno de credenciais.

## Riscos e controles restantes

- Auth e PostgreSQL não compartilham transação: falha depois da criação do
  usuário pode deixar uma identidade Auth sem associação aceita; o acesso
  permanece fail-closed.
- Alteração de senha do usuário novo ocorre antes do consumo PostgreSQL; se o
  aceite falhar, a senha pode ter sido definida, mas nenhuma associação é
  liberada.
- Limites de e-mail/OTP do Supabase Auth protegem o transporte; rate limiting
  adicional por igreja/origem deve ser avaliado antes da exposição em escala.
- A implantação depende de validar URLs permitidas e templates Auth no ambiente
  controlado, sem expor tokens em analytics ou logs de borda.

Esta implementação local não autoriza SQL remoto, deploy nem ativação.
