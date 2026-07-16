$ErrorActionPreference = "Stop"

$container = "supabase_db_Meu-Chamado-Codex"
$database = "phase2c_validation"
$supabaseDirectory = Split-Path -Parent $PSScriptRoot
$fixturePath = Join-Path $PSScriptRoot "fixtures\phase2b_dependencies.sql"
$legacyMigrationPath = Join-Path $supabaseDirectory "migrations\202607150000_legacy_spiritual_gifts_rpcs.sql"
$sessionMigrationPath = Join-Path $supabaseDirectory "migrations\202607150001_public_result_sessions.sql"
$cutoverMigrationPath = Join-Path $supabaseDirectory "migrations\202607150002_public_result_session_cutover.sql"
$rollbackPath = Join-Path $supabaseDirectory "rollback\202607150002_public_result_session_cutover_rollback.sql"
$preCutoverTestPath = Join-Path $PSScriptRoot "public_result_sessions.test.sql"
$postCutoverTestPath = Join-Path $PSScriptRoot "public_result_session_cutover.test.sql"
$rollbackTestPath = Join-Path $PSScriptRoot "public_result_session_cutover_rollback.test.sql"

$files = @(
  $fixturePath,
  $legacyMigrationPath,
  $sessionMigrationPath,
  $cutoverMigrationPath,
  $rollbackPath,
  $preCutoverTestPath,
  $postCutoverTestPath,
  $rollbackTestPath
)

foreach ($path in $files) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "Required Phase 2C test file is missing: $path"
  }
}

$runningContainer = & docker inspect `
  --format "{{.State.Running}}" $container 2>$null

if ($LASTEXITCODE -ne 0 -or $runningContainer -ne "true") {
  throw "The local Supabase database container is not running."
}

function Invoke-DatabaseCommand {
  param([Parameter(Mandatory = $true)][string]$Sql)

  $output = & docker exec $container psql `
    --username postgres --dbname $database `
    --set ON_ERROR_STOP=1 --no-psqlrc `
    --tuples-only --no-align --command $Sql 2>&1

  if ($LASTEXITCODE -ne 0) {
    $output
    throw "A Phase 2C PostgreSQL command failed."
  }

  return @($output)
}

function Copy-TestFiles {
  foreach ($path in $files) {
    & docker cp $path "${container}:/tmp/$([IO.Path]::GetFileName($path))"

    if ($LASTEXITCODE -ne 0) {
      throw "Could not copy a Phase 2C file into the local container."
    }
  }
}

function Invoke-DatabaseFile {
  param([Parameter(Mandatory = $true)][string]$FileName)

  & docker exec $container psql `
    --username postgres --dbname $database `
    --set ON_ERROR_STOP=1 --no-psqlrc --quiet `
    --file "/tmp/$FileName"

  if ($LASTEXITCODE -ne 0) {
    throw "The local SQL file failed: $FileName"
  }
}

function Invoke-TapFile {
  param(
    [Parameter(Mandatory = $true)][string]$FileName,
    [Parameter(Mandatory = $true)][int]$ExpectedTests
  )

  $tapOutput = & docker exec $container psql `
    --username postgres --dbname $database `
    --set ON_ERROR_STOP=1 --no-psqlrc `
    --tuples-only --no-align `
    --file "/tmp/$FileName" 2>&1
  $testExitCode = $LASTEXITCODE
  $okCount = @($tapOutput | Select-String -Pattern "^ok ").Count
  $notOk = @($tapOutput | Select-String -Pattern "^not ok ")
  $hasPlan = [bool](
    $tapOutput | Select-String -Pattern "^1\.\.$ExpectedTests$"
  )

  if (
    $testExitCode -ne 0 -or
    $notOk.Count -gt 0 -or
    $okCount -ne $ExpectedTests -or
    -not $hasPlan
  ) {
    $tapOutput | Where-Object {
      $_ -match "^(not ok|psql:|ERROR:|DETAIL:|CONTEXT:)"
    }
    throw "Phase 2C pgTAP validation failed: $FileName"
  }

  return $okCount
}

function Reset-ValidationDatabase {
  & docker exec $container dropdb `
    --if-exists --force --username postgres $database

  if ($LASTEXITCODE -ne 0) {
    throw "Could not remove the previous Phase 2C validation database."
  }

  & docker exec $container createdb `
    --username postgres --template template0 $database

  if ($LASTEXITCODE -ne 0) {
    throw "Could not create the clean Phase 2C validation database."
  }

  Invoke-DatabaseCommand `
    "create schema if not exists extensions;" | Out-Null
}

function Install-PreCutoverBaseline {
  Invoke-DatabaseFile "phase2b_dependencies.sql"
  Invoke-DatabaseFile "202607150000_legacy_spiritual_gifts_rpcs.sql"
  Invoke-DatabaseFile "202607150001_public_result_sessions.sql"
}

function Assert-LegacyCallDenied {
  param(
    [Parameter(Mandatory = $true)][string]$Role,
    [Parameter(Mandatory = $true)][string]$FunctionCall
  )

  $previousErrorActionPreference =
    $ErrorActionPreference

  try {
    $ErrorActionPreference = "SilentlyContinue"
    $output = & docker exec $container psql `
      --username postgres --dbname $database `
      --set ON_ERROR_STOP=1 --no-psqlrc `
      --command "set role $Role; $FunctionCall" 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference =
      $previousErrorActionPreference
  }

  if ($exitCode -eq 0) {
    throw "The legacy RPC was not denied to role $Role."
  }
}

function Invoke-ConcurrentSqlPair {
  param([Parameter(Mandatory = $true)][string]$Sql)

  $jobs = 1..2 | ForEach-Object {
    Start-Job -ScriptBlock {
      param($Container, $Database, $Statement)

      & docker exec $Container psql `
        --username postgres --dbname $Database `
        --set ON_ERROR_STOP=1 --no-psqlrc `
        --quiet --command $Statement

      if ($LASTEXITCODE -ne 0) {
        throw "Concurrent PostgreSQL session failed."
      }
    } -ArgumentList $container, $database, $Sql
  }

  $jobs | Wait-Job | Out-Null
  $failures = @($jobs | Where-Object State -ne "Completed")
  $jobs | Receive-Job | Out-Null
  $jobs | Remove-Job

  if ($failures.Count -gt 0) {
    throw "At least one concurrent Phase 2C session failed."
  }
}

Copy-TestFiles
Reset-ValidationDatabase
Install-PreCutoverBaseline

$preCutoverTests = Invoke-TapFile `
  "public_result_sessions.test.sql" 60

Invoke-DatabaseFile "202607150002_public_result_session_cutover.sql"

Assert-LegacyCallDenied "anon" @"
select * from public.start_spiritual_gifts_assessment(
  '10000000-0000-4000-8000-000000000001',
  'Denied', '11333333333', 'denied@example.test', null, null
);
"@
Assert-LegacyCallDenied "authenticated" @"
select * from public.start_spiritual_gifts_assessment(
  '10000000-0000-4000-8000-000000000001',
  'Denied', '11333333333', 'denied@example.test', null, null
);
"@
Assert-LegacyCallDenied "anon" @"
select * from public.complete_spiritual_gifts_assessment(
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '{}'::jsonb, '{}'::jsonb, '[]'::jsonb
);
"@
Assert-LegacyCallDenied "authenticated" @"
select * from public.complete_spiritual_gifts_assessment(
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '{}'::jsonb, '{}'::jsonb, '[]'::jsonb
);
"@

$postCutoverTests = Invoke-TapFile `
  "public_result_session_cutover.test.sql" 35

$countsBeforeRollbackOutput = Invoke-DatabaseCommand @"
select concat_ws('|',
  (select count(*) from public.people),
  (select count(*) from public.participants),
  (select count(*) from public.results),
  (select count(*) from public.journey_events),
  (select count(*) from private.public_result_sessions),
  (select count(*) from private.public_result_session_assessments)
);
"@
$countsBeforeRollback = [string](
  $countsBeforeRollbackOutput |
    Where-Object { $_ -match '^\d+(\|\d+)+$' } |
    Select-Object -Last 1
)
$countsBeforeRollback = $countsBeforeRollback.Trim()

Invoke-DatabaseFile `
  "202607150002_public_result_session_cutover_rollback.sql"

$countsAfterRollbackOutput = Invoke-DatabaseCommand @"
select concat_ws('|',
  (select count(*) from public.people),
  (select count(*) from public.participants),
  (select count(*) from public.results),
  (select count(*) from public.journey_events),
  (select count(*) from private.public_result_sessions),
  (select count(*) from private.public_result_session_assessments)
);
"@
$countsAfterRollback = [string](
  $countsAfterRollbackOutput |
    Where-Object { $_ -match '^\d+(\|\d+)+$' } |
    Select-Object -Last 1
)
$countsAfterRollback = $countsAfterRollback.Trim()

if ($countsBeforeRollback -ne $countsAfterRollback) {
  throw "The emergency rollback changed application data."
}

$rollbackTests = Invoke-TapFile `
  "public_result_session_cutover_rollback.test.sql" 8

# Recreate the disposable database so rollback is not its final state.
Reset-ValidationDatabase
Install-PreCutoverBaseline
Invoke-DatabaseFile "202607150002_public_result_session_cutover.sql"

Invoke-DatabaseCommand @"
create table public.phase2c_concurrency_returns (
  phase text not null,
  returned_id uuid not null
);
"@ | Out-Null

Invoke-ConcurrentSqlPair @"
insert into public.phase2c_concurrency_returns (phase, returned_id)
select 'ensure', session_id
from public.ensure_public_result_session(
  decode(repeat('d4', 32), 'hex'),
  now() + interval '30 days',
  now() + interval '90 days'
);
"@

Invoke-ConcurrentSqlPair @"
insert into public.phase2c_concurrency_returns (phase, returned_id)
select 'start', participant_id
from public.start_spiritual_gifts_assessment_with_session(
  decode(repeat('d4', 32), 'hex'),
  '10000000-0000-4000-8000-000000000001',
  'Phase 2C Concurrent', '11222222222',
  'phase2c-concurrent@example.test', 'Local', 'Local'
);
"@

Invoke-ConcurrentSqlPair @"
with gift_ids as (
  select gift_id, position
  from unnest(array[
    'pastoreio','ensino','sabedoria','conhecimento','exortacao','discernimento',
    'contribuicao','socorro_ajuda','misericordia','missionario_apostolado',
    'evangelismo','hospitalidade','fe','lideranca','administracao','cura',
    'intercessao','servico_pratico'
  ]::text[]) with ordinality as gifts(gift_id, position)
), payload as (
  select
    (select jsonb_object_agg('q' || question_number, (question_number - 1) % 4)
     from generate_series(1, 90) as questions(question_number)) as answers,
    jsonb_object_agg(gift_id, 50 order by position) as scores,
    jsonb_agg(gift_id order by position) as top_gifts
  from gift_ids
), target as (
  select id as participant_id, public_access_token as access_token
  from public.participants
  where email = 'phase2c-concurrent@example.test'
  limit 1
)
insert into public.phase2c_concurrency_returns (phase, returned_id)
select 'finish', completed.result_id
from target
cross join payload
cross join lateral public.complete_spiritual_gifts_assessment_with_session(
  decode(repeat('d4', 32), 'hex'),
  target.participant_id,
  target.access_token,
  payload.answers,
  payload.scores,
  payload.top_gifts
) as completed;
"@

$concurrencyOutput = Invoke-DatabaseCommand @"
select concat_ws('|',
  (select count(*) from public.phase2c_concurrency_returns where phase = 'ensure'),
  (select count(distinct returned_id) from public.phase2c_concurrency_returns where phase = 'ensure'),
  (select count(*) from public.phase2c_concurrency_returns where phase = 'start'),
  (select count(distinct returned_id) from public.phase2c_concurrency_returns where phase = 'start'),
  (select count(*) from public.phase2c_concurrency_returns where phase = 'finish'),
  (select count(distinct returned_id) from public.phase2c_concurrency_returns where phase = 'finish'),
  (select count(*) from private.public_result_sessions where token_digest = decode(repeat('d4', 32), 'hex')),
  (select count(*) from public.people where email = 'phase2c-concurrent@example.test'),
  (select count(*) from public.participants where email = 'phase2c-concurrent@example.test'),
  (select count(*) from private.public_result_session_assessments),
  (select count(*) from public.results),
  (select count(*) from public.journey_events)
);
"@
$concurrencyResult = [string](
  $concurrencyOutput |
    Where-Object { $_ -match '^\d+(\|\d+)+$' } |
    Select-Object -Last 1
)
$concurrencyResult = $concurrencyResult.Trim()

if ($concurrencyResult -ne "2|1|2|1|2|1|1|1|1|1|1|1") {
  throw "Phase 2C concurrency was not idempotent."
}

Write-Output "PHASE2C_PRECUTOVER_PGTAP_OK=$preCutoverTests"
Write-Output "PHASE2C_POSTCUTOVER_PGTAP_OK=$postCutoverTests"
Write-Output "PHASE2C_ROLLBACK_PGTAP_OK=$rollbackTests"
Write-Output "PHASE2C_DIRECT_LEGACY_DENIALS_OK=4"
Write-Output "PHASE2C_ROLLBACK_DATA_UNCHANGED=true"
Write-Output "PHASE2C_CONCURRENCY_OK=true"
Write-Output "PHASE2C_FINAL_DATABASE_STATE=cutover"
Write-Output "PHASE2C_VALIDATION_DATABASE=$database"
