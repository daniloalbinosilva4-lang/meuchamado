# Fase 2J — Backup e Restore Seletivo em Laboratório

Este documento define o procedimento validado empiricamente para gerar um dump lógico consistente e restaurar um subconjunto definido em laboratório isolado. Nenhuma exportação de dados reais ocorreu. O ensaio usou apenas dados sintéticos (`auth.users`, `public.churches`, `public.people`, `public.church_memberships`). O restore descrito aqui é **seletivo** e não constitui recuperação integral do projeto Supabase.

## 1. Fundamentação e Versões Comprovadas (Exit Code 0)

* **Ferramentas validadas:** `pg_dump` e `pg_restore` 17.11 (`Debian 17.11-1.pgdg13+2`).
* **Imagem validada:** `postgres:17`, ID `sha256:ae69c452f483507a6b99fb654cf93aad7fe156ffd2c56247707eef4e36d3c12b`.
* **Regra de execução:** usar a imagem local pelo ID, com `--pull=never`, e registrar novamente `pg_dump --version` no manifesto do backup real.

## 2. Destino Seguro e Verificações

* O destino aprovado é `C:\MeuChamado-Backups`, fora do repositório, em volume protegido por BitLocker e ACL NTFS restrita ao operador.
* Credenciais ficam em volume Docker efêmero, com `pgpass` em modo `0600` e montagem somente leitura nos clientes. Não usar `PGPASSWORD`, URL com senha ou segredo em argumento de processo.
* O restore deve usar exclusivamente rede Docker `--internal`. A prova obrigatória é feita por `docker inspect` em todos os serviços e jobs; `curl` é apenas diagnóstico adicional e não comprova sozinho o isolamento.

## 3. Cobertura Seletiva e Colisão de Schemas

Para restaurar o subconjunto lógico aprovado num laboratório Supabase, não basta filtrar uma tabela isolada. A baseline cria implicitamente _schemas_ gerenciados: `_realtime`, `auth`, `graphql`, `graphql_public`, `pgbouncer`, `realtime`, `storage`, `supabase_functions`, `supabase_migrations`, `vault`, `extensions` e `net`.

Desta forma, o plano dita o restauro seletivo sob duas regras rígidas:
1. Nenhum `CREATE SCHEMA` vindo do dump deve ser executado no destino; os _schemas_ devem existir por força da baseline instalada no laboratório.
2. O filtro deve reordenar os pacotes de `TABLE DATA`, inserindo pais (`auth.users`, `public.churches`, `public.people`) ANTES dos filhos (ex: `public.church_memberships`), para não corromper restrições de FK sob *single-transaction*.

## 4. O Snapshot Consistente e Contagens Simultâneas

A manutenção do _snapshot_ aberto é obrigatória para que o dump e as contagens enxerguem o mesmo estado. Para produção, usar exclusivamente `tests/backup/03_production_snapshot.js`. O coordenador não lê fixtures, rejeita `PGPASSWORD`, autentica via `PGPASSFILE`, abre `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`, confirma as duas propriedades da transação, exporta o snapshot, mantém a sessão aberta durante o `pg_dump` e coleta as contagens antes do `ROLLBACK`.

`tests/backup/01_export.js` permanece restrito ao ensaio sintético e não deve ser apontado para produção.

## 5. Procedimento de Restore Seletivo

O arquivo `prod_snapshot.backup` é um dump lógico completo da base selecionada na conexão. A lista aplicada no laboratório, porém, é deliberadamente seletiva:

1. DDL e dados de `public`, `private` e `backup`, exceto entradas de criação dos próprios schemas, extensões e objetos pertencentes a extensões.
2. Somente `TABLE DATA` de `auth.users`, `storage.buckets` e `storage.objects` nos schemas gerenciados.
3. Owners e ACLs somente de objetos selecionados em `public`, `private` e `backup`, numa segunda passagem; roles precisam existir previamente na baseline.
4. Ordem de dados: `auth.users`, `public.user_profiles`, `public.churches`, `public.people` e depois as demais tabelas selecionadas, respeitando FKs.
5. Cada chamada de `pg_restore` usa `--single-transaction`; a passagem principal usa também `--no-owner --no-acl`.

Este restore exclui dados das demais tabelas de `auth` e `storage`, todos os demais schemas gerenciados, roles globais, tablespaces, configuração do projeto Supabase, variáveis, serviços externos e os bytes físicos dos objetos do Storage. `storage.objects` restaura metadados, não os arquivos do bucket. Portanto, ele serve para validação lógica e recuperação seletiva, não para recuperação integral nem para disaster recovery completo.

## 6. Validação RLS Positiva e Negativa (Comprovada)

No laboratório restaurado, submetemos a prova de fogo de Row Level Security com dados sintéticos. O teste confirmou as defesas da aplicação sem depender do console local:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
-- Informação sensível transacionada via JSON para correta leitura de auth.uid()
SET LOCAL request.jwt.claims TO '{"sub":"00000000-0000-0000-0000-000000000001"}';

-- O Administrador (User 1) da Igreja A consultando a Igreja B alheia
SELECT count(id) FROM public.people WHERE church_id = '22222222-2222-2222-2222-222222222222';
-- RETORNO COMPROVADO: 0.

ROLLBACK;
```

*Nota funcional:* o ensaio sintético comprovou o caso RLS exercitado naquele conjunto de fixtures. Ele não comprova todos os dados de produção nem amplia o alcance do restore seletivo.


## 7. Apêndice: Relatório de Validação e Ensaio Sintético

> **ATENÇÃO:** O procedimento descrito e o orquestrador `tests/backup/run_rehearsal.ps1` contêm atualizações recentes para reforço de isolamento, dinamicidade e asserções automáticas de ACLs e tabelas. **Esta versão dos scripts e documentação encontra-se como NÃO EXECUTADA.**

**Resumo da Lógica do Ensaio Sintético (Orquestrador `tests/backup/run_rehearsal.ps1`):**

1. **Garantia de Isolamento de Rede:**
   Comprovado: Container docker foi intencionalmente transferido para uma rede `internal` e desconectado da rede pública. O script falha ativamente caso não detecte os exit codes 7 ou 28 do curl (Connection Refused/Timeout), garantindo um bloqueio efetivo e impenetrável de saídas externas.

2. **Workdir e Project Exclusivos:**
   O laboratório é construído on-the-fly em diretórios dinâmicos (e.g. `Exec_20261006_...`) com mapeamento exclusivo de portas. Isso impede que a *stack* de desenvolvimento principal seja pausada ou sofra interferência.

3. **Criação de Snapshot Transacional:**
   Foi comprovada a abertura do snapshot em sessão com `BEGIN REPEATABLE READ READ ONLY`, permitindo que `pg_dump` e o script de contagem de dados visualizassem o mesmíssimo estado.

4. **Exportação Seletiva e Reorganização do TOC:**
   O processo respeita estritamente a ordem natural do `pg_dump` (Custom Format). O TOC foi dividido e filtrado em PRE-DATA, TABLE DATA e POST-DATA. Apenas as tabelas efetivamente selecionadas têm seus dados copiados, sendo registradas e validadas contra as contagens. Em caso de falha de dependência na importação, o processo possui *exit codes* mapeados para interrupção, finalizando clientes em *finally*.

5. **Recomposição e Comparação de ACLs:**
   As permissões (*Owners e ACLs*) originárias são varridas pelo script do `pg_restore -l`. Foi estipulado um filtro de recomposição restrito aos schemas pertinentes (`public`, `private`, `backup`), descartando permissões implícitas (como de `extensions` e os padrões do PostgreSQL como `unaccent`). Asserções programáticas via pg comparam esses ACLs no destino final em vez de confiar apenas num *log*.

6. **Validação RLS Automática (Positivo e Negativo):**
   Testes formais rodam logo após a restauração e reconstrução de ACLs, transacionando sob as identidades injetadas, exigindo sucesso antes do desmonte dos containers no *try/finally*.

**Versões Homologadas no Laboratório:**
- `pg_dump` (PostgreSQL) 17.11 (Debian 17.11-1.pgdg13+2)
- Imagem: `postgres:17` digest `sha256:ae69c452f483507a6b99fb654cf93aad7fe156ffd2c56247707eef4e36d3c12b`

> **Nota Crítica sobre o Status do Backup de Produção:** O ensaio validou a viabilidade técnica da orquestração. O backup real de produção não foi executado, tampouco a Fase 2J foi considerada totalmente encerrada para produção. O laboratório foi completamente destruído ao final do ensaio. As scripts do orquestrador encontram-se no repositório (`tests/backup/`) garantindo reproduzibilidade futura.

## 8. Execução sintética de 2026-10-07

Foi realizada uma única execução do orquestrador atualizado nesta rodada. O resultado foi **exit code 1**, antes da aplicação de `schema_remoto.sql` e antes da criação de fixtures, dump, restore ou validações de RLS/ACL.

A Supabase CLI local 2.109.1 rejeitou nomes antigos passados a `--exclude`. Como `postgrest` permaneceu ativo e `kong` foi excluído, o health check em `127.0.0.1:54331` recebeu conexão recusada. O bloco `finally` parou o Lab A; a verificação posterior confirmou zero containers, volumes e redes associados ao identificador `20261007_103235`, e o diretório temporário foi removido.

Após a falha, sem executar o ensaio novamente, o orquestrador foi corrigido para:

- usar os nomes de serviços aceitos pela CLI 2.109.1;
- reutilizar somente a Supabase CLI, o Node.js e o Docker já instalados;
- não baixar nem extrair uma CLI Docker dentro do repositório;
- tratar de forma idempotente a limpeza quando a inicialização falhar antes da criação da rede interna.

Assim, as correções posteriores à falha permanecem **não executadas**. Um novo ensaio completo precisa de autorização específica em outra rodada; até lá, não há evidência desta versão para dump, restore, contagens, ACLs ou RLS e ela não deve ser apresentada como homologada.

## 9. Nova execução autorizada em 2026-10-07

As evidências das seções 1 a 7 são históricas e não comprovam o comportamento da versão atual do orquestrador. A execução desta seção é a evidência vigente para o código atual.

Antes da execução, foram confirmados localmente:

- Supabase CLI 2.109.1: exit code 0;
- parsing da lista corrigida de `--exclude`: exit code 0;
- parser PowerShell do orquestrador: exit code 0, sem erros;
- `node --check` nos dois scripts Node.js: exit code 0.

Foi realizada exatamente uma execução, identificada por `20261007_104926`. O resultado foi **exit code 1**. Não houve retry automático.

Primeira causa concreta: o comando da CLI imprimiu corretamente a versão `2.109.1`, porém o wrapper de timeout baseado em `Start-Process` recebeu `ExitCode` nulo ao executar o arquivo `supabase.cmd`. O wrapper classificou o resultado como falha e interrompeu o ensaio antes de criar o diretório e o Lab A.

Cobertura efetivamente executada nesta versão:

| Etapa | Resultado |
| --- | --- |
| Preflight da CLI e `--exclude` | Executado; exit code 0 antes do orquestrador e versão impressa dentro dele |
| Baseline | Não executado |
| Fixtures sintéticas | Não executadas |
| Dump | Não executado |
| Restore | Não executado |
| Contagens | Não executadas |
| Recomposição/comparação de ACLs | Não executada |
| RLS positiva e negativa | Não executada |

A limpeza posterior confirmou zero containers, volumes, redes e containers rotulados para o identificador da execução. O diretório `C:\MeuChamado-Backups\Exec_20261007_104926` não existe após a limpeza.

Os timeouts e a limpeza identificada adicionados ao orquestrador não chegaram a ser exercitados além do preflight e permanecem sem homologação nesta versão. Nenhuma etapa não executada deve ser apresentada como aprovada.

## 10. Execução após correção do executor de comandos

Esta seção substitui a seção 9 como evidência vigente para a versão atual do orquestrador. As evidências anteriores permanecem apenas como histórico e não ampliam a cobertura desta execução.

O executor passou a tratar arquivos `.cmd` por meio de `cmd.exe`, aguardar o encerramento efetivo, capturar stdout e stderr separadamente e exigir um exit code numérico. Em timeout, ele encerra a árvore do PID que iniciou, sem usar filtros globais de processos.

Probes executados antes do laboratório:

| Probe | Resultado comprovado |
| --- | --- |
| `supabase --version` | exit code 0; versão 2.109.1 |
| comando controlado | exit code 7 capturado exatamente |
| timeout controlado | alvo encerrado; processo sentinela não pertencente ao executor permaneceu ativo até sua limpeza específica |
| parsing de `--exclude` | exit code 0 |

Após os três probes, foi realizada exatamente uma execução sintética, identificada por `20261007_111452`. O resultado geral foi **exit code 1**, sem retry automático.

Primeira causa concreta: durante `01_export.js`, depois de iniciar a inserção das fixtures, o cliente PostgreSQL encerrou com `Connection terminated unexpectedly`. O executor propagou corretamente o exit code 1 do Node.js e interrompeu o fluxo. Esta rodada não investigou nem inferiu uma causa além desse erro comprovado.

Cobertura efetivamente executada:

| Etapa | Resultado |
| --- | --- |
| Probes do executor | Concluídos |
| Inicialização e isolamento do Lab A | Concluídos |
| Baseline | Concluído; exit code 0 |
| Fixtures sintéticas | Iniciadas, mas não concluídas; falha de conexão |
| Dump | Não executado |
| Restore | Não executado |
| Contagens | Não executadas |
| Recomposição/comparação de ACLs | Não executada |
| RLS positiva e negativa | Não executada |

A limpeza posterior confirmou zero containers, volumes, redes e containers rotulados para o identificador da execução. O diretório `C:\MeuChamado-Backups\Exec_20261007_111452` não existe após a limpeza.

Portanto, estão comprovados nesta versão apenas o executor, seus controles de timeout, a inicialização/isolamento do Lab A e a aplicação do baseline. Fixtures, dump, restore, contagens, ACLs e RLS permanecem não homologados.

## 11. Diagnóstico isolado da desconexão nas fixtures

Foi executado somente o Lab A, identificado por `20261007_112300`, mantendo a rede interna e sem iniciar dump, Lab B ou restore. O resultado geral foi **exit code 1**.

Evidências capturadas antes da limpeza:

- inicialização do Lab A: exit code 0;
- prova de bloqueio de saída: `curl` retornou 7, conforme esperado;
- aplicação do baseline: exit code 0;
- container PostgreSQL no instante da falha: `running=true`, `restarting=false`, `oom_killed=false`, `exit_code=0` e `restart_count=0`;
- `pg_isready` dentro do container: exit code 0;
- cliente Node.js: exit code 1 com `Connection terminated unexpectedly`;
- logs PostgreSQL: sem `FATAL`, `PANIC`, OOM, restart ou encerramento do servidor relacionado ao cliente diagnóstico.

A instrumentação registraria a conexão estabelecida, cinco probes `SELECT 1` e cada `INSERT` individualmente. Nenhum desses marcadores foi alcançado. A desconexão ocorreu em `client.connect()`, antes do primeiro probe e antes de qualquer instrução de `fixtures.sql`.

Conclusão comprovada: nenhuma instrução das fixtures estava em execução; a falha imediata está no estabelecimento da conexão Node.js pelo endpoint publicado do Lab A após o isolamento. O container e o PostgreSQL permaneceram saudáveis internamente. Esta evidência não basta para atribuir a causa raiz à rede Docker, ao driver `pg` ou ao encaminhamento de porta, portanto nenhuma correção foi aplicada e não houve segunda validação.

A limpeza confirmou zero containers, volumes, redes e containers rotulados para a execução. O diretório `C:\MeuChamado-Backups\Exec_20261007_112300` foi removido.

## 12. Ensaio com transporte exclusivamente interno

Foi validada uma alternativa ao endpoint publicado, sem concluir ou afirmar a causa raiz da desconexão anterior. A execução `20261007_113813` usou clientes Node.js e ferramentas PostgreSQL em containers conectados diretamente à rede Docker interna, resolvendo o PostgreSQL pelo nome do container e pela porta interna 5432. Não foram usados `localhost`, `host.docker.internal` ou a porta publicada para os clientes do ensaio.

Somente imagens já presentes localmente foram usadas, sempre com `--pull=never`; nenhuma dependência foi instalada pela rede do laboratório.

Resultados comprovados:

| Etapa | Resultado |
| --- | --- |
| Cliente Node interno: connect + `SELECT 1` | exit code 0 |
| Bloqueio de saída dos Labs A e B | confirmado; `curl` retornou 7 |
| Baseline no Lab A | exit code 0 |
| Estabilidade da conexão interna | cinco probes consecutivos concluídos |
| Fixtures | cinco instruções concluídas, uma por tabela |
| Snapshot exportado | permaneceu aberto durante o `pg_dump` coordenado |
| `pg_dump` pela rede interna | exit code 0 |
| Geração e filtragem do TOC | concluídas |
| Contagens de origem | 55 tabelas coletadas |
| Restore seletivo no Lab B | exit code 0 |
| Recomposição de owners/ACLs | exit code 0 |
| Comparação de contagens | todas coincidentes |
| Comparação de owners/ACLs | schemas e tabelas coincidentes |
| RLS positiva | usuário da Igreja A visualizou os dois registros esperados |
| RLS negativa | usuário da Igreja A visualizou zero registros da Igreja B |
| Resultado geral | exit code 0 |

O exportador Node permaneceu conectado na rede interna enquanto o orquestrador executou `pg_dump` com o snapshot exportado. Somente após o dump e a geração do TOC o exportador recebeu o sinal de continuação, coletou contagens e ACLs, encerrou a transação e filtrou as listas de restore.

A limpeza confirmou zero containers, volumes, redes e containers rotulados para a execução. O diretório `C:\MeuChamado-Backups\Exec_20261007_113813` foi removido.

Esta execução homologa o transporte interno e o ensaio sintético correspondente. Ela não demonstra por que o endpoint publicado encerrou a conexão na rodada anterior.

## 13. Preparação do Backup Real — Não Executado

Esta seção substitui exemplos anteriores para uma futura execução real. Nesta rodada não houve conexão com produção, exportação de dados ou restore. Os comandos abaixo usam placeholders e precisam de aprovação específica antes da execução.

### 13.1 Artefatos exclusivos

- `tests/backup/03_production_snapshot.js`: coordenador exclusivo de produção. Não importa `fixtures.sql`, não contém `INSERT`, `UPDATE`, `DELETE` ou DDL e rejeita `PGPASSWORD`.
- `tests/backup/pgpass_probe.js`: probe local read-only do driver Node `pg`; não faz parte da exportação.
- `tests/backup/assert_restore_isolation.ps1`: inventaria serviços Compose e jobs rotulados e falha se faltar componente esperado, houver rede não interna, `network_mode=host`, porta publicada ou gateway explícito para o host.
- `tests/backup/01_export.js`, `tests/backup/02_validate.js`, `tests/backup/fixtures.sql` e `tests/backup/run_rehearsal.ps1`: permanecem exclusivos do ensaio sintético.

### 13.2 Pré-condições da conexão real

1. Preferir endpoint PostgreSQL direto. Um _session pooler_ é aceitável somente após confirmar que mantém a sessão do coordenador durante toda a transação; _transaction pooler_ é proibido.
2. Coordenador e `pg_dump` devem usar exatamente host, porta, database e usuário iguais. O snapshot não pode ser transportado entre bases ou endpoints incompatíveis.
3. Confirmar por consulta read-only a versão do servidor e que o papel de backup consegue executar `pg_export_snapshot()` e `SELECT` em todo o escopo. `pg_dump` 17.11 não deve ser usado contra servidor de versão principal posterior sem nova ferramenta compatível.
4. Usar diretório novo sob `C:\MeuChamado-Backups`, protegido por BitLocker e ACL NTFS restrita. Falhar se qualquer arquivo de coordenação já existir.
5. Fixar as imagens locais por ID e usar `--pull=never`. Para `pg_dump`/`pg_restore`, o ID validado é `sha256:ae69c452f483507a6b99fb654cf93aad7fe156ffd2c56247707eef4e36d3c12b`, versão `17.11 (Debian 17.11-1.pgdg13+2)`.

### 13.3 Credencial via PGPASSFILE

O segredo deve ser solicitado de forma interativa, permanecer somente em memória pelo menor tempo possível e ser enviado por stdin a um volume Docker efêmero. Campos com `:` ou `\` precisam do escape definido pelo formato `.pgpass`. O volume deve ser montado como somente leitura em todos os clientes.

Modelo para revisão; não executar sem aprovação:

```powershell
$CredentialVolume = "meuchamado_backup_credentials_$RunId"
docker volume create --label "phase2j.production-backup=$RunId" $CredentialVolume

$SecurePassword = Read-Host 'Senha do papel de backup' -AsSecureString
$Bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePassword)
try {
  $PlainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Bstr)
  $EscapedPassword = $PlainPassword.Replace('\', '\\').Replace(':', '\:')
  $PgpassLine = '{0}:{1}:{2}:{3}:{4}' -f $DbHost,$DbPort,$DbName,$DbUser,$EscapedPassword
  $PgpassLine | docker run --rm -i --pull=never `
    --mount "type=volume,src=$CredentialVolume,dst=/run/credentials" `
    --entrypoint sh $PostgresImage `
    -ceu 'umask 077; tr -d "\r\n" > /run/credentials/pgpass; printf "\n" >> /run/credentials/pgpass; chmod 600 /run/credentials/pgpass'
} finally {
  if ($Bstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr) }
  $PlainPassword = $null
  $EscapedPassword = $null
  $PgpassLine = $null
  $SecurePassword = $null
}
```

Validação local realizada em 2026-10-07 com senha aleatória fictícia de 32 bytes:

| Verificação | Resultado |
| --- | --- |
| `PGPASSFILE` consumido por `psql --no-password` | exit code 0 |
| Autenticação e `SELECT 1` via libpq | exit code 0 |
| Autenticação e `SELECT 1` via driver Node `pg` usado pelo coordenador | exit code 0 |
| Modo e owner dentro do container | `0600`, `0:0` |
| `docker inspect` da montagem | `RW=false` |
| Rede da prova | `Internal=true` |
| Limpeza | zero containers, volumes e redes rotulados remanescentes |

O driver `pg` 8.23.1 emitiu aviso de depreciação do suporte automático a `pgpass` para uma futura versão principal 9. Isso não impede a versão atualmente travada no projeto, mas uma atualização para `pg` 9 exige revisar a obtenção da senha antes do backup.

### 13.4 Coordenador, dump e contagens no mesmo snapshot

Variáveis sem segredo:

```powershell
$RepoRoot = 'C:\Projetos\Meu-Chamado-Codex'
$BackupRoot = 'C:\MeuChamado-Backups'
$RunId = Get-Date -Format 'yyyyMMdd_HHmmss'
$RunDir = Join-Path $BackupRoot "Prod_$RunId"
$PostgresImage = 'sha256:ae69c452f483507a6b99fb654cf93aad7fe156ffd2c56247707eef4e36d3c12b'
$NodeImage = '<ID_LOCAL_FIXADO_DA_IMAGEM_NODE_20>'
$DbHost = '<ENDPOINT_DIRETO_OU_SESSION_POOLER_APROVADO>'
$DbPort = '<PORTA>'
$DbName = '<DATABASE>'
$DbUser = '<PAPEL_DE_BACKUP>'
$Coordinator = "meuchamado_backup_coordinator_$RunId"
$DumpJob = "meuchamado_pg_dump_$RunId"
```

Confirmar a ferramenta, sem conexão ao banco:

```powershell
docker run --rm --pull=never $PostgresImage pg_dump --version
# Saída esperada: pg_dump (PostgreSQL) 17.11 (Debian 17.11-1.pgdg13+2)
```

Depois de criar e proteger `$RunDir`, iniciar o coordenador:

```powershell
docker run -d --pull=never --name $Coordinator `
  --label "phase2j.production-backup=$RunId" `
  --mount "type=bind,src=$RepoRoot,dst=/workspace,readonly" `
  --mount "type=bind,src=$RunDir,dst=/backup" `
  --mount "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly" `
  --workdir /workspace `
  -e "PGHOST=$DbHost" -e "PGPORT=$DbPort" -e "PGDATABASE=$DbName" -e "PGUSER=$DbUser" `
  -e PGSSLMODE=require -e PGPASSFILE=/run/credentials/pgpass `
  -e BACKUP_DIR=/backup -e COORDINATION_TIMEOUT_MS=1800000 `
  $NodeImage node tests/backup/03_production_snapshot.js
```

Somente após existir `snapshot.ready.json` e o container continuar `running`, ler `snapshotId` e executar o dump em uma única conexão, sem `--jobs`:

```powershell
$SnapshotId = (Get-Content (Join-Path $RunDir 'snapshot.ready.json') -Raw | ConvertFrom-Json).snapshotId
docker run --rm --pull=never --name $DumpJob `
  --label "phase2j.production-backup=$RunId" `
  --mount "type=bind,src=$RunDir,dst=/backup" `
  --mount "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly" `
  -e PGPASSFILE=/run/credentials/pgpass -e PGSSLMODE=require `
  $PostgresImage pg_dump `
  --host=$DbHost --port=$DbPort --username=$DbUser --dbname=$DbName --no-password `
  --format=custom --snapshot=$SnapshotId --file=/backup/prod_snapshot.backup
```

Se e somente se o `pg_dump` retornar 0, criar `dump.complete`; em qualquer outro exit code, criar `dump.failed`. Aguardar o coordenador encerrar com 0. Ele escreve `counts.json` e `catalog.json` ainda no snapshot e só então executa `ROLLBACK`. Não encerrar o coordenador antes disso.

### 13.5 Verificação do artefato

```powershell
docker run --rm --pull=never `
  --mount "type=bind,src=$RunDir,dst=/backup,readonly" `
  $PostgresImage pg_restore --list /backup/prod_snapshot.backup `
  | Set-Content -Encoding utf8 (Join-Path $RunDir 'restauracao.list')

$Dump = Get-Item (Join-Path $RunDir 'prod_snapshot.backup')
if ($Dump.Length -le 0) { throw 'Dump vazio' }
$Hash = Get-FileHash -Algorithm SHA256 $Dump.FullName
```

O manifesto protegido deve registrar: timestamp, endpoint classificado apenas como direto ou session pooler, database, usuário técnico, versão e ID da imagem, tamanho, SHA-256, exit codes, quantidade de tabelas em `counts.json` e nomes dos arquivos. Não registrar senha, connection string, conteúdo de tabela ou conteúdo do dump. O volume de credencial deve ser removido após a verificação; o diretório do backup não deve ser removido.

### 13.6 Alcance exato do restore seletivo

O TOC de restore deve permitir somente:

- todos os objetos selecionáveis, DDL e dados de `public`, `private` e `backup`, exceto `SCHEMA`, `EXTENSION`, comentários de extensão e objetos pertencentes a extensões;
- somente `TABLE DATA` de `auth.users`, `storage.buckets` e `storage.objects`;
- owners e ACLs apenas dos objetos selecionados em `public`, `private` e `backup`, numa segunda transação;
- ordenação explícita dos dados pais antes dos filhos.

Devem ficar de fora:

- DDL e demais dados de `auth` e `storage`;
- `_realtime`, `graphql`, `graphql_public`, `pgbouncer`, `realtime`, `supabase_functions`, `supabase_migrations`, `vault`, `extensions`, `net` e outros schemas gerenciados;
- roles globais, memberships de roles, tablespaces e configuração do projeto/serviços;
- variáveis, chaves e credenciais externas;
- bytes físicos dos buckets do Storage.

O schema `private` inclui material sensível da Fase 2J e exige a mesma proteção do dump. A presença de metadados em `storage.objects` não recupera os arquivos. Logo, o procedimento deve ser denominado **restore lógico seletivo**; nunca “backup integral”, “restore integral” ou “disaster recovery completo”. Uma recuperação completa de fotos exige backup e restauração separados dos objetos físicos do Storage.

### 13.7 Gate de isolamento do restore por docker inspect

Todos os componentes do restore devem ser inventariados antes da primeira escrita no Lab B:

1. banco e serviços do projeto Compose/Supabase;
2. jobs criados para baseline, filtro de TOC, `pg_restore`, ACLs e validação;
3. qualquer sidecar ou serviço externo iniciado pelo projeto.

Jobs devem ser criados primeiro com `docker create`, label `phase2j.restore=$RunId`, sem `--rm`, conectados somente à rede criada com `docker network create --internal`. Serviços Compose entram no inventário por `com.docker.compose.project`. Não executar clientes de banco no host. Um componente esperado ausente é falha, assim como rede adicional, rede não interna, `network_mode=host`, porta publicada ou `host-gateway`.

Gate obrigatório antes de iniciar os jobs:

```powershell
powershell -NoProfile -File tests/backup/assert_restore_isolation.ps1 `
  -RunId $RunId `
  -ComposeProject $RestoreComposeProject `
  -ExpectedContainers $RestoreDb,$BaselineJob,$TocJob,$RestoreJob,$AclJob,$ValidationJob
```

O script consulta `docker inspect` de cada container e `docker network inspect` de cada rede associada. A execução só pode continuar com `ISOLATION_OK` e exit code 0. O teste `curl` pode ser executado depois como defesa adicional, mas não substitui esse gate. Se algum serviço realmente precisar de rede externa, o restore deixa de ser aprovado e o desenho deve voltar para revisão.
