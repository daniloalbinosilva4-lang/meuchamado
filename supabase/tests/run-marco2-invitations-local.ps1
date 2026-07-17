$ErrorActionPreference = "Stop"

$container = "supabase_db_Meu-Chamado-Codex"
$database = "marco2_validation"
$projectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$baselineRunner = Join-Path $PSScriptRoot "run-marco2-baseline-local.ps1"
$migration = Join-Path $projectRoot "supabase\migrations\202607160003_secure_team_invitations.sql"
$rollback = Join-Path $projectRoot "supabase\rollback\202607160003_secure_team_invitations_rollback.sql"
$testFile = Join-Path $PSScriptRoot "marco2_secure_team_invitations.test.sql"

foreach ($path in @($baselineRunner, $migration, $rollback, $testFile)) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "Required invitation test file is missing: $path"
  }
}

& $baselineRunner
if ($LASTEXITCODE -ne 0) { throw "Marco 2 baseline validation failed." }

& docker cp $migration "${container}:/tmp/202607160003_secure_team_invitations.sql"
& docker cp $rollback "${container}:/tmp/202607160003_secure_team_invitations_rollback.sql"
& docker cp $testFile "${container}:/tmp/marco2_secure_team_invitations.test.sql"
if ($LASTEXITCODE -ne 0) { throw "Could not copy invitation SQL files." }

& docker exec $container psql --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 --no-psqlrc --quiet `
  --file /tmp/202607160003_secure_team_invitations.sql
if ($LASTEXITCODE -ne 0) { throw "Secure invitation migration failed." }

& docker exec $container psql --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 --no-psqlrc --quiet `
  --file /tmp/marco2_secure_team_invitations.test.sql
if ($LASTEXITCODE -ne 0) { throw "Sequential invitation tests failed." }

$concurrentSql = @"
select * from public.accept_team_invitation(
  decode(repeat('26', 32), 'hex'),
  '11000000-0000-4000-8000-000000000017',
  'Concurrent User'
);
"@

$jobs = 1..2 | ForEach-Object {
  Start-Job -ScriptBlock {
    param($containerName, $databaseName, $sql)
    $output = & docker exec $containerName psql --username postgres `
      --dbname $databaseName --set ON_ERROR_STOP=1 --no-psqlrc `
      --tuples-only --no-align --command $sql 2>&1
    [pscustomobject]@{ ExitCode = $LASTEXITCODE; Output = ($output -join "`n") }
  } -ArgumentList $container, $database, $concurrentSql
}

$concurrentResults = $jobs | Wait-Job | Receive-Job
$jobs | Remove-Job -Force
$successes = @($concurrentResults | Where-Object { $_.ExitCode -eq 0 }).Count
$failures = @($concurrentResults | Where-Object { $_.ExitCode -ne 0 }).Count

if ($successes -ne 1 -or $failures -ne 1) {
  throw "Concurrent acceptance did not produce exactly one success and one rejection."
}

$state = (& docker exec $container psql --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 --no-psqlrc --tuples-only --no-align --command @"
select concat_ws('|',
  (select count(*) from public.church_memberships where id = '41000000-0000-4000-8000-000000000018' and accepted_at is not null),
  (select count(*) from public.church_team_invitations where token_digest = decode(repeat('26', 32), 'hex') and consumed_at is not null),
  (select count(*) from public.church_team_audit_logs where target_membership_id = '41000000-0000-4000-8000-000000000018' and action = 'team_invitation_accepted')
);
"@ | Select-Object -Last 1).Trim()

if ($state -ne "1|1|1") {
  throw "Concurrent acceptance left an invalid persisted state: $state"
}

$acceptedAuditCountBeforeRollback = (& docker exec $container psql `
  --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 --no-psqlrc --tuples-only --no-align --command `
  "select count(*) from public.church_team_audit_logs where action = 'team_invitation_accepted';" |
  Select-Object -Last 1).Trim()

if ($acceptedAuditCountBeforeRollback -notmatch '^\d+$') {
  throw "Could not establish the pre-rollback invitation audit count."
}

& docker exec $container psql --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 --no-psqlrc --quiet `
  --file /tmp/202607160003_secure_team_invitations_rollback.sql
if ($LASTEXITCODE -ne 0) { throw "Secure invitation rollback failed." }

$rollbackState = (& docker exec $container psql --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 --no-psqlrc --tuples-only --no-align --command @"
select concat_ws('|',
  (select count(*) from public.church_memberships where id = '41000000-0000-4000-8000-000000000018' and accepted_at is not null),
  (select count(*) from public.people where email_normalized = 'prepare@example.test'),
  (select count(*) from public.church_team_audit_logs where action = 'team_invitation_accepted'),
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'church_team_invitations'),
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('prepare_team_invitation', 'accept_team_invitation')),
  (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'after_auth_user_confirms_team_invitation' and not tgisinternal)
);
"@ | Select-Object -Last 1).Trim()

if ($rollbackState -ne "1|1|$acceptedAuditCountBeforeRollback|1|0|1") {
  throw "Invitation rollback did not preserve data or restore the emergency state: $rollbackState"
}

Write-Output "MARCO2_INVITATION_MIGRATION_APPLIED=true"
Write-Output "MARCO2_INVITATION_SEQUENTIAL_TESTS=true"
Write-Output "MARCO2_INVITATION_CONCURRENT_SUCCESSES=$successes"
Write-Output "MARCO2_INVITATION_CONCURRENT_REJECTIONS=$failures"
Write-Output "MARCO2_INVITATION_SINGLE_MEMBERSHIP_ACCEPTED=true"
Write-Output "MARCO2_INVITATION_SINGLE_CONSUMPTION=true"
Write-Output "MARCO2_INVITATION_SINGLE_AUDIT=true"
Write-Output "MARCO2_INVITATION_ROLLBACK_TESTED=true"
Write-Output "MARCO2_INVITATION_ROLLBACK_PRESERVED_DATA=true"
Write-Output "MARCO2_INVITATION_ROLLBACK_RESTORES_LEGACY_RISK=true"
Write-Output "MARCO2_INVITATION_VALIDATION_DATABASE=$database"
