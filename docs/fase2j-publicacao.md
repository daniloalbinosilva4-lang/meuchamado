# Fase 2J — Plano de publicação controlada

Status: **preparado, não executado**.

Baseline preservada: `6a138b7c9a6dc718bac15909159210a72b9d9e84`.

Este documento define a publicação da funcionalidade de fotos de pessoas após o aceite local automatizado e visual. Toda ação remota, geração ou provisionamento de segredo, alteração do staging, commit, push, migration e deploy depende de uma rodada posterior com aprovação explícita.

## 1. Escopo Git

### Estado que deve ser preservado nesta preparação

- O staging já contém versões anteriores de parte da implementação.
- O working tree contém as correções finais que foram validadas.
- O staging não deve ser usado como fonte do commit no estado atual.
- Na rodada autorizada de commit, os arquivos abaixo devem ser adicionados explicitamente a partir do conteúdo final do working tree. Não usar `git add -A` nem incluir artefatos por padrão.

### Arquivos exatos do futuro commit

A proposta final para o commit abrange 29 arquivos, consolidando o código, configurações e os scripts reprodutíveis do ensaio de backup:

1. `.vercelignore`
2. `docs/fase2j-backup-restauracao.md`
3. `docs/fase2j-hmac-configuracao.md`
4. `docs/fase2j-hmac-validacao.md`
5. `docs/fase2j-preflight-remoto.md`
6. `docs/fase2j-publicacao.md`
7. `package.json`
8. `package-lock.json`
9. `src/app/api/pessoas/[id]/photo/logic.ts`
10. `src/app/api/pessoas/[id]/photo/prepare/route.ts`
11. `src/app/api/pessoas/[id]/photo/route.ts`
12. `src/app/pessoas/[id]/page.tsx`
13. `src/app/pessoas/[id]/PersonAvatar.tsx`
14. `supabase/migrations/20261001103000_setup_profile_photos_storage.sql`
15. `supabase/migrations/20261001161500_person_photo_intents.sql`
16. `supabase/migrations/20261001183000_photo_hmac.sql`
17. `tests/backup/01_export.js`
18. `tests/backup/02_validate.js`
19. `tests/backup/03_production_snapshot.js`
20. `tests/backup/assert_restore_isolation.ps1`
21. `tests/backup/fixtures.sql`
22. `tests/backup/pgpass_probe.js`
23. `tests/backup/run_production_backup.ps1`
24. `tests/backup/run_production_restore_lab.ps1`
25. `tests/backup/run_rehearsal.ps1`
26. `tests/phase2j-app-integration.mjs`
27. `tests/phase2j-hmac.sql`
28. `tests/phase2j-hmac.test.ts`
29. `tests/phase2j-profile-photo.test.ts`

`package.json` e `package-lock.json` foram auditados e depurados localmente:
- A dependência `server-only` foi mantida devido ao uso ativo em módulos críticos de autenticação.
- As dependências sem uso `ts-node` e `tsconfig-paths` foram removidas em modo offline.
- A dependência `pg` (recém-introduzida) foi mantida por ser essencial aos scripts isolados de backup.
- `sharp` e `tsx` permanecem.

A integridade do código após a limpeza das dependências foi comprovada com sucesso (`tsc --noEmit` exit code 0) e a execução final aprovou os 21 testes unitários (`tsx --test` exit code 0).

### Exclusões exatas do futuro commit

Os arquivos abaixo são evidências, saídas temporárias, testes substituídos ou pacotes de revisão e não devem entrar no commit:

- `evidencia-autorizacao-pessoas.txt`
- `test-output.txt`
- `tests/phase2j-profile-photo.test.mjs`
- `revisao-fase2j-aceite-local-20261005.zip`
- `revisao-fase2j-acl-storage-validada-20261002.zip`
- `revisao-fase2j-bloqueios-corrigidos.zip`
- `revisao-fase2j-coordenacao-persistente.zip`
- `revisao-fase2j-final-aceite-visual-20261005.zip`
- `revisao-fase2j-final-conferida.zip`
- `revisao-fase2j-fk-corrigida-validacao-local-20261002.zip`
- `revisao-fase2j-hmac-completa.zip`
- `revisao-fase2j-hmac-final-revisao.zip`
- `revisao-fase2j-hmac-testes-documentados.zip`
- `revisao-fase2j-limpeza-corrigida.zip`
- `revisao-fase2j-v2.zip`
- `revisao-fase2j-v3-completa.zip`
- `revisao-fase2j-v3.zip`
- `revisao-fase2j-v4-completa.zip`
- `revisao-fase2j-validacao-local-20261002.zip`
- `revisao-fase2j.zip`

Essas exclusões não autorizam apagar os arquivos; apenas os mantêm fora do commit de produção.

## 2. Ordem obrigatória das migrations

As migrations devem ser aplicadas em uma única janela controlada, estritamente na ordem dos timestamps:

1. `20261001103000_setup_profile_photos_storage.sql`
   - cria ou normaliza o bucket privado `profile-photos`;
   - limita tamanho a 5 MB e MIME types a JPEG, PNG e WebP;
   - instala as policies iniciais de Storage.
2. `20261001161500_person_photo_intents.sql`
   - adiciona `people_id_church_id_key UNIQUE (id, church_id)`;
   - cria o enum e `public.person_photo_intents` com FK composta;
   - concede somente `SELECT` direto a `authenticated` e mantém as escritas nas RPCs;
   - cria as RPCs de preparação, confirmação transitória e remoção;
   - substitui as policies iniciais pelas policies baseadas nos estados `pending`, `active` e `obsolete`.
3. `20261001183000_photo_hmac.sql`
   - cria ou reutiliza o schema `private` e cria `private.photo_validation_keys`;
   - mantém `PUBLIC`, `anon` e `authenticated` sem acesso às chaves;
   - exige `pgcrypto` no schema `extensions`;
   - remove a assinatura antiga de quatro parâmetros de `confirm_profile_photo`;
   - instala a assinatura final de sete parâmetros com prova HMAC-SHA256.

A segunda migration depende da primeira para o bucket e as policies de Storage. A terceira depende da tabela, do enum e das RPCs criados pela segunda. Não implantar a aplicação entre essas migrations.

A migration 2 cria a assinatura transitória de quatro parâmetros de `confirm_profile_photo` (ainda sem HMAC), mas **revoga ativamente** sua execução de `PUBLIC`, `anon` e `authenticated`. Essa restrição de ACL elimina a janela de vulnerabilidade de confirmações sem prova, dispensando a necessidade de garantia de transação única entre os arquivos. A migration 3, aplicada logo a seguir, remove a assinatura antiga definitivamente e instala a assinatura de sete parâmetros com o controle de RLS devido.

Antes de qualquer aplicação remota, `supabase migration list` e o modo dry-run devem demonstrar que somente essas três migrations estão pendentes. Se houver qualquer migration anterior ou estranha pendente, a publicação deve parar; não usar `db push` para aplicar um conjunto maior por conveniência.

## 3. Pré-condições remotas

Todas as verificações abaixo são somente de leitura e devem ocorrer em rodada posterior.

### Schema e dados

- Confirmar que `public.people.photo_url` existe no schema remoto e possui tipo compatível com `text`. Nenhuma das três migrations cria essa coluna.
- Confirmar em `public.people` as colunas `id uuid`, `church_id uuid` e `updated_at timestamptz`.
- Confirmar `public.churches(id uuid)` e `public.church_memberships` com `church_id`, `auth_user_id`, `status`, `accepted_at` e `role`.
- Confirmar que os papéis funcionais `owner`, `administrator` e `pastor` permanecem válidos no schema real.
- Confirmar que `storage.buckets`, `storage.objects`, `auth.uid()` e os roles PostgreSQL `anon`, `authenticated` e `service_role` existem.
- Confirmar que RLS está habilitado em `storage.objects`.
- Confirmar que `pgcrypto` está ausente ou instalado no schema `extensions`; uma instalação existente em outro schema exige parada e revisão.
- Confirmar que o executor aprovado possui os privilégios necessários para `ALTER TABLE`, criação de schema, tabela, tipo, extensão, functions, policies e grants.

### Colisões e aplicação parcial

- Consultar `supabase_migrations.schema_migrations` para os três timestamps.
- Consultar `pg_constraint` para `people_id_church_id_key` e constraints equivalentes em `(id, church_id)`.
- Consultar `pg_type` para `photo_intent_status` e, se existir, confirmar exatamente `pending`, `active` e `obsolete`.
- Consultar `to_regclass` e o catálogo de colunas para `public.person_photo_intents` e `private.photo_validation_keys`.
- Consultar `pg_proc` para todas as assinaturas de `prepare_profile_photo_upload`, `confirm_profile_photo`, `remove_profile_photo` e `expire_pending_photo_intents`.
- Consultar `pg_policies` para os nomes criados ou removidos pelas duas primeiras migrations.
- Se qualquer objeto existir sem a migration correspondente registrada, tratar como aplicação parcial e parar para reconciliação. Não sobrescrever nem remover objetos manualmente.

### Bucket e fotos preexistentes

- Consultar a existência e a configuração atual do bucket `profile-photos`.
- Consultar somente contagens agregadas de objetos no bucket, sem listar caminhos ou dados pessoais.
- Após confirmar a existência de `people.photo_url`, consultar somente a quantidade de pessoas com valor não nulo.
- Se houver bucket, objetos ou `photo_url` preexistentes, confirmar a correspondência com intents antes de trocar as policies. Como a policy final lê objetos por `person_photo_intents`, qualquer foto antiga sem intent pode ficar inacessível.
- Existência de fotos sem intents é condição de **NO-GO** até existir plano separado de preservação ou backfill. Não apagar nem mover essas fotos.

### Privilégios e implantação atual

- Confirmar que o schema `private` não possui grants intencionais para `anon` ou `authenticated` que seriam removidos.
- **Gate Storage DDL — GO técnico para sessão postgres com Supautils:** A sessão `postgres` com a extensão Supautils possui os privilégios delegados nativamente para manipular policies em `storage.objects`, uma vez que `policy_grants` está configurado e a role `postgres` está *allowlisted*.
- Fixar no runbook qual conexão executará as migrations. O executor real deve usar estritamente `current_user=postgres` (avaliado com GO pelo bypass Supautils) e não depender de caminhos paralelos ainda não comprovados.
- Confirmar que nenhuma aplicação publicada chama a assinatura antiga de quatro parâmetros de `confirm_profile_photo`.
- Confirmar o commit atualmente publicado na Vercel e que a aplicação antiga não expõe o fluxo novo antes do banco estar pronto.
- Confirmar a integração Git/Vercel, a branch de produção, as regras de Preview e Production e se `push` ou merge dispara deploy automático.
- Se qualquer push ou merge puder publicar o código novo, estabelecer e testar previamente uma barreira operacional que impeça esse deploy até migrations, chave HMAC e variáveis server-side estarem prontas.
- Não permitir Preview conectado ao Supabase de produção com o código novo antes da conclusão do backend. Preview só é aceitável com backend isolado e configuração própria.
- Conferir apenas a presença, nunca o valor, das variáveis de ambiente quando forem configuradas.
- Confirmar backup/PITR operacional e registrar contagens agregadas antes da janela.

## 4. Provisionamento HMAC

O provisionamento ocorrerá somente depois das três migrations e antes do deploy da aplicação.

Placeholders operacionais:

```text
PHOTO_VALIDATION_KEY_ID=<PHOTO_VALIDATION_KEY_ID_UUID>
PHOTO_VALIDATION_SECRET=<PHOTO_VALIDATION_SECRET_HEX_MIN_64>
```

Regras:

- `<PHOTO_VALIDATION_KEY_ID_UUID>` deve ser um UUID novo para o ambiente.
- `<PHOTO_VALIDATION_SECRET_HEX_MIN_64>` deve ser produzido por CSPRNG, possuir pelo menos 32 bytes, ser codificado em hexadecimal, conter pelo menos 64 caracteres e ter comprimento par.
- Produção, homologação e desenvolvimento não devem compartilhar a mesma chave.
- O segredo não deve aparecer em terminal persistido, logs, documentação, ticket, commit, ZIP ou saída de CI.
- Não reutilizar `SUPABASE_JWT_SECRET` nem outro segredo de finalidade diferente.
- O PostgreSQL decodifica `secret_key` com `decode(..., 'hex')`; o Node.js decodifica `PHOTO_VALIDATION_SECRET` com `Buffer.from(..., 'hex')`. Os valores precisam ser idênticos byte a byte.
- Inserir no banco uma linha ativa com o mesmo KID e segredo usados pelo servidor, usando somente canal administrativo aprovado.
- Validar depois do provisionamento apenas KID, `is_active`, comprimento, paridade e formato hexadecimal; nunca retornar `secret_key`.

Modelo para a execução posterior, ainda com placeholders:

```sql
INSERT INTO private.photo_validation_keys (kid, secret_key, is_active)
VALUES (
  '<PHOTO_VALIDATION_KEY_ID_UUID>'::uuid,
  '<PHOTO_VALIDATION_SECRET_HEX_MIN_64>',
  true
);
```

## 5. Configuração Vercel e sequência de publicação

Sequência autorizável:

1. Resolver a atribuição das dependências de escopo misto e revisar o diff final.
2. Atualizar o staging somente com os 17 arquivos listados, usando o conteúdo final do working tree.
3. Confirmar que o staged diff não contém arquivos excluídos nem versões antigas.
4. Criar o commit local somente após aprovação, sem fazer push ou merge enquanto o comportamento da integração Git/Vercel não estiver confirmado.
5. Executar o preflight remoto somente de leitura, incluindo a integração Git/Vercel, e obter GO explícito.
6. Se push ou merge disparar deploy, ativar e comprovar uma barreira de publicação ou manter o commit exclusivamente local até o backend estar pronto. Não confiar em intervenção manual durante um deploy já iniciado.
7. Confirmar backup/PITR, janela operacional e responsável pela recuperação.
8. Confirmar que o gate de Storage DDL está em GO e que o executor aprovado possui ownership efetivo de `storage.objects` durante toda a execução; sem isso, parar antes da primeira migration.
9. Aplicar as três migrations, na ordem, sem migrations extras pendentes.
10. Executar verificações pós-migration de ACL, RLS, owners, signatures e objetos, sem criar dados de usuário.
11. Provisionar uma chave HMAC com os placeholders substituídos somente no canal seguro da execução aprovada.
12. Configurar na Vercel, exclusivamente no ambiente **Production**, `PHOTO_VALIDATION_KEY_ID` e `PHOTO_VALIDATION_SECRET`.
13. Não usar prefixo `NEXT_PUBLIC_`; as duas variáveis são exclusivas do servidor.
14. Confirmar somente a presença das variáveis, a chave ativa correspondente no banco e a prontidão integral do backend.
15. Somente então liberar o push, merge ou deploy do commit aprovado. Se a integração Git/Vercel publicar automaticamente, essa liberação passa a ser o gatilho deliberado do deploy.
16. Executar o smoke test controlado.
17. Monitorar respostas 4xx/5xx/207, falhas do Sharp, RPC e Storage sem registrar segredo, token, conteúdo de imagem ou PII.

## 6. Compatibilidade durante a publicação

| Intervalo | Compatibilidade e decisão |
| --- | --- |
| Commit pronto, antes do backend | Manter local ou sob barreira de deploy comprovada. Push, merge ou Preview ligado ao Supabase de produção são proibidos se puderem publicar o código novo. |
| Antes das migrations | A aplicação antiga continua sendo a única ativa. Não publicar o código novo. |
| Após migration 1 | O bucket existe, mas a funcionalidade ainda não deve ser exposta. Continuar imediatamente para a migration 2. |
| Após migration 2, antes da migration 3 | A assinatura transitória sem HMAC existe, mas teve sua execução revogada para as roles públicas/autenticadas. A aplicação antiga permanece compatível por não usar o fluxo de fotos. Não interromper a sequência. |
| Após migration 3, sem chave | A RPC final exige prova HMAC e falha fechada sem chave. A aplicação antiga permanece operacional; a nova não deve ser publicada. |
| Após chave no banco, sem configuração Vercel | O banco está pronto, mas a confirmação da aplicação nova falharia por configuração ausente. Não publicar. |
| Após configuração Vercel, antes do novo deploy | O deploy antigo não usa a chave nem o fluxo. Manter até o deploy aprovado. |
| Após novo deploy | Código, assinatura RPC, KID e segredo devem estar alinhados. Prosseguir imediatamente ao smoke test. |

O ponto seguro é banco completo, chave ativa e configuração server-side pronta antes de disponibilizar o novo deploy. Não há feature flag para ocultar um backend incompleto.

## 7. Smoke test controlado

Usar usuário QA com role `owner`, `administrator` ou `pastor`, igreja QA e pessoa fictícia. Não usar membro real como primeira opção. A criação de fixture em produção, se necessária, exige aprovação específica.

1. **Upload inicial**
   - selecionar PNG, JPEG ou WebP válido e menor que 5 MB;
   - salvar, confirmar HTTP 200, imagem exibida e persistente após recarga;
   - confirmar uma intent `active`, `people.photo_url` correspondente e um objeto no bucket.
2. **Substituição**
   - enviar segunda imagem válida;
   - confirmar nova foto exibida e persistente;
   - confirmar nova intent `active`, anterior `obsolete`, novo objeto presente e objeto anterior removido.
3. **Remoção**
   - remover a foto;
   - confirmar retorno às iniciais;
   - confirmar `people.photo_url IS NULL`, intent anterior `obsolete` e objeto físico ausente.
4. **Segurança operacional**
   - executar todo o fluxo com sessão `authenticated`, nunca com `service_role` para demonstrar permissão do usuário;
   - não imprimir tokens, segredo, URL assinada completa ou conteúdo da imagem;
   - registrar status HTTP, IDs técnicos mínimos, estados e horários, sem PII.

Qualquer 207 deve ser tratado como falha parcial: preservar o vínculo válido, registrar o objeto `obsolete` pendente de limpeza e não apagar dados manualmente durante o smoke test.

## 8. Recuperação e rollback

### Evidência de recuperação disponível

A recuperação lógica seletiva PostgreSQL foi aprovada em laboratório vazio, descartável e isolado usando o backup protegido com SHA-256 `47F93823A784234E622F195AF7911975402D63B6A3031B5D7AB3E7406F7C807F`. O restore transacional validou 25/25 contagens, 25/25 owners/ACLs/RLS e as constraints, índices, triggers, policies e dependências incluídas.

Essa evidência não valida GoTrue, Storage API ou o funcionamento dos serviços gerenciados. O dump restaura metadados selecionados de `storage.objects`, mas não contém os bytes físicos das fotos. Portanto, é uma recuperação lógica seletiva, não recuperação integral nem disaster recovery completo. O rollback operacional deve preservar o backup lógico e exige proteção separada para os arquivos físicos do Storage.

### Rollback da aplicação

Se o deploy ou smoke test falhar:

1. interromper novos testes;
2. restaurar ou promover o último deploy conhecido da aplicação anterior;
3. manter as três migrations, o bucket, as fotos, `photo_url`, intents e chaves no banco;
4. não excluir fotos nem intents para simular retorno ao estado anterior;
5. corrigir configuração ou código em nova revisão e tentar novamente somente após aprovação.

A aplicação anterior não usa o fluxo novo, portanto pode operar sobre o schema aditivo. Fotos já salvas podem deixar de ser exibidas durante o rollback da aplicação, mas permanecem preservadas para a retomada.

Configuração HMAC ausente ou divergente deve falhar fechada. Corrigir a correspondência entre banco e servidor e fazer novo deploy; não apagar a intent `pending` ou seu objeto como mecanismo de rollback.

### Reversão do banco

Reversão de banco não é o rollback padrão desta fase. Ela exige análise e migration corretiva própria, revisada e aprovada.

- Não dropar o bucket `profile-photos`.
- Não excluir objetos, `person_photo_intents` ou linhas de `private.photo_validation_keys`.
- Não limpar `people.photo_url` em massa.
- Não desfazer policies ou constraints manualmente no dashboard.
- Em falha parcial de migration, parar o deploy, comparar histórico e catálogo e preparar correção aditiva/forward-fix.
- Se uma chave for comprometida, inserir nova chave, configurar e publicar o novo KID, aguardar instâncias antigas drenarem e somente então marcar a chave anterior como inativa. Não apagar a linha antiga.

## 9. Gates e bloqueios atuais

Bloqueios para execução em produção:

1. `public.people.photo_url` ainda precisa ser confirmado no schema remoto por consulta somente de leitura.
2. O estado remoto das migrations e a garantia de que somente as três migrations da Fase 2J estão pendentes ainda não foram verificados.
3. A ausência de bucket, fotos e vínculos preexistentes incompatíveis com intents ainda não foi confirmada.
4. **Storage DDL está em GO técnico:** A sessão default do executor `supabase db push --linked` foi comprovada operando com `current_user=postgres` e bypass *allowlisted* do Supautils (`policy_grants` carregado). A ferramenta administrativa testada está aprovada para a carga.
5. A recuperação lógica seletiva PostgreSQL foi aprovada, mas permanecem fora da cobertura GoTrue, Storage API, demais serviços gerenciados e os bytes físicos das fotos. A retaguarda desses componentes precisa ser definida antes da publicação.
6. **Integração Git/Vercel está em GO Técnico Parcial:** A separação de Preview/Production foi efetuada com sucesso. A barreira de publicação (`ignoreCommand`) foi salva e confirmada pelo operador no Dashboard, mas ainda não foi testada por um novo deploy. O arquivo `.env.prod.tmp` local foi analisado confirmando OIDC expirado e sua exclusão futura foi configurada (`.vercelignore`), porém o conteúdo vazado do arquivo remoto existente não pode ser comprovado. Vercel Protection (SSO) está ativo, mas não substitui a barreira de publicação. Fica mantida a exigência de aprovação explícita.
7. Owners, ACLs, RLS, extensão `pgcrypto` e colisões dos demais objetos ainda precisam do preflight remoto aplicável.
8. O staging contém versões antigas; o futuro commit deve usar o conteúdo final validado do working tree. O staging não foi modificado nesta rodada.
9. O provisionamento HMAC foi concluído com sucesso. A barreira de deploy Vercel permanece como configurada pelo operador, ainda sem teste funcional.
10. **Aplicações e Deploy Pendentes:** As três migrations originais e a migração de correção `secure_rpc_grants` foram aplicadas com sucesso (exit code 0). As verificações pós-aplicação atestam que nas três RPCs do processo o acesso é restrito (`anon=false`, `authenticated=true`, `PUBLIC=false`).
11. O commit 780d0ae empacotou as correções, pronto para deploy isolado.
12. **Provisionamento HMAC Concluído:** A chave foi injetada no banco e configurada na Vercel (Production) como Sensitive (Exit Code 0). Custódia DPAPI preservada.
13. O deploy do novo código na Vercel aguarda liberação.

## 10. Critério de GO

A publicação só recebe GO quando:

- o commit contém exatamente o escopo aprovado e o staged diff corresponde ao working tree validado;
- o preflight remoto confirma `people.photo_url`, schema, permissões e ausência de conflitos;
- o executor de migrations real do db push for confirmado operativamente usando `current_user=postgres`, acionando assim a delegação validada pelo bypass Supautils para policies em `storage.objects`;
- somente as três migrations esperadas estão pendentes;
- a integração Git/Vercel está conhecida e existe uma barreira comprovada contra deploy prematuro por push, merge ou Preview;
- fotos preexistentes estão ausentes ou possuem plano aprovado de preservação/backfill;
- o backup lógico seletivo permanece íntegro, há proteção aprovada dos bytes físicos do Storage e estão registradas as limitações de recuperação dos serviços gerenciados;
- KID e segredo ainda serão tratados exclusivamente por canal seguro;
- a sequência migrations → chave no banco → variáveis server-side → deploy → smoke test está autorizada como uma única mudança controlada.

## 11. Conclusão
- **Deployment:** 9rSdDfmcvS8aNzv4zZ1fJNBdCenF
- **Commit publicado:** b5b7152018c47912f03123160c48c19b37edfbec
- **Aceite do operador em 09/10/2026:** upload, persistência após F5, substituição e remoção aprovados.
- **Status Final:** Fase 2J concluída funcionalmente em produção.
