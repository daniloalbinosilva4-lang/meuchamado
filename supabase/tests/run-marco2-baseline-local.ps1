$ErrorActionPreference = "Stop"

$container = "supabase_db_Meu-Chamado-Codex"
$database = "marco2_validation"
$supabaseDirectory = Split-Path -Parent $PSScriptRoot
$projectRoot = Split-Path -Parent $supabaseDirectory

$files = @(
  (Join-Path $PSScriptRoot "fixtures\marco2_managed_auth.sql"),
  (Join-Path $supabaseDirectory "baseline\20260716_remote_public_schema.sql"),
  (Join-Path $PSScriptRoot "marco2_security_fixture.sql"),
  (Join-Path $PSScriptRoot "marco2_grants_before.test.sql"),
  (Join-Path $supabaseDirectory "migrations\202607150001_public_result_sessions.sql"),
  (Join-Path $supabaseDirectory "migrations\202607150002_public_result_session_cutover.sql"),
  (Join-Path $supabaseDirectory "migrations\202607160001_security_hardening_grants.sql"),
  (Join-Path $supabaseDirectory "migrations\202607160002_require_accepted_membership.sql"),
  (Join-Path $supabaseDirectory "rollback\202607160002_require_accepted_membership_rollback.sql"),
  (Join-Path $PSScriptRoot "marco2_grants_after.test.sql"),
  (Join-Path $PSScriptRoot "marco2_accepted_membership.test.sql"),
  (Join-Path $PSScriptRoot "marco2_multi_tenant.test.sql")
)

foreach ($path in $files) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "Required Marco 2 file is missing: $path"
  }
}

$running = & docker inspect --format "{{.State.Running}}" $container 2>$null

if ($LASTEXITCODE -ne 0 -or $running -ne "true") {
  throw "The isolated Marco 2 PostgreSQL container is not running."
}

function Invoke-DatabaseCommand {
  param(
    [Parameter(Mandatory = $true)][string]$Sql,
    [switch]$ExpectFailure
  )

  $previousPreference = $ErrorActionPreference

  try {
    $ErrorActionPreference = "SilentlyContinue"
    $output = & docker exec $container psql `
      --username postgres --dbname $database `
      --set ON_ERROR_STOP=1 --no-psqlrc `
      --tuples-only --no-align --command $Sql 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousPreference
  }

  if ($ExpectFailure) {
    if ($exitCode -eq 0) {
      throw "A PostgreSQL command expected to fail was allowed."
    }

    return @()
  }

  if ($exitCode -ne 0) {
    $output | Where-Object {
      ([string]$_).Trim() -match "^(ERROR:|DETAIL:|CONTEXT:|psql:)"
    }
    throw "A Marco 2 PostgreSQL command failed."
  }

  return @($output)
}

function Invoke-DatabaseFile {
  param([Parameter(Mandatory = $true)][string]$FileName)

  & docker exec $container psql `
    --username postgres --dbname $database `
    --set ON_ERROR_STOP=1 --no-psqlrc --quiet `
    --file "/tmp/$FileName"

  if ($LASTEXITCODE -ne 0) {
    throw "Local SQL file failed: $FileName"
  }
}

& docker exec $container dropdb `
  --if-exists --force --username postgres $database
& docker exec $container createdb `
  --username postgres --template template0 $database

foreach ($path in $files) {
  & docker cp $path "${container}:/tmp/$([IO.Path]::GetFileName($path))"

  if ($LASTEXITCODE -ne 0) {
    throw "Could not copy a Marco 2 test file into the container."
  }
}

Invoke-DatabaseFile "marco2_managed_auth.sql"
Invoke-DatabaseFile "20260716_remote_public_schema.sql"
Write-Output "MARCO2_STAGE=baseline_applied"

$baselineCounts = [string](
  Invoke-DatabaseCommand @"
select concat_ws('|',
  (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'),
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'),
  (select count(*) from pg_policies where schemaname = 'public'),
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname in ('public', 'auth')),
  (select count(*) from information_schema.tables where table_schema = 'private')
);
"@ | Where-Object { $_ -match '^\d+(\|\d+)+$' } | Select-Object -Last 1
).Trim()

if ($baselineCounts -ne "15|15|19|4|0") {
  throw "The sanitized baseline object inventory is not reproducible."
}

Invoke-DatabaseFile "marco2_security_fixture.sql"
Invoke-DatabaseFile "marco2_grants_before.test.sql"
Write-Output "MARCO2_STAGE=legacy_grants_asserted"

$anonAdminBefore = [string](
  Invoke-DatabaseCommand "set role anon; select count(*) from public.admins;" |
    Where-Object { $_ -match '^\d+$' } | Select-Object -Last 1
).Trim()

if ($anonAdminBefore -ne "1") {
  throw "The legacy public admins exposure was not reproduced."
}

Invoke-DatabaseCommand @"
set role anon;
select public.lookup_auth_user_id_by_email('owner-a@example.test');
"@ | Out-Null

Invoke-DatabaseCommand @"
set role authenticated;
select public.lookup_auth_user_id_by_email('owner-a@example.test');
"@ | Out-Null
Write-Output "MARCO2_STAGE=legacy_dynamic_access_reproduced"

Invoke-DatabaseFile "202607150001_public_result_sessions.sql"
Invoke-DatabaseFile "202607150002_public_result_session_cutover.sql"
Invoke-DatabaseFile "202607160001_security_hardening_grants.sql"
Invoke-DatabaseFile "marco2_grants_after.test.sql"
Write-Output "MARCO2_STAGE=hardening_applied"

$pendingBefore = [string](
  Invoke-DatabaseCommand @"
select set_config(
  'request.jwt.claim.sub',
  '11000000-0000-4000-8000-000000000005',
  false
);
set role authenticated;
select public.has_church_role(
  '21000000-0000-4000-8000-000000000002',
  array['pastor']::text[]
);
"@ | Where-Object { $_ -match '^(t|f)$' } | Select-Object -Last 1
).Trim()

if ($pendingBefore -ne "t") {
  throw "The legacy pending-membership behavior was not reproduced."
}

Invoke-DatabaseFile "202607160002_require_accepted_membership.sql"
Invoke-DatabaseFile "marco2_accepted_membership.test.sql"
Write-Output "MARCO2_STAGE=accepted_membership_required"

Invoke-DatabaseCommand `
  "set role anon; select count(*) from public.admins;" `
  -ExpectFailure | Out-Null

$authenticatedAdminSql = @"
select set_config(
  'request.jwt.claims',
  '{"email":"non-admin@example.test"}',
  false
);
set role authenticated;
select count(*) from public.admins;
"@
Invoke-DatabaseCommand -Sql $authenticatedAdminSql `
  -ExpectFailure | Out-Null

$anonLookupAfterSql = @"
set role anon;
select public.lookup_auth_user_id_by_email('owner-a@example.test');
"@
Invoke-DatabaseCommand -Sql $anonLookupAfterSql `
  -ExpectFailure | Out-Null

$authenticatedLookupAfterSql = @"
set role authenticated;
select public.lookup_auth_user_id_by_email('owner-a@example.test');
"@
Invoke-DatabaseCommand -Sql $authenticatedLookupAfterSql `
  -ExpectFailure | Out-Null

Invoke-DatabaseCommand @"
set role service_role;
select public.lookup_auth_user_id_by_email('owner-a@example.test');
"@ | Out-Null
Write-Output "MARCO2_STAGE=dynamic_denials_asserted"

$multiTenantOutput = Invoke-DatabaseCommand `
  "\i /tmp/marco2_multi_tenant.test.sql"

$pendingAccess = [string](
  $multiTenantOutput |
    Where-Object { $_ -match '^(t|f)$' } |
    Select-Object -Last 1
).Trim()

if ($pendingAccess -ne "f") {
  throw "A pending membership still grants access after the migration."
}

Invoke-DatabaseFile "202607160002_require_accepted_membership_rollback.sql"

$pendingAfterRollback = [string](
  Invoke-DatabaseCommand @"
select set_config(
  'request.jwt.claim.sub',
  '11000000-0000-4000-8000-000000000005',
  false
);
set role authenticated;
select public.has_church_role(
  '21000000-0000-4000-8000-000000000002',
  array['pastor']::text[]
);
"@ | Where-Object { $_ -match '^(t|f)$' } | Select-Object -Last 1
).Trim()

if ($pendingAfterRollback -ne "t") {
  throw "The accepted-membership rollback did not restore the previous helper behavior."
}

Invoke-DatabaseFile "202607160002_require_accepted_membership.sql"
Invoke-DatabaseFile "marco2_accepted_membership.test.sql"
Invoke-DatabaseCommand "\i /tmp/marco2_multi_tenant.test.sql" | Out-Null
Write-Output "MARCO2_ACCEPTED_MEMBERSHIP_ROLLBACK_TESTED=true"

$realDataCounts = [string](
  Invoke-DatabaseCommand @"
select concat_ws('|',
  (select count(*) from auth.users where email not like '%@example.test'),
  (select count(*) from public.people where origin <> 'local_test'),
  (select count(*) from public.results)
);
"@ | Where-Object { $_ -match '^\d+(\|\d+)+$' } | Select-Object -Last 1
).Trim()

if ($realDataCounts -ne "0|0|0") {
  throw "Unexpected non-fixture data exists in the disposable database."
}

Write-Output "MARCO2_BASELINE_OBJECTS=15_public_tables|15_public_functions|19_policies|4_app_triggers"
Write-Output "MARCO2_MANAGED_AUTH_TABLES_EXCLUDED=23"
Write-Output "MARCO2_PRIVATE_OBJECTS_BEFORE_PHASE2=0"
Write-Output "MARCO2_GRANTS_BEFORE_REPRODUCED=true"
Write-Output "MARCO2_GRANTS_AFTER_HARDENED=true"
Write-Output "MARCO2_RLS_TENANT_ISOLATION=true"
Write-Output "MARCO2_SUSPENDED_MEMBERSHIP_BLOCKED=true"
Write-Output "MARCO2_PENDING_MEMBERSHIP_BLOCKED=true"
Write-Output "MARCO2_NON_ACTIVE_PROFILE_BLOCKED=true"
Write-Output "MARCO2_REAL_DATA_PRESENT=false"
Write-Output "MARCO2_VALIDATION_DATABASE=$database"
