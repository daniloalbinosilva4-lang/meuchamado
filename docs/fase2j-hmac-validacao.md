# Fase 2J: Validação e Decodificação HMAC

A arquitetura do HMAC nas operações de troca de fotos garante a coordenação forte entre as intenções avaliadas de forma complexa (Node) e a conclusão atômica (PostgreSQL).

## Como a Prova é Gerada (Node)

O servidor Node produz a "prova de validação" codificando um payload delimitado por pipe (`|`). O conteúdo exato assinado pelo segredo deve corresponder à concatenação:

```text
v1|<kid>|<usuario>|<igreja>|<pessoa>|<arquivo>|<expected>|<expiracao_unix_sec>
```

A assinatura do Node é gerada tratando a string hexadecimal do segredo como bytes e codificando a saída em hash hexadecimal:

```javascript
import crypto from 'crypto';

// Importante: Buffer.from garante interpretação do hex como bytes diretos
const secretBytes = Buffer.from(secretHex, 'hex');

const signature = crypto
  .createHmac('sha256', secretBytes)
  .update(payload, 'utf8')
  .digest('hex');
```

## Como a Prova é Verificada (PostgreSQL)

O banco de dados reconstrói e verifica a assinatura durante a RPC protegida `confirm_profile_photo`. A mesma decodificação de base16 (`decode(secret_hex, 'hex')`) é mandatória para garantir a equivalência dos vetores criptográficos:

```sql
DECLARE
  v_payload TEXT;
  v_db_secret_hex TEXT;
  v_computed_hmac TEXT;
BEGIN
  -- Reconstrução estrita do payload (sem coalescer para NULL strings preenchidas,
  -- convertendo expected = NULL para string vazia)
  v_payload := format('v1|%s|%s|%s|%s|%s|%s|%s',
    p_proof_kid, v_requesting_user_id, p_church_id, p_person_id,
    p_file_path, COALESCE(p_expected_photo, ''), p_proof_exp
  );

  -- Busca o segredo pela kid
  SELECT secret_key INTO v_db_secret_hex
  FROM private.photo_validation_keys
  WHERE kid = p_proof_kid AND is_active = true;

  -- Geração do hash usando a extensão pgcrypto
  v_computed_hmac := encode(
    hmac(
      convert_to(v_payload, 'utf8'),
      decode(v_db_secret_hex, 'hex'), -- decodifica hex para raw bytes
      'sha256'
    ),
    'hex'
  );

  -- Comparação estrita
  IF v_computed_hmac <> p_proof_signature THEN
    RAISE EXCEPTION 'Prova de validação adulterada ou inválida.';
  END IF;
END;
```

## Proteções Aplicadas e Erros Conhecidos

1. **Decodificação de String como Hex**: Sem o `Buffer.from(secret, 'hex')` ou o `decode(..., 'hex')`, os motores criptográficos de cada lado consideram o valor dos caracteres UTF-8 e corrompem a compatibilidade da validação cruzada.
2. **Caminhos Omissos e Vulnerabilidades de Substring**: Não é usado operador `LIKE`. As checagens validam a totalidade estrutural dos caminhos em Node e SQL, evitando elevações de privilégio de pastas que compartilhem parte de um UUID.
3. **Ponteiros Nulos (Expected)**: Um arquivo original inexistente é convertido logicamente para uma string vazia durante a assinatura, mantendo rastreabilidade inequívoca e impedindo mutações arbitrárias.

## Resultados anteriormente reportados

Antes da tentativa real documentada abaixo, estavam reportadas as seguintes checagens:

- **Execuções Node.js Mocks**: `tests/phase2j-profile-photo.test.ts` valida os comportamentos lógicos de endpoints, controle de estados de intenções e mock de RLS/SQL (15/15 testes passando, sem banco real). Exit code: 0.
- **Testes Unitários Node.js HMAC**: `tests/phase2j-hmac.test.ts` assegura que os payloads Node.js e erros criptográficos são reportados conforme especificado (6/6 testes passando). Exit code: 0.
- **Estado anterior de SQL/RLS e Storage**: o banco PostgreSQL, as validações exatas de RLS e as operações reais de Storage ainda não haviam sido executados.
- **Limitação pendente**: a garantia de funcionamento completo depende da aplicação íntegra das migrations, da execução de `tests/phase2j-hmac.sql` e da verificação das sub-rotinas integradas de Storage em ambiente isolado ou de _staging_.

## Validação real em Supabase local isolado — 2026-10-02

### Ambiente e preservação

- HEAD conferido: `6a138b7c9a6dc718bac15909159210a72b9d9e84`.
- O estado local preexistente foi preservado; nenhum arquivo foi restaurado ou descartado.
- Docker Engine `29.6.1` operacional.
- Antes da tentativa não havia containers, volumes ou redes de uma execução anterior.
- Laboratório descartável inicializado fora do repositório em `C:\Users\danilo.albino.GIGAMAIS\AppData\Local\Temp\meu-chamado-phase2j-20261002-01`.
- Identificador exclusivo: `meu-chamado-phase2j-20261002-01`.
- Portas exclusivas reservadas: API `55321`, PostgreSQL `55322`, shadow `55320`, Studio `55323`, SMTP `55324`, analytics `55327`, pooler `55329` e inspector `55883`.
- O baseline sanitizado e as 13 migrations do projeto foram copiados para o laboratório. Foram comparados 14 pares por SHA-256, sem divergências.

### Comandos e resultados

Nenhum comando abaixo contém credencial, token ou chave.

| Comando | Resultado resumido | Exit code |
| --- | --- | ---: |
| `git rev-parse HEAD` | HEAD esperado confirmado | 0 |
| `git status --short` | alterações locais da Fase 2J preservadas | 0 |
| `docker info` | engine operacional, Server Version 29.6.1 | 0 |
| `docker ps -a` | nenhum container preexistente | 0 |
| `docker volume ls` | nenhum volume preexistente | 0 |
| `docker network ls` | somente redes padrão do Docker | 0 |
| `supabase --version` | CLI 2.109.1 | 0 |
| `supabase init --workdir <laboratório> --yes` | projeto local isolado inicializado | 0 |
| verificação das portas exclusivas | nenhuma porta reservada em uso | 0 |
| cópia de baseline e migrations + comparação SHA-256 | 14/14 cópias idênticas às origens | 0 |
| `supabase start --workdir <laboratório> --exclude analytics,edge-runtime,imgproxy,inbucket,meta,realtime,studio,vector --yes` | migrations interrompidas no primeiro erro | 1 |
| inventário Docker após a falha | nenhum container, volume ou rede do laboratório permaneceu | 0 |
| busca versionada por chave `UNIQUE` compatível em `people` | nenhuma constraint `(id, church_id)` ou `(church_id, id)` encontrada | 0 |

A CLI avisou que `analytics`, `inbucket` e `meta` não eram nomes válidos para `--exclude` nessa versão. Isso não causou a falha: o PostgreSQL iniciou, o baseline foi aplicado e a execução avançou sequencialmente até a migration de intents.

### Resultado da aplicação do schema real

O baseline e as migrations até `20261001103000_setup_profile_photos_storage.sql` foram aplicados. A migration `20261001161500_person_photo_intents.sql` falhou na criação de `public.person_photo_intents`, antes de `20261001183000_photo_hmac.sql`.

Erro real, SQLSTATE `42830`:

```text
ERROR: there is no unique constraint matching given keys for referenced table "people"
```

A causa é a FK composta:

```text
(person_id, church_id) -> public.people(id, church_id)
```

O baseline possui somente `people_pkey PRIMARY KEY (id)` e não possui `UNIQUE (id, church_id)`. Nenhuma migration versionada anterior cria essa chave candidata. Portanto, a FK composta não pode ser criada pelo PostgreSQL.

### Cobertura efetivamente executada

- Aplicação completa do schema/migrations: **falhou antes da migration HMAC**.
- `tests/phase2j-hmac.sql`: **não executado**, pois a pré-condição de schema íntegro não foi alcançada.
- Permissões de `private.photo_validation_keys`: **não executadas**.
- Assinatura antiga/nova da RPC, prova ausente/inválida, papéis/igreja, confirmação/retry e regra de `obsolete`: **não executados em PostgreSQL real**.
- Policies por SQL direto em `storage.objects`: **não executadas**.
- Operações reais pela API Storage: **não executadas**.

Nenhuma cobertura SQL/RLS/Storage deve ser inferida desta tentativa além da reprodução do erro de integridade referencial.

### Diagnóstico e proposta para revisão

O bloqueio está na migration de produção, não nas fixtures nem nas asserções do teste. Para preservar a garantia declarativa de tenant da FK composta, a correção mínima proposta é adicionar, antes da criação de `person_photo_intents`, uma constraint versionada e deterministicamente nomeada `UNIQUE (id, church_id)` em `public.people`. Como `id` já é chave primária, isso não altera a cardinalidade lógica; apenas fornece a chave candidata exigida pela FK composta. A alteração não foi aplicada naquela tentativa; foi aprovada e aplicada localmente na retomada documentada abaixo.

### Empacotamento da evidência

| Comando | Resultado resumido | Exit code |
| --- | --- | ---: |
| criação de ZIP com os mesmos 15 caminhos do pacote de referência | 15 arquivos empacotados | 0 |
| extração do ZIP em diretório temporário e comparação SHA-256 | 15/15 arquivos idênticos às origens; zero ausentes e zero divergências | 0 |

## Retomada após correção da FK — 2026-10-02

### Alterações autorizadas

- Confirmada a ausência de constraint equivalente em `public.people`.
- Adicionada à migration `20261001161500_person_photo_intents.sql`, antes da criação de `person_photo_intents`, a constraint `people_id_church_id_key UNIQUE (id, church_id)`.
- A FK composta `(person_id, church_id) -> public.people(id, church_id)` foi preservada integralmente.
- Após erro comprovado de fixture, `tests/phase2j-hmac.sql` foi alinhado ao schema real: `churches.slug` foi removido do INSERT e `people.first_name` foi substituído por `people.full_name`.
- Baseline, dados versionados, RLS e lógica da aplicação não foram alterados.

### Novo laboratório isolado

- Identificador: `meu-chamado-phase2j-20261002-02`.
- Portas exclusivas: API `56321`, PostgreSQL `56322`, shadow `56320`, Studio `56323`, SMTP `56324`, analytics `56327`, pooler `56329` e inspector `56883`.
- Antes da criação havia zero containers e zero volumes Docker preexistentes; somente as redes padrão estavam presentes.
- Foram usados apenas nomes de exclusão válidos para a CLI 2.109.1: `edge-runtime`, `imgproxy`, `logflare`, `mailpit`, `postgres-meta`, `realtime`, `studio`, `supavisor` e `vector`.
- Auth, Kong, PostgREST, PostgreSQL e Storage API permaneceram ativos para a validação.
- O baseline e as 13 migrations foram copiados para o laboratório; os 14 arquivos coincidiram com as origens por SHA-256.

### Comandos e resultados da retomada

As saídas sensíveis da CLI não são registradas.

| Comando | Resultado resumido | Exit code |
| --- | --- | ---: |
| `git rev-parse HEAD` | `6a138b7c9a6dc718bac15909159210a72b9d9e84` confirmado | 0 |
| `git status --short` | alterações preexistentes preservadas | 0 |
| busca por constraint equivalente em `people` | nenhuma encontrada | 0 |
| inventário Docker inicial | zero containers e volumes; redes padrão apenas | 0 |
| `supabase init --workdir <laboratório-02> --yes` | laboratório exclusivo inicializado | 0 |
| verificação de portas, cópia e hashes | portas livres; 14/14 arquivos idênticos | 0 |
| `supabase start --workdir <laboratório-02> --exclude <serviços-válidos> --yes` | baseline e todas as migrations aplicados; serviços saudáveis | 0 |
| primeira execução de `tests/phase2j-hmac.sql` com `ON_ERROR_STOP=1` | fixture inválida: coluna `churches.slug` inexistente | 3 |
| consulta ao schema real de `churches`, `people` e `church_memberships` | confirmou `churches.name` e `people.full_name` | 0 |
| segunda execução de `tests/phase2j-hmac.sql` com `ON_ERROR_STOP=1` | bloqueada por `permission denied for table person_photo_intents` | 3 |
| consulta de ACLs com `has_table_privilege` e `role_table_grants` | ausência de SELECT e presença de privilégios não CRUD confirmadas | 0 |

### Cobertura efetivamente alcançada

- Todas as migrations foram aplicadas com sucesso, inclusive `20261001183000_photo_hmac.sql`.
- O vetor HMAC fixo e as rejeições para prova ausente/nula, chave desconhecida/inativa, expiração inválida, usuário/igreja/pessoa/expected/path adulterados, expected vazio e intenção `obsolete` executaram sem erro inesperado antes do bloqueio de ACL.
- Confirmação válida, retry e as verificações finais de estado **não foram alcançados**.
- Acesso às chaves privadas, assinatura antiga, matriz completa de autorização/RLS e policies de `storage.objects` **não foram concluídos**.
- Operações reais pela API Storage **não foram executadas**.

### Novo bloqueio de produção

A migration cria policy SELECT para `authenticated` em `public.person_photo_intents`, mas não concede `SELECT` na tabela. O código da aplicação também consulta diretamente o status da intent antes da limpeza do Storage. No laboratório:

- `authenticated`: sem `SELECT/INSERT/UPDATE/DELETE`, mas com `TRUNCATE/TRIGGER/REFERENCES`;
- `anon`: sem `SELECT`, mas com `TRUNCATE/TRIGGER/REFERENCES`;
- a leitura autenticada falhou antes da confirmação válida.

RLS não concede acesso por si só e não protege `TRUNCATE`. Portanto, o problema bloqueia tanto o teste quanto o fluxo real e mantém privilégios desnecessários.

Correção mínima proposta naquela tentativa, posteriormente aprovada e aplicada na validação seguinte:

```sql
REVOKE ALL ON TABLE public.person_photo_intents
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.person_photo_intents
TO authenticated;
```

As escritas continuam exclusivamente pelas RPCs `SECURITY DEFINER`; não é necessário conceder `INSERT`, `UPDATE` ou `DELETE` a `authenticated`.

### Encerramento da retomada

| Comando | Resultado resumido | Exit code |
| --- | --- | ---: |
| `git diff --check` | nenhuma falha | 0 |
| criação do ZIP atualizado | 15 arquivos empacotados | 0 |
| extração e comparação SHA-256 do ZIP | 15/15 arquivos iguais às origens; zero divergências | 0 |
| `supabase stop --workdir <laboratório-02> --no-backup` | laboratório encerrado | 0 |
| inventário Docker após o stop | zero containers, volumes e redes do laboratório | 0 |
| remoção da pasta temporária validada `<laboratório-02>` | pasta exclusiva removida | 0 |

Nenhum SQL remoto, `db push`, commit, push ou deploy foi executado. A validação foi interrompida no novo bloqueio de privilégios e não libera produção.

## Retomada após correção da ACL — 2026-10-02

### Alteração autorizada

Após a criação de `public.person_photo_intents`, a migration passou a:

```sql
REVOKE ALL ON TABLE public.person_photo_intents
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.person_photo_intents
TO authenticated;
```

Nenhuma escrita direta foi concedida. FK composta, RLS, locks, HMAC, RPCs e lógica da aplicação foram preservados.

### Laboratório isolado

- Identificador: `meu-chamado-phase2j-20261002-03`.
- Portas exclusivas: API `57321`, PostgreSQL `57322`, shadow `57320`, Studio `57323`, SMTP `57324`, analytics `57327`, pooler `57329` e inspector `57883`.
- Antes da criação havia zero containers e zero volumes Docker; somente as redes padrão estavam presentes.
- Baseline e 13 migrations copiados: 14/14 hashes SHA-256 iguais às origens.
- Todas as migrations aplicadas com sucesso.
- Auth, Kong, PostgREST, PostgreSQL e Storage API foram mantidos para os testes; os demais serviços foram excluídos usando nomes válidos da CLI 2.109.1.

### Comandos e exit codes

Saídas sensíveis foram mantidas em memória e não são registradas.

| Comando ou etapa | Resultado resumido | Exit code |
| --- | --- | ---: |
| `git rev-parse HEAD` | HEAD esperado confirmado | 0 |
| `git status --short` | alterações existentes preservadas | 0 |
| busca pela ACL aprovada antes da alteração | ACL ainda ausente | 0 |
| `docker info`, `docker ps -a`, `docker volume ls`, `docker network ls` | engine operacional; nenhum ambiente preexistente | 0 |
| `supabase init --workdir <laboratório-03> --yes` | laboratório inicializado | 0 |
| verificação de portas, cópia e comparação de hashes | portas livres; 14/14 arquivos iguais | 0 |
| `supabase start --workdir <laboratório-03> --exclude <serviços-válidos> --yes` | todas as migrations e serviços necessários iniciados | 0 |
| `tests/phase2j-hmac.sql` com `ON_ERROR_STOP=1` | confirmação válida, estado, retry e rollback concluídos | 0 |
| consulta de schema, grants e policies de `storage.objects` | estrutura real inventariada | 0 |
| matriz SQL, tentativa 1 | role temporária `member` incompatível com o CHECK real | 3 |
| consulta do CHECK de `church_memberships.role` | `viewer` confirmado como papel não administrativo válido | 0 |
| matriz SQL, tentativa 2 | asserção temporária esperava erro em UPDATE filtrado pela RLS | 3 |
| consulta inicial de `storage.protect_delete` com assinatura incorreta | erro de sintaxe do comando diagnóstico | 1 |
| consulta corrigida de `storage.protect_delete()` | confirmou exigência da API Storage, SQLSTATE `42501` | 0 |
| matriz SQL, tentativa 3 | DELETE SQL direto bloqueado pelo trigger interno antes da asserção | 3 |
| matriz SQL final com `ON_ERROR_STOP=1` | ACL, RLS, autorização e policies SQL aprovadas | 0 |
| leitura em memória de `supabase status -o json` | URL e credencial local disponíveis, sem impressão dos valores | 0 |
| primeira tentativa do harness da API | aviso da CLI tratado pelo PowerShell como erro antes de Auth ou Storage | 1 |
| harness temporário corrigido de Auth/RPC/Storage API | todos os cenários concluídos | 0 |

As três correções da matriz/harness foram exclusivamente de fixture ou asserção temporária: `viewer` no lugar de `member`, `ROW_COUNT = 0` para UPDATE filtrado pela RLS e separação do DELETE SQL bloqueado pelo trigger interno do teste real via API.

### Cobertura PostgreSQL, ACL e RLS

- `authenticated` possui somente `SELECT` em `public.person_photo_intents`.
- `PUBLIC` e `anon` não possuem privilégios na tabela.
- `INSERT`, `UPDATE`, `DELETE` e `TRUNCATE` diretos por `authenticated` foram negados e não alteraram estado.
- O SELECT autenticado exibiu somente intents da igreja vinculada; nenhuma intent da outra igreja ficou visível.
- `anon` e `authenticated` não possuem `USAGE` no schema `private` nem `SELECT` em `private.photo_validation_keys`; tentativas reais de leitura foram negadas.
- A assinatura antiga `confirm_profile_photo(uuid, uuid, text, text)` não existe; a assinatura HMAC de sete argumentos existe.
- Usuário de outra igreja e papel `viewer` foram rejeitados pela RPC mesmo com HMAC estruturalmente válido.
- Intent `obsolete` com HMAC válido não foi reativada e a foto vigente permaneceu inalterada.
- `tests/phase2j-hmac.sql` confirmou sucesso, `active`, `people.photo_url`, retry idempotente e rollback.

### Policies avaliadas por SQL

- INSERT em `storage.objects` foi aceito somente para path com intent `pending` autorizado.
- INSERT sem intent, cross-tenant ou para intent `obsolete` foi rejeitado.
- UPDATE sem policy afetou zero linhas.
- SELECT em `storage.objects` respeitou isolamento por igreja e status.
- DELETE SQL direto não é uma forma válida de testar a policy: `storage.protect_delete()` bloqueia a operação e exige a API Storage.

### Operações reais pela API Storage

Foi criada uma sessão Auth local `authenticated`; nenhuma operação de usuário usou `service_role`.

| Operação | HTTP | Efeito comprovado |
| --- | ---: | --- |
| upload com intent `pending` autorizado, arquivo 1 | 200 | objeto criado |
| upload com intent `pending` autorizado, arquivo 2 | 200 | objeto criado |
| upload sem intent | 400 | objeto não criado |
| upload cross-tenant com intent de outra igreja | 400 | objeto não criado |
| atualização de objeto existente | 400 | objeto permaneceu inalterado/existente |
| DELETE de objeto `pending` | 200 | no-op; objeto permaneceu listado |
| DELETE de objeto `active` | 200 | no-op; objeto permaneceu listado |
| DELETE após marcar a intent `obsolete` | 200 | objeto deixou de existir na listagem |

Os códigos HTTP `200` dos DELETEs pending/active não significaram autorização: a API retornou sem remover linhas. A verificação de existência posterior comprovou que somente `obsolete` foi efetivamente excluído.

As mudanças de status usadas especificamente para exercitar as policies da API foram fixtures feitas por `postgres`; a autorização do usuário foi demonstrada exclusivamente com a sessão `authenticated`. As transições funcionais e a proteção `obsolete -> active` foram validadas separadamente pelas RPCs HMAC.

### Encerramento do laboratório ACL/Storage

| Comando | Resultado resumido | Exit code |
| --- | --- | ---: |
| `git diff --check` | nenhuma falha | 0 |
| `supabase stop --workdir <laboratório-03> --no-backup` | stack exclusivo encerrado | 0 |
| inventário Docker após o stop | zero containers, volumes e redes do laboratório | 0 |
| remoção validada da pasta temporária `<laboratório-03>` | pasta e scripts temporários removidos | 0 |

### Pendências e limites

- Nenhuma migration ou operação foi executada no Supabase remoto.
- Nenhum `db push`, commit, push ou deploy foi executado.
- Esta rodada não repetiu testes Node, TypeScript, lint ou build; os números anteriormente reportados continuam identificados como mocks/checagens anteriores e não são inferidos a partir destes testes reais.
- A validação local de SQL, ACL, RLS, RPC HMAC e API Storage foi concluída, mas não constitui liberação de produção.

## Aceite final da aplicação local — 2026-10-05

### Laboratório e isolamento

- Laboratório exclusivo: `.phase2j-final-lab-20261002`.
- Portas exclusivas: API `59321`, PostgreSQL `59322`, shadow `59320`, Studio `59323`, SMTP `59324`, analytics `59327`, pooler `59329` e inspector `59883`.
- O inventário inicial confirmou zero containers e zero volumes Docker preexistentes; somente as redes padrão existiam.
- Baseline e 13 migrations foram copiados para o laboratório. Os 14 arquivos coincidiram com suas origens por SHA-256.
- Todas as migrations foram aplicadas com sucesso pela CLI Supabase 2.109.1.
- A aplicação foi iniciada com variáveis de ambiente exclusivas do processo filho. Nenhum `.env` do projeto foi criado, sobrescrito ou alterado.
- Foi provisionada uma chave HMAC local aleatória de 32 bytes, codificada em 64 caracteres hexadecimais. O valor ficou somente no arquivo temporário do laboratório.
- A fixture continha apenas usuário, igreja, membership e pessoa QA descartáveis.

O script reprodutível `tests/phase2j-app-integration.mjs` exige um arquivo de configuração temporário informado por `PHASE2J_LOCAL_SETTINGS_FILE`, o nome do container local em `PHASE2J_DB_CONTAINER` e recusa URLs que não sejam `localhost` ou `127.0.0.1`. Ele não contém credenciais.

### Fluxo real automatizado pela aplicação

O teste usou sessão Auth `authenticated`, chamou as rotas Next.js reais, fez upload pela API Storage e verificou estado e existência física diretamente no PostgreSQL local somente para as asserções finais.

| Cenário | Resultado |
| --- | --- |
| preparar intenção e fazer upload PNG | aprovado |
| confirmar pela API Next.js | aprovado; download, decodificação Sharp, HMAC e RPC executados |
| estado após confirmação | intent `active`, `people.photo_url` atualizado e objeto presente |
| retry da mesma confirmação | aprovado e idempotente |
| URL assinada e download da imagem | HTTP 200, `image/png` e conteúdo não vazio |
| página da pessoa após vínculo | HTTP 200, pessoa e dados da foto presentes no HTML |
| substituir foto | aprovado; nova intent `active` e antiga `obsolete` |
| limpeza da foto anterior | objeto antigo ausente de `storage.objects` |
| imagem truncada | HTTP 400; `photo_url` preservado e intent truncada permaneceu `pending` |
| remover foto | aprovado; ponteiro `NULL`, intent `obsolete` e objeto fisicamente ausente |
| HMAC ausente no servidor | HTTP 500; ponteiro permaneceu `NULL` e intent permaneceu `pending` |

O fluxo aprovado comprova a integração HTTP/Storage/Sharp/HMAC/RPC. Ele não substitui observação visual em navegador.

### Verificação visual

O aceite foi concluído em navegador real contra um segundo laboratório exclusivamente local, identificado como `phase2j-visual-lab-20261005`, com a aplicação na porta `3106` e o Supabase nas portas exclusivas `60320` a `60329`. O estado do laboratório foi preservado após uma desconexão do controle do navegador; antes de retomar, foi confirmado que nenhuma ação **Salvar** havia sido concluída (`photo_url` nulo, zero intents, zero objetos e zero POSTs da rota de foto).

Resultados visuais:

- selecionar a primeira imagem exibiu o preview e os botões **Salvar** e **Cancelar**;
- **Cancelar** restaurou as iniciais `PF`;
- **Salvar** exibiu a primeira foto no avatar;
- recarregar a página manteve a primeira foto;
- substituir exibiu o preview da segunda imagem e, após salvar, atualizou o avatar para a nova foto;
- remover restaurou visualmente as iniciais `PF`.

Resultados de rede e estado, registrados separadamente da observação visual:

- **Cancelar**: zero chamadas de preparação, upload ou confirmação; zero intents e zero objetos no Storage;
- primeiro salvamento: uma preparação HTTP 200, uma confirmação HTTP 200, um upload HTTP 200, uma intent `active` e um objeto no Storage;
- substituição: totais acumulados de duas preparações, duas confirmações e dois uploads HTTP 200; uma intent `active`, uma `obsolete` e somente o objeto novo no Storage;
- remoção: DELETE da rota de foto HTTP 200; duas exclusões Storage 2xx acumuladas (limpeza da foto substituída e remoção final); `people.photo_url` nulo, duas intents `obsolete` e zero objetos remanescentes.

As evidências acima foram obtidas por interação visível e requisições reais no laboratório local; inspeção de código ou HTML não foi usada como substituto do aceite visual.

### Comandos, resultados e exit codes

| Comando ou etapa | Resultado resumido | Exit code |
| --- | --- | ---: |
| `docker info` e inventário Docker | engine ativa; nenhum recurso preexistente a preservar | 0 |
| `supabase init --workdir <laboratório-final>` | configuração isolada criada | 0 |
| cópia e comparação SHA-256 | 14/14 arquivos iguais | 0 |
| `supabase start --workdir <laboratório-final> --exclude <serviços>` | baseline e todas as migrations aplicados | 0 |
| provisionamento de Auth/QA/HMAC local | fixture descartável e chave de 32 bytes criadas | 0 |
| primeira tentativa do fluxo completo | `PGRST303: JWT issued at future`; nenhuma intent criada | 1 |
| repetição após a janela de relógio local | fluxo completo aprovado | 0 |
| primeira instância sem HMAC na porta alternativa | rota dinâmica retornou 404 antes da lógica | 1 |
| reinício sem HMAC na porta validada, tentativa imediata | `PGRST303`; nenhuma intent criada | 1 |
| repetição sem HMAC após a janela de relógio | falha fechada aprovada | 0 |
| `npx tsc --noEmit` | aprovado | 0 |
| `npm run lint` | aprovado | 0 |
| `npm run build` | aprovado; 17 páginas estáticas e rotas dinâmicas geradas | 0 |
| `npx tsx --test tests/phase2j-profile-photo.test.ts` | 15/15 aprovados | 0 |
| `npx tsx --test tests/phase2j-hmac.test.ts` | 6/6 aprovados | 0 |

A primeira execução dos testes no sandbox foi bloqueada por `spawn EPERM`; as execuções válidas acima foram repetidas localmente fora do sandbox, sem instalação e sem rede.

### Limites e confidencialidade

- Nenhuma migration, SQL ou operação Storage foi executada em ambiente remoto.
- Nenhum `db push`, commit, push ou deploy foi executado.
- Nenhum valor de HMAC, senha, token ou credencial foi incluído neste documento, no script de integração ou no ZIP.
- A CLI exibiu credenciais descartáveis do laboratório em sua saída inicial antes da filtragem; os valores não foram copiados para artefatos e deixam de ser utilizáveis com a remoção integral do laboratório.
- Durante a recuperação do navegador, credenciais descartáveis da fixture ficaram visíveis somente na saída diagnóstica da sessão; os valores não foram copiados para documentação ou artefatos e deixam de ser utilizáveis com a remoção integral do laboratório.
- A cobertura automatizada e o aceite visual local estão aprovados. A Fase 2J continua sem liberação para produção.

### Artefato e encerramento final

| Etapa | Resultado | Exit code |
| --- | --- | ---: |
| aceite visual no navegador contra `phase2j-visual-lab-20261005` | preview, cancelar, salvar, recarregar, substituir e remover aprovados | 0 |
| encerramento da aplicação visual na porta `3106` | árvore iniciada por `run-app.ps1` encerrada; zero listeners remanescentes | 0 |
| `supabase stop --workdir <laboratório-visual> --no-backup` | stack exclusiva encerrada | 0 |
| inventário final do laboratório visual | zero containers, volumes e redes | 0 |
| remoção da pasta do laboratório visual | concluída; segredos, logs e fixtures descartáveis removidos | 0 |
| `git diff --check` após código e documentação | nenhuma falha; somente avisos LF/CRLF | 0 |
| criação, extração e comparação do ZIP | 16/16 hashes individuais iguais; zero ausentes e zero extras | 0 |
| primeira tentativa de `supabase stop --no-backup` | Docker Engine estava externamente encerrado; nenhum recurso foi removido nessa tentativa | 1 |
| reinício do Docker Engine para limpeza | engine saudável | 0 |
| `supabase stop --workdir <laboratório-final> --no-backup` | stack exclusivo encerrado | 0 |
| inventário após o stop | zero containers, volumes e redes do laboratório | 0 |
| remoção da pasta temporária validada | concluída; credenciais e fixtures locais removidas | 0 |

O ZIP final é regenerado após esta atualização documental e validado novamente antes do relatório. O hash global e o tamanho são informados no relatório externo para evitar autorreferência do arquivo incluído no próprio ZIP.
