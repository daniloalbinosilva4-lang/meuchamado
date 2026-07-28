# Runbook de implantação das migrations do Marco 2

## 1. Finalidade e limite deste documento

Este runbook orienta, em linguagem operacional, uma futura implantação
controlada das migrations aprovadas do Marco 2. Ele cobre:

- a sessão pública segura do Teste de Dons;
- o endurecimento de permissões;
- a exigência de associação aceita;
- os convites individuais e atômicos;
- a retirada final do acesso público aos RPCs legados.

Este documento **não autoriza** implantação, SQL remoto, deploy, alteração de
variáveis, configuração do Supabase Auth ou ativação de feature flag. Cada ação
remota exige aprovação específica, responsáveis identificados e uma janela de
mudança.

## 2. Baseline e referências

Baseline operacional obrigatório:

- commit `bfe6440e4565df4eca2abed614eaeb1673e8d065`;
- migrations e rollbacks versionados nesse commit;
- aplicação compatível construída a partir desse commit ou de um descendente
  revisado que contenha integralmente as mesmas correções aprovadas.

Referências históricas documentadas:

- `86d8151`: baseline seguro do núcleo da Fase 2B;
- `3ac3853`: validação local com as definições reais dos RPCs legados;
- `2661092`: integração segura da Fase 2C;
- `4ca22ef1cdc77f3d6fad0532aa9e1b48d7cc8288`: eliminação de ambiguidades no
  fluxo de convites;
- `bfe6440e4565df4eca2abed614eaeb1673e8d065`: separação da recuperação de
  senha do fluxo de convites.

Os commits históricos explicam a evolução, mas não substituem o baseline
operacional. Antes da mudança, o operador deve registrar o hash exato do código
que será publicado e confirmar que ele contém o baseline obrigatório.

## 3. Responsáveis e regra de quatro olhos

Antes de começar, nomear:

- responsável pela decisão de continuar ou abortar;
- responsável pelo backup e restauração;
- responsável pelo Supabase/PostgreSQL;
- responsável pela aplicação e Vercel;
- responsável pelo Supabase Auth e templates;
- responsável pela validação funcional;
- responsável por segurança e privacidade.

Nenhuma pessoa deve aplicar uma etapa e aprová-la sozinha. O executor informa o
resultado; uma segunda pessoa confere os critérios deste runbook e autoriza a
continuação.

## 4. Pré-requisitos obrigatórios

Marcar todos antes da primeira migration:

- [ ] Aprovação explícita para SQL remoto e para a janela de mudança.
- [ ] Projeto Supabase de produção identificado sem ambiguidade.
- [ ] Projeto Vercel e domínio canônico identificados sem ambiguidade.
- [ ] Domínio canônico confirmado como `https://www.meuchamado.org`.
- [ ] Hash do código aprovado registrado.
- [ ] Estado atual das migrations remotas exportado e arquivado.
- [ ] Esquema remoto exportado sem dados pessoais e comparado ao baseline.
- [ ] Nenhuma migration com o mesmo nome foi aplicada parcialmente.
- [ ] Backup concluído e restauração tecnicamente possível.
- [ ] Responsáveis e canal de comunicação da janela identificados.
- [ ] Emissão de convites pode ser suspensa durante as migrations `160002` e
      `160003`.
- [ ] Dados agregados de associações pendentes foram revisados sem exposição
      de PII.
- [ ] Existe pelo menos um `owner` elegível e já aceito por igreja.
- [ ] Casos com `accepted_at` ausente foram avaliados; nenhum backfill
      genérico foi planejado.
- [ ] Duplicidades de pessoas foram avaliadas administrativamente; não haverá
      deduplicação automática no cutover.
- [ ] Variáveis server-only e redirects podem ser configurados sem expor
      segredos.
- [ ] Equipe preparada para desativar a feature flag e restaurar o deploy
      anterior, se necessário.

Se qualquer item estiver pendente, a implantação não começa.

## 5. Backup obrigatório

### 5.1 O que salvar

Antes de qualquer migration:

1. criar backup integral e consistente do banco de produção, incluindo dados,
   esquema, funções, triggers, grants, policies, RLS e owners;
2. exportar separadamente o esquema para facilitar a comparação;
3. registrar, sem credenciais ou PII no runbook:
   - data e hora;
   - projeto e ambiente;
   - responsável;
   - identificador sanitizado do backup;
   - estado de conclusão;
4. conservar a versão de aplicação anterior pronta para restauração;
5. exportar, por captura controlada, a configuração atual de Site URL,
   redirect allowlist e templates do Supabase Auth.

### 5.2 Critério de aceite do backup

Só continuar quando o provedor indicar que o backup terminou e o responsável
por banco confirmar que há procedimento e permissão para restaurá-lo. Um
backup apenas iniciado, sem confirmação de término, não é suficiente.

### 5.3 Quando restaurar

Restauração integral é último recurso. Ela pode perder escritas legítimas
feitas após o backup. Antes de restaurar:

- interromper novas escritas relacionadas;
- estimar a janela de perda;
- obter aprovação de banco, segurança e produto;
- preferir rollback versionado ou correção para frente quando isso preservar
  dados com segurança.

## 6. Variáveis e configurações a confirmar

### 6.1 Vercel e aplicação

Confirmar a existência, o ambiente correto e a natureza pública ou secreta,
sem revelar valores:

- `NEXT_PUBLIC_SUPABASE_URL`;
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`;
- `SUPABASE_SECRET_KEY` ou, em instalação legada,
  `SUPABASE_SERVICE_ROLE_KEY` — somente no servidor;
- `PUBLIC_TEST_CHURCH_ID` — somente no servidor;
- `PUBLIC_RESULT_SESSION_PEPPER` — segredo estável, aleatório e com pelo menos
  32 bytes de entropia, somente no servidor;
- `PUBLIC_RESULT_SESSION_ENABLED=false` no início da implantação.

Regras:

- não criar uma variável `NEXT_PUBLIC_*` para pepper, service role ou outro
  segredo;
- não copiar valores entre produção, preview e desenvolvimento;
- não trocar o pepper depois da ativação sem tratar a troca como revogação das
  sessões existentes;
- não ativar a flag antes das validações indicadas na seção 10.

### 6.2 Origem pública

- Site URL recomendado no Supabase Auth:
  `https://www.meuchamado.org`;
- toda URL de produção gerada pela aplicação deve usar essa origem;
- o domínio sem `www` pode permanecer temporariamente apenas durante a
  transição, desde que redirecione de forma confiável para a origem canônica;
- URLs temporárias da Vercel podem permanecer durante o cutover somente se
  forem controladas e realmente usadas para rollback ou homologação. Devem ser
  removidas depois da estabilização.

### 6.3 Redirects de produção

Adicionar e validar antes de enviar qualquer mensagem real:

- `https://www.meuchamado.org/auth/callback`;
- `https://www.meuchamado.org/auth/invite`;
- `https://www.meuchamado.org/auth/recovery`.

Manter URLs de `localhost` apenas para desenvolvimento local, nunca como Site
URL de produção. Não usar curingas amplos. Não adicionar `/aceitar-convite` ou
`/redefinir-senha` como destino inicial do provedor: os Route Handlers
server-only devem estabelecer a sessão e limpar a URL primeiro.

### 6.4 Convite

O template ou a chamada Auth que entrega o convite deve:

- apontar para `/auth/invite`;
- entregar ao servidor `code` ou `token_hash`, sem depender de fragmento
  (`#access_token`) processado no navegador;
- transportar o token bruto do convite individual somente no primeiro request
  server-side;
- permitir que o Route Handler responda `303` para `/aceitar-convite`, sem
  parâmetros;
- não incluir e-mail, igreja, associação, papel ou IDs na URL;
- não depender de analytics ou recursos de terceiros na etapa intermediária.

O token transitório pode aparecer no primeiro link recebido pelo servidor, mas
depois dele não pode aparecer em URL, HTML, JSON, logs ou mensagens. No banco,
somente o digest de 32 bytes é permitido.

### 6.5 Recuperação de senha

O template de recuperação deve:

- apontar para `/auth/recovery`;
- entregar `code` ou `token_hash` com contexto `recovery`;
- não usar `/auth/invite` nem `/aceitar-convite`;
- não depender de fragmento processado pelo navegador;
- levar, após sessão válida e URL limpa, ao fluxo de nova senha;
- nunca aceitar associação, preencher `accepted_at`, consumir convite ou
  registrar auditoria de aceite.

### 6.6 Templates e SMTP

Antes do cutover, conferir manualmente:

- template de convite;
- template de magic link para usuário Auth já existente;
- template de recuperação;
- template de confirmação de cadastro, se permanecer habilitado;
- idioma, remetente e links finais;
- ausência de PII desnecessária;
- compatibilidade com `code` ou `token_hash`;
- ausência de captura de query string em CDN, proxy, analytics e
  observabilidade.

Se o painel não permitir revisar ou personalizar o conteúdo sem SMTP próprio,
registrar a limitação e não declarar o fluxo de e-mail aprovado. Configurar
SMTP é uma ação separada, com aprovação própria; este runbook não a autoriza.

## 7. Ordem confirmada

A ordem segura confirmada pelos arquivos é:

1. preparar backup, responsáveis, variáveis, redirects e templates, sem ativar
   a feature flag;
2. aplicar `202607150000_legacy_spiritual_gifts_rpcs.sql`;
3. aplicar `202607150001_public_result_sessions.sql`;
4. aplicar `202607160001_security_hardening_grants.sql`;
5. suspender novos convites e concluir o inventário de associações;
6. aplicar `202607160002_require_accepted_membership.sql`;
7. aplicar imediatamente
   `202607160003_secure_team_invitations.sql`, na mesma janela controlada;
8. publicar o código compatível com as migrations, mantendo
   `PUBLIC_RESULT_SESSION_ENABLED=false`;
9. validar fluxos legados, internos, convite e recuperação;
10. ativar `PUBLIC_RESULT_SESSION_ENABLED=true` de forma controlada;
11. validar start, finish, leitura remota, expiração, revogação,
    idempotência e isolamento;
12. observar estabilidade e confirmar que todos os clientes usam o fluxo
    seguro;
13. aplicar por último
    `202607150002_public_result_session_cutover.sql`;
14. executar a validação funcional final e monitorar métricas sanitizadas.

Correções em relação à ordem inicialmente provável:

- redirects, templates e variáveis devem ser preparados antes do deploy e dos
  testes de e-mail, não depois;
- `202607160003` deve seguir `202607160002` sem uma janela prolongada, pois a
  exigência de aceite precisa do fluxo individual seguro para novos acessos;
- `202607150002` é o cutover irreversível operacional dos RPCs legados e fica
  depois da ativação e da comprovação do fluxo seguro.

## 8. Dependências e feature flags

| Migration | Dependência | Pode ser aplicada com a flag desligada? | Observação |
|---|---|---:|---|
| `202607150000_legacy_spiritual_gifts_rpcs.sql` | Esquema legado compatível | Sim | Versiona os RPCs reais e mantém acesso legado. |
| `202607150001_public_result_sessions.sql` | RPCs legados versionados; papel `postgres` com `BYPASSRLS` | Sim | Aditiva; wrappers novos ficam exclusivos de `service_role`. |
| `202607160001_security_hardening_grants.sql` | Objetos administrativos e pastorais existentes | Sim | Não revoga os RPCs públicos legados nem altera os wrappers seguros. |
| `202607160002_require_accepted_membership.sql` | Inventário de associações e ao menos um owner aceito por igreja | Sim | Pode bloquear usuários ativos sem `accepted_at`; exige pré-validação de dados. |
| `202607160003_secure_team_invitations.sql` | `202607160002`; janela sem emissão de convites | Sim | Remove o trigger global e cria o convite individual server-only. |
| `202607150002_public_result_session_cutover.sql` | Código compatível publicado, flag ligada, fluxo seguro validado e estável | **Não** | Revoga `anon` e `authenticated` dos RPCs legados. Nunca antecipar. |

## 9. Regra geral de aplicação

Para cada migration:

1. confirmar nome e checksum do arquivo local aprovado;
2. confirmar que a migration ainda não aparece como aplicada;
3. aplicar somente o arquivo daquela etapa;
4. não editar SQL no painel;
5. guardar o resultado operacional sanitizado;
6. executar apenas validações de leitura;
7. comparar o resultado aos critérios desta seção;
8. obter autorização da segunda pessoa;
9. só então seguir para a próxima etapa.

Qualquer erro, resultado parcial, objeto divergente ou permissão inesperada
interrompe a sequência. Não “tentar novamente” com SQL improvisado.

## 10. Etapas detalhadas

### Etapa 1 — Baseline dos RPCs legados

Arquivo:

`supabase/migrations/202607150000_legacy_spiritual_gifts_rpcs.sql`

Objetivo:

- versionar as definições reais de
  `start_spiritual_gifts_assessment` e
  `complete_spiritual_gifts_assessment`;
- preservar temporariamente o fluxo público legado.

Risco: **alto**. A migration substitui funções usadas pelo teste público. Uma
divergência de esquema, assinatura ou comportamento pode interromper cadastro,
início ou conclusão.

Validação de leitura:

- [ ] A migration aparece uma única vez no histórico.
- [ ] As duas funções existem com quantidade, ordem e tipos de argumentos
      exatamente iguais aos arquivos versionados.
- [ ] Os tipos de retorno correspondem aos arquivos versionados.
- [ ] `anon`, `authenticated` e `service_role` ainda possuem `EXECUTE`.
- [ ] Não há concessão inesperada para outros papéis.
- [ ] Nenhuma tabela, policy ou dado foi modificado fora do escopo declarado.

Teste funcional mínimo:

- com a flag desligada, iniciar e concluir um teste usando identidade fictícia;
- repetir a conclusão e confirmar comportamento idempotente;
- confirmar mensagem genérica em falha e ausência de PII nos logs.

Continuar somente se as assinaturas, grants e teste legado estiverem corretos.

Rollback:

- não existe arquivo de rollback versionado;
- em falha antes de novas escritas, restaurar o backup somente com aprovação;
- se já houver atividade, preferir uma migration corretiva revisada que
  restaure as definições anteriores obtidas do backup de esquema.

Risco reaberto pelo rollback: restauração incorreta pode voltar a uma definição
não versionada ou perder correções de idempotência. Depois do rollback, repetir
todas as verificações de assinatura, grants e o teste público legado.

### Etapa 2 — Sessão pública segura, ainda desligada

Arquivo:

`supabase/migrations/202607150001_public_result_sessions.sql`

Objetivo:

- criar as tabelas privadas de sessão e vínculo;
- criar expiração, revogação e integridade entre tentativa e resultado;
- criar wrappers acessíveis apenas pelo servidor.

Risco: **médio**. A migration é aditiva, mas depende do owner `postgres` com
`BYPASSRLS`, de `FORCE ROW LEVEL SECURITY` e dos RPCs legados corretos.

Validação de leitura:

- [ ] Existem `private.public_result_sessions` e
      `private.public_result_session_assessments`.
- [ ] Owner dos objetos e funções é `postgres`.
- [ ] O papel owner possui `BYPASSRLS`.
- [ ] RLS e `FORCE ROW LEVEL SECURITY` estão ativos nas duas tabelas.
- [ ] Não existem policies públicas.
- [ ] `PUBLIC`, `anon` e `authenticated` não acessam tabelas nem executam os
      cinco wrappers.
- [ ] Somente `service_role` executa os wrappers.
- [ ] Funções são `SECURITY DEFINER`, com `search_path` seguro.
- [ ] Constraints exigem digest de 32 bytes e limitam a expiração absoluta.
- [ ] A feature flag continua `false`.

Teste funcional mínimo:

- com flag desligada, repetir start e finish legados;
- em ambiente controlado antes da produção pública, testar o fluxo seguro com
  flag temporariamente ligada: ensure, start, finish, result, replay,
  concorrência, expiração, revogação e isolamento;
- desligar novamente até a etapa de ativação autorizada.

Continuar somente se o fluxo legado não mudou e os objetos privados não forem
acessíveis por papéis do navegador.

Rollback:

- não existe arquivo de rollback versionado;
- rollback operacional: manter ou restaurar
  `PUBLIC_RESULT_SESSION_ENABLED=false`;
- deixar as estruturas aditivas inativas é mais seguro do que removê-las;
- remoção estrutural exigiria migration nova, revisada e autorizada.

Risco reaberto: apagar estruturas pode invalidar cookies e vínculos, além de
eliminar evidência operacional. Após rollback operacional, confirmar que o
endpoint de leitura segura está indisponível e start/finish legados funcionam.

### Etapa 3 — Hardening de grants

Arquivo:

`supabase/migrations/202607160001_security_hardening_grants.sql`

Objetivo:

- impedir leitura anônima de `public.admins`;
- restringir a consulta de usuário Auth por e-mail a `service_role`;
- retirar de `anon` RPCs administrativos, pastorais e trigger functions;
- preservar somente os acessos necessários às telas internas e ao servidor.

Risco: **médio a alto**. Uma API server-side configurada com papel incorreto ou
uma tela interna dependente de grant excessivo pode parar de funcionar.

Validação de leitura:

- [ ] `anon` não consulta `public.admins`.
- [ ] `anon` e `authenticated` não executam
      `lookup_auth_user_id_by_email`.
- [ ] `service_role` continua executando essa função.
- [ ] `anon` não executa RPCs administrativos ou pastorais.
- [ ] `authenticated` conserva somente os RPCs internos explicitamente
      permitidos pela migration.
- [ ] Trigger functions não são executáveis diretamente por papéis do
      navegador.
- [ ] RPCs legados do Teste de Dons ainda preservam os grants temporários.
- [ ] Wrappers da sessão pública continuam exclusivos de `service_role`.

Teste funcional mínimo:

- abrir uma rota administrativa server-side com usuário autorizado;
- executar uma ação pastoral permitida com usuário autenticado;
- confirmar negação para sessão anônima;
- iniciar o Teste de Dons com a flag desligada.

Continuar somente se APIs server-side e telas internas autorizadas funcionarem
e os acessos anônimos indevidos estiverem negados.

Rollback:

- não existe arquivo de rollback versionado;
- isso é intencional: restaurar grants amplos reabriria a vulnerabilidade;
- preferir correção para frente, limitada ao grant comprovadamente necessário;
- restauração por backup exige aprovação excepcional.

Risco reaberto: qualquer rollback indiscriminado pode permitir enumeração de
usuários, leitura administrativa ou execução pastoral anônima. Após correção
ou restauração, repetir toda a matriz de grants.

### Etapa 4 — Exigir associação aceita

Arquivo:

`supabase/migrations/202607160002_require_accepted_membership.sql`

Objetivo:

- exigir associação `active`, `accepted_at` preenchido e perfil ativo nos
  helpers de autorização multi-tenant.

Risco: **alto**. Usuários com associação ativa, mas ainda não aceita, perdem
acesso imediatamente. Um owner não preparado pode causar bloqueio operacional
da igreja.

Antes de aplicar:

- [ ] Suspender emissão de convites.
- [ ] Confirmar, por contagens agregadas, associações ativas sem aceite.
- [ ] Confirmar pelo menos um owner elegível e aceito por igreja.
- [ ] Resolver cada exceção por processo administrativo aprovado.
- [ ] Não executar backfill genérico de `accepted_at`.

Validação de leitura:

- [ ] `has_active_church_membership` exige status `active`,
      `accepted_at IS NOT NULL` e perfil ativo.
- [ ] `has_church_role` aplica as mesmas condições.
- [ ] `PUBLIC` e `anon` não executam os helpers.
- [ ] `authenticated` e `service_role` conservam a execução necessária.
- [ ] Contagens agregadas de acesso correspondem ao inventário aprovado.

Teste funcional mínimo:

- associação aceita e ativa entra na igreja correta;
- associação pendente, suspensa ou sem aceite é bloqueada;
- perfil inativo é bloqueado;
- dados de outra igreja continuam inacessíveis.

Continuar diretamente para a Etapa 5. Não reabrir emissão de convites entre as
duas etapas.

Rollback:

`supabase/rollback/202607160002_require_accepted_membership_rollback.sql`

Quando usar: bloqueio material de usuários legítimos causado exclusivamente
pela nova exigência e sem correção segura dentro da janela.

Impacto: volta a considerar associação ativa mesmo sem `accepted_at`.

Risco reaberto: usuários convidados, mas não aceitos, podem recuperar acesso.
Depois do rollback, confirmar helpers e grants, medir acessos reabertos e
manter a emissão de convites suspensa até nova decisão.

### Etapa 5 — Convites individuais e atômicos

Arquivo:

`supabase/migrations/202607160003_secure_team_invitations.sql`

Objetivo:

- criar convite vinculado a uma única igreja e uma única associação;
- persistir somente digest de token de 32 bytes;
- aplicar expiração, revogação, consumo único e concorrência segura;
- remover o trigger que aceitava associações globalmente;
- permitir execução das funções somente por `service_role`.

Risco: **alto**. O fluxo depende do Supabase Auth, de redirects e templates
compatíveis. Auth e PostgreSQL não formam uma transação distribuída.

Validação de leitura:

- [ ] A tabela `public.church_team_invitations` existe.
- [ ] A FK composta liga `membership_id` e `church_id`.
- [ ] Há no máximo um convite aberto por associação.
- [ ] O banco armazena digest de 32 bytes, nunca token bruto.
- [ ] Expiração padrão é 72 horas.
- [ ] RLS e `FORCE ROW LEVEL SECURITY` estão ativos.
- [ ] Não existem policies ou grants diretos para `anon`/`authenticated`.
- [ ] Funções são `SECURITY DEFINER`, owner `postgres`,
      `search_path` seguro e execução exclusiva de `service_role`.
- [ ] O trigger global em `auth.users` não existe.
- [ ] A função legada de aceite global não é executável.
- [ ] Nenhum dado foi deduplicado automaticamente.

Teste funcional mínimo:

- usuário novo aceita exatamente uma associação e define senha quando
  necessário;
- usuário existente mantém a senha e aceita exatamente uma associação;
- associação de outra igreja não é aceita;
- replay, expirado, revogado, adulterado e associação suspensa são bloqueados;
- duas tentativas concorrentes produzem um consumo e uma auditoria;
- falha parcial reverte a operação;
- confirmação de e-mail isolada não preenche `accepted_at`;
- recuperação de senha não altera associação nem convite;
- zero candidata elegível cria pessoa, uma reutiliza e múltiplas falham de
  forma fechada;
- primeiro request server-only termina em `303` para URL limpa;
- cookie usa `HttpOnly`, `SameSite=Lax` e `Secure` em produção;
- token não aparece em HTML, JSON, logs ou URL após o primeiro request.

Continuar somente se os testes de usuário novo, usuário existente, duas
igrejas, concorrência e separação de recovery passarem. Só então reabrir
convites de forma gradual.

Rollback:

`supabase/rollback/202607160003_secure_team_invitations_rollback.sql`

Quando usar: falha grave do fluxo seguro que não possa ser corrigida para
frente durante a janela. Suspender convites antes.

Impacto:

- preserva usuários, pessoas, associações aceitas, convites e auditorias;
- remove a tabela somente se estiver vazia;
- restaura o trigger legado como contingência.

Risco reaberto: uma confirmação de e-mail pode aceitar associações pendentes de
mais de uma igreja. É um rollback de alto risco e curta duração. Depois dele,
confirmar que nenhum dado foi removido, medir associações pendentes e manter
convites suspensos até o fluxo seguro ser restaurado.

### Etapa 6 — Publicar código compatível, com a flag desligada

Objetivo:

- publicar exatamente o commit aprovado;
- usar os RPCs seguros de convites;
- manter compatibilidade dual-mode do Teste de Dons;
- preservar a recuperação de senha separada.

Risco: **alto**. Código e banco fora de sincronia podem interromper convites,
login, recuperação ou teste público.

Validação:

- [ ] Deploy foi criado do hash aprovado.
- [ ] `PUBLIC_RESULT_SESSION_ENABLED=false`.
- [ ] Nenhuma variável foi alterada além das previamente aprovadas.
- [ ] Domínio canônico aponta para o deploy correto.
- [ ] Não há erro novo nos logs sanitizados.

Teste funcional mínimo:

- login e logout;
- usuário autorizado acessa sua igreja;
- associação não aceita permanece bloqueada;
- convite de usuário novo e existente em ambiente controlado;
- recuperação de senha separada;
- cadastro, start, finish e resultado do Teste de Dons no modo legado.

Critério de aborto: qualquer regressão, deploy de hash divergente, erro de
permissão ou exposição de token/PII. Restaurar o deploy anterior e manter a
flag desligada; não alterar o banco por tentativa.

### Etapa 7 — Ativar a sessão pública segura

Alteração manual:

`PUBLIC_RESULT_SESSION_ENABLED=true`

Pré-condições:

- pepper estável e server-only já configurado;
- código dual-mode publicado;
- migration de sessão validada;
- legacy start/finish ainda disponíveis para rollback;
- rate limiting e logs sanitizados revisados;
- aprovação específica para ativação.

Risco: **alto**. Pepper divergente, cookie incorreto ou wrapper indisponível
pode impedir início, conclusão ou recuperação do resultado.

Validação funcional:

- iniciar teste novo e receber cookie seguro;
- atualizar a página sem perder progresso;
- concluir as 90 perguntas;
- recuperar resultado remoto sem parâmetros de autorização;
- repetir conclusão sem duplicar resultado;
- repetir identidade e criar nova tentativa sem duplicação indevida;
- validar sessão ausente, adulterada, expirada e revogada;
- validar que uma sessão não acessa tentativa ou resultado de outra;
- confirmar `Cache-Control: no-store` e `Vary: Cookie`;
- confirmar ausência de token, IDs, respostas e PII em URL e logs.

Critério de continuar: todos os testes passam e o período de observação
aprovado não mostra regressões. Em falha, voltar a flag para `false`, restaurar
o deploy anterior se necessário e preservar as estruturas e dados.

### Etapa 8 — Cutover final dos RPCs legados

Arquivo:

`supabase/migrations/202607150002_public_result_session_cutover.sql`

Esta é a migration de **cutover** e não pode ser antecipada.

Objetivo:

- revogar de `PUBLIC`, `anon` e `authenticated` a execução direta dos RPCs
  legados;
- conservar execução por `service_role`.

Risco: **crítico**. Se algum cliente ainda chamar o Supabase diretamente ou se
a flag estiver desligada, o Teste de Dons pode parar imediatamente.

Pré-condições cumulativas:

- [ ] Código dual-mode correto publicado.
- [ ] Flag ligada em produção.
- [ ] Fluxo seguro validado de ponta a ponta.
- [ ] Métricas sanitizadas mostram estabilidade no período aprovado.
- [ ] Nenhum cliente suportado usa RPC legado diretamente.
- [ ] Rollback do cutover revisado e responsável presente.

Validação de leitura:

- [ ] `PUBLIC`, `anon` e `authenticated` não executam os dois RPCs legados.
- [ ] `service_role` continua executando os dois RPCs.
- [ ] Wrappers seguros continuam exclusivos de `service_role`.
- [ ] Grants endurecidos das etapas anteriores continuam intactos.

Teste funcional mínimo:

- cadastro, start, 90 respostas, finish e resultado;
- repetição com a mesma identidade;
- refresh, tentativa incompleta e conclusão repetida;
- negação de chamada direta aos RPCs legados por `anon`;
- ausência de 404, erro de permissão público ou PII em logs.

Rollback:

`supabase/rollback/202607150002_public_result_session_cutover_rollback.sql`

Quando usar: o fluxo seguro falha materialmente depois do cutover e a correção
para frente não é segura dentro da janela.

Impacto: restaura `EXECUTE` dos RPCs legados para `anon` e `authenticated`,
permitindo desligar a flag e usar o caminho anterior.

Risco reaberto: retorna a superfície pública legada, inclusive tokens legados
em texto puro e acesso direto aos RPCs. Depois do rollback:

1. confirmar os grants restaurados exatamente como previsto;
2. definir a flag como `false`;
3. validar start e finish legados;
4. monitorar abuso e exposição;
5. planejar novo cutover após corrigir a causa.

## 11. Critérios globais de continuar

Continuar para a próxima etapa somente quando:

- a migration atual terminou sem erro;
- o histórico contém exatamente uma aplicação;
- todas as validações de leitura estão corretas;
- o teste funcional mínimo passou;
- nenhum segredo, token ou PII apareceu em logs;
- não existe aumento inesperado de erros;
- backup e rollback continuam disponíveis;
- executor e revisor registraram aprovação.

## 12. Critérios globais de interrupção

Interromper imediatamente se ocorrer qualquer um:

- projeto ou ambiente remoto divergente;
- backup incompleto;
- migration parcial ou já aplicada com conteúdo diferente;
- assinatura, owner, `search_path`, RLS, policy ou grant divergente;
- acesso horizontal entre igrejas;
- mais de uma associação aceita por convite;
- mais de um consumo ou auditoria em concorrência;
- associação pendente obtendo acesso;
- token, cookie, digest, e-mail, telefone, ID ou respostas em logs/URL;
- recuperação de senha aceitando associação;
- usuário existente obrigado a trocar senha pelo convite;
- fluxo público indisponível;
- flag ligada antes do código compatível;
- cutover legado antes da comprovação do fluxo seguro;
- qualquer correção improvisada não versionada.

Ao interromper:

1. suspender a etapa e ações relacionadas;
2. não executar um segundo SQL por tentativa;
3. preservar evidências sanitizadas;
4. avaliar rollback específico;
5. obter nova aprovação antes de qualquer ação.

## 13. Matriz consolidada de rollback

| Migration | Rollback versionado | Uso | Impacto e risco reaberto | Validação posterior |
|---|---|---|---|---|
| `202607150000_legacy_spiritual_gifts_rpcs.sql` | Não existe | Falha comprovada nas definições legadas | Backup ou correção para frente; risco de restaurar definição não versionada | Assinaturas, retornos, grants, start e finish |
| `202607150001_public_result_sessions.sql` | Não existe | Falha no caminho seguro antes do cutover | Manter flag falsa; não apagar estruturas por impulso | Legado funciona; wrappers permanecem inacessíveis ao navegador |
| `202607160001_security_hardening_grants.sql` | Não existe | Grant necessário removido por engano | Preferir grant mínimo por correção revisada; rollback amplo reabre vulnerabilidades | Matriz completa de anon, authenticated e service_role |
| `202607160002_require_accepted_membership.sql` | `supabase/rollback/202607160002_require_accepted_membership_rollback.sql` | Lockout legítimo sem correção imediata | Reabre acesso a associação ativa não aceita | Helpers, grants e contagens de acesso |
| `202607160003_secure_team_invitations.sql` | `supabase/rollback/202607160003_secure_team_invitations_rollback.sql` | Falha grave do convite seguro | Restaura trigger global e risco multi-igreja; preserva dados | Trigger, dados preservados, convites suspensos |
| `202607150002_public_result_session_cutover.sql` | `supabase/rollback/202607150002_public_result_session_cutover_rollback.sql` | Falha do fluxo seguro após revogação legada | Reabre RPCs públicos legados | Grants e fluxo legado com flag falsa |

## 14. Checklist final

### Banco e segurança

- [ ] Todas as seis migrations aparecem uma vez e na ordem deste runbook.
- [ ] Nenhuma migration foi editada diretamente no painel.
- [ ] Backup e exportação de esquema permanecem disponíveis.
- [ ] RLS, `FORCE ROW LEVEL SECURITY`, owners e `search_path` conferidos.
- [ ] Grants de `anon`, `authenticated` e `service_role` conferidos.
- [ ] RPCs legados indisponíveis ao navegador após o cutover.
- [ ] Wrappers seguros e funções de convite exclusivos de `service_role`.
- [ ] Trigger global de aceite de associação ausente.
- [ ] Nenhuma deduplicação ou alteração massiva de dados ocorreu.

### Aplicação e Vercel

- [ ] Deploy corresponde exatamente ao commit aprovado.
- [ ] Domínio canônico é `https://www.meuchamado.org`.
- [ ] Variáveis existem nos ambientes corretos, sem segredo público.
- [ ] Pepper é forte, estável e server-only.
- [ ] Flag foi ligada somente depois das validações.
- [ ] Versão anterior do deploy permanece identificada para reversão.

### Supabase Auth, redirects e templates

- [ ] Site URL canônica configurada.
- [ ] `/auth/callback`, `/auth/invite` e `/auth/recovery` permitidos com `www`.
- [ ] Sem curingas amplos ou origem não controlada.
- [ ] Convite usa `code` ou `token_hash`, não fragmento no navegador.
- [ ] Recovery usa rota e contexto próprios.
- [ ] Templates revisados sem PII desnecessária.
- [ ] Logs de CDN, proxy, analytics e observabilidade não capturam tokens.
- [ ] SMTP e remetente foram validados separadamente, se aplicável.

### Testes finais

- [ ] Login, logout e isolamento entre igrejas.
- [ ] Associação pendente, suspensa e perfil inativo bloqueados.
- [ ] Convite individual para usuário novo e existente.
- [ ] Replay, expiração, revogação e concorrência bloqueados.
- [ ] Recuperação altera somente a senha.
- [ ] Teste de Dons completo no fluxo seguro.
- [ ] Refresh, tentativa incompleta e conclusão repetida.
- [ ] Resultado remoto autorizado e fallback controlado.
- [ ] Nenhum token, PII ou resposta em URL, HTML, JSON ou logs.
- [ ] Métricas sanitizadas estáveis durante o período aprovado.

## 15. Encerramento da janela

A implantação só pode ser declarada concluída quando:

- todos os itens do checklist final estiverem marcados;
- não houver incidente de segurança ou regressão funcional;
- convites e Teste de Dons estiverem funcionando no domínio canônico;
- o responsável por produto autorizar a liberação gradual;
- o responsável por segurança aceitar formalmente os riscos residuais.

Registrar o resultado sem segredos ou dados pessoais. Não apagar imediatamente
backups, evidências sanitizadas ou a versão anterior do deploy. Qualquer etapa
não comprovada deve permanecer como pendência, e não como aprovação implícita.
