$ErrorActionPreference = "Stop"

$container = "supabase_db_Meu-Chamado-Codex"
$database = "phase2b_validation"
$supabaseDirectory = Split-Path -Parent $PSScriptRoot
$fixturePath = Join-Path $PSScriptRoot "fixtures\phase2b_dependencies.sql"
$legacyRpcMigrationPath = Join-Path $supabaseDirectory "migrations\202607150000_legacy_spiritual_gifts_rpcs.sql"
$sessionMigrationPath = Join-Path $supabaseDirectory "migrations\202607150001_public_result_sessions.sql"
$testPath = Join-Path $PSScriptRoot "public_result_sessions.test.sql"

foreach ($path in @(
  $fixturePath,
  $legacyRpcMigrationPath,
  $sessionMigrationPath,
  $testPath
)) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "Required Phase 2B test file is missing: $path"
  }
}

$runningContainer = & docker inspect `
  --format "{{.State.Running}}" $container 2>$null

if ($LASTEXITCODE -ne 0 -or $runningContainer -ne "true") {
  throw "The local Supabase database container is not running."
}

& docker exec $container dropdb `
  --if-exists --force --username postgres $database

if ($LASTEXITCODE -ne 0) {
  throw "Could not remove the previous local validation database."
}

& docker exec $container createdb `
  --username postgres --template template0 $database

if ($LASTEXITCODE -ne 0) {
  throw "Could not create the clean local validation database."
}

& docker exec $container psql `
  --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 `
  --command "create schema if not exists extensions;"

if ($LASTEXITCODE -ne 0) {
  throw "Could not prepare the extensions schema."
}

& docker cp $fixturePath "${container}:/tmp/phase2b_dependencies.sql"
& docker cp $legacyRpcMigrationPath "${container}:/tmp/202607150000_legacy_spiritual_gifts_rpcs.sql"
& docker cp $sessionMigrationPath "${container}:/tmp/202607150001_public_result_sessions.sql"
& docker cp $testPath "${container}:/tmp/public_result_sessions.test.sql"

if ($LASTEXITCODE -ne 0) {
  throw "Could not copy the local Phase 2B SQL files into the container."
}

& docker exec $container psql `
  --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 `
  --file /tmp/phase2b_dependencies.sql

if ($LASTEXITCODE -ne 0) {
  throw "The local dependency fixture failed."
}

& docker exec $container psql `
  --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 `
  --file /tmp/202607150000_legacy_spiritual_gifts_rpcs.sql

if ($LASTEXITCODE -ne 0) {
  throw "The real legacy spiritual gifts RPC migration failed."
}

& docker exec $container psql `
  --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 `
  --file /tmp/202607150001_public_result_sessions.sql

if ($LASTEXITCODE -ne 0) {
  throw "The Phase 2B production migration failed."
}

$tapOutput = & docker exec $container psql `
  --username postgres --dbname $database `
  --set ON_ERROR_STOP=1 `
  --no-psqlrc --tuples-only --no-align `
  --file /tmp/public_result_sessions.test.sql 2>&1
$testExitCode = $LASTEXITCODE
$okCount = @($tapOutput | Select-String -Pattern "^ok ").Count
$notOk = @($tapOutput | Select-String -Pattern "^not ok ")
$hasPlan = [bool]($tapOutput | Select-String -Pattern "^1\.\.60$")

if ($testExitCode -ne 0 -or $notOk.Count -gt 0 -or $okCount -ne 60 -or -not $hasPlan) {
  $tapOutput | Where-Object {
    $_ -match "^(not ok|psql:|ERROR:|DETAIL:|CONTEXT:)"
  }
  throw "Phase 2B pgTAP validation failed."
}

Write-Output "PHASE2B_MIGRATION_APPLIED=true"
Write-Output "PHASE2B_REAL_LEGACY_RPCS_APPLIED=true"
Write-Output "PHASE2B_PGTAP_OK=$okCount"
Write-Output "PHASE2B_VALIDATION_DATABASE=$database"
