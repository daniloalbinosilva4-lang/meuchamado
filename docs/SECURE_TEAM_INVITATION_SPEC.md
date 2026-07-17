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

O token bruto possui 256 bits aleatórios e pode existir transitoriamente no
link entregue pelo Supabase Auth. O primeiro destino da aplicação é o Route
Handler server-only `GET /auth/invite`: ele valida o formato, conclui a sessão
Auth por `code` ou `token_hash`, confere token e identidade no banco e grava o
token somente em cookie `HttpOnly`, `SameSite=Lax` e `Secure` em produção.

O Route Handler responde com `303` para `/aceitar-convite`, sem parâmetros, e
aplica `Cache-Control: no-store` e `Referrer-Policy: no-referrer`. O token bruto
não chega a Client Components, props, estado, HTML, JSON ou corpo de `fetch` e
não permanece na URL depois desse primeiro redirecionamento. O banco recebe
apenas SHA-256 de 32 bytes; nenhum valor bruto é persistido em tabela,
auditoria ou log da aplicação.

O cookie é apagado com os mesmos atributos de `path`, `HttpOnly`, `SameSite` e
`Secure` após aceite, rejeição definitiva, replay, expiração, revogação,
identidade incompatível ou estado inválido detectado pela página. A página
encaminha esses estados de volta ao Route Handler, que limpa o cookie e termina
em `/auth/invite/indisponivel`, evitando loop. Validação de formulário, senha
ou falha transitória de infraestrutura preserva o cookie para uma repetição
segura; somente o código genérico de negócio `P0001` é classificado como
rejeição definitiva do RPC.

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
2. conta pessoas elegíveis na igreja correta pelo e-mail normalizado;
3. cria uma pessoa quando não existe candidata elegível, reutiliza somente
   quando existe exatamente uma e falha de forma genérica quando existe mais
   de uma;
4. localiza ou cria a associação pendente;
5. revoga convite aberto anterior;
6. cria o convite individual;
7. registra auditoria.

Somente pessoas `active`, `visitor` ou `member` são elegíveis. Pessoas
`inactive` ou `archived` são preservadas e não recebem alteração de nome. A
busca nunca cruza `church_id` e nunca escolhe silenciosamente a primeira linha.

Falha de auditoria ou de qualquer escrita reverte pessoa, associação e
convite. Criação do usuário e envio de e-mail pertencem ao Supabase Auth e não
podem participar dessa transação PostgreSQL; esse limite é tratado no cutover.

## Aceite atômico

`accept_team_invitation` bloqueia convite e associação com `FOR UPDATE`,
confere digest, validade, revogação, consumo, e-mail, usuário Auth, igreja,
associação, perfil e status. Antes de alterar qualquer nome, repete sob lock a
resolução de pessoa pelo mesmo `church_id`, e-mail normalizado e estados
elegíveis. Ambiguidade surgida depois da preparação aborta toda a transação.
Quando a pessoa anteriormente vinculada ficou inativa ou arquivada e não há
outra candidata elegível, o aceite cria uma nova pessoa ativa e preserva o
registro anterior. Em uma transação, atualiza perfil e a pessoa inequivocamente
resolvida, aceita somente a associação alvo, consome somente o convite alvo e
grava auditoria sanitizada com apenas o tipo de resolução (`created` ou
`reused`).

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
- zero, uma e múltiplas pessoas candidatas na mesma igreja;
- mesmo e-mail em igrejas diferentes, pessoa inativa/arquivada e combinação de
  candidata ativa com arquivada;
- ambiguidade criada entre preparação e aceite, sem sobrescrever nome e com
  rollback total;
- duas sessões PostgreSQL concorrentes com um sucesso, uma rejeição, um
  consumo e uma auditoria;
- catálogos, owners, `SECURITY DEFINER`, `search_path`, RLS e grants;
- contratos da aplicação, redirecionamento server-only, cookie, mensagens
  genéricas e ausência do token bruto em componentes cliente, HTML ou JSON.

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
  controlado. O template precisa entregar `code` ou `token_hash` ao Route
  Handler; fluxo implícito que dependa de fragmento no navegador não é
  compatível com o contrato server-only.
- O token transitório do link não pode ser capturado por analytics, proxy,
  observabilidade, CDN ou logs de borda. A aplicação não o registra, mas essa
  garantia operacional exige inspeção manual do ambiente.
- Duplicidades existentes de pessoa não são corrigidas pelo convite. O fluxo
  falha fechado; a resolução administrativa está proposta separadamente em
  `TEAM_INVITATION_DUPLICATE_PEOPLE_RESOLUTION.md`.

Esta implementação local não autoriza SQL remoto, deploy nem ativação.
