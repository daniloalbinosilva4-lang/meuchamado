param(
    [switch]$FixturesOnlyDiagnostic,
    [switch]$InternalNetworkRehearsal
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$SupabaseCli = Join-Path $RepoRoot 'node_modules\.bin\supabase.cmd'
$AcceptedServices = @('edge-runtime', 'gotrue', 'imgproxy', 'kong', 'logflare', 'mailpit', 'postgres-meta', 'postgrest', 'realtime', 'storage-api', 'studio', 'supavisor', 'vector')
$ExcludedServices = 'edge-runtime,gotrue,imgproxy,kong,logflare,mailpit,postgres-meta,postgrest,realtime,storage-api,studio,supavisor,vector'
$InitTimeoutSeconds = 60
$StartTimeoutSeconds = 300
$BaselineTimeoutSeconds = 300
$ExportTimeoutSeconds = 600
$RestoreTimeoutSeconds = 600
$ValidationTimeoutSeconds = 300
$CleanupTimeoutSeconds = 120

if (!(Test-Path -LiteralPath $SupabaseCli)) {
    throw "Supabase CLI local nao encontrada em $SupabaseCli"
}

$NodeImageId = @(docker image ls --filter 'reference=node:20' --format '{{.ID}}' | Select-Object -First 1)[0]
$PostgresImageId = @(docker image ls --filter 'reference=postgres:17' --format '{{.ID}}' | Select-Object -First 1)[0]
if (!$NodeImageId -or !$PostgresImageId) {
    throw 'Imagens locais node:20 e postgres:17 sao obrigatorias; pull nao autorizado.'
}

function Invoke-External {
    param(
        [string]$FilePath,
        [string[]]$Arguments,
        [int]$TimeoutSeconds,
        [int[]]$AllowedExitCodes = @(0),
        [string]$WorkingDirectory = $RepoRoot,
        [switch]$SuppressOutput,
        [string]$StdoutFile,
        [string]$DisplayName
    )

    function ConvertTo-ProcessArgument {
        param([string]$Value)

        if ($Value -notmatch '[\s"]') { return $Value }
        return '"' + ($Value -replace '"', '\"') + '"'
    }

    $resolvedFilePath = $FilePath
    $resolvedArguments = @($Arguments)
    $extension = [System.IO.Path]::GetExtension($FilePath)

    if ($extension -in @('.cmd', '.bat')) {
        $resolvedFilePath = $Env:ComSpec
        $batchCommand = @('call', $FilePath) + $Arguments
        $resolvedArguments = @('/d', '/s', '/c', ($batchCommand -join ' '))
    }

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $resolvedFilePath
    $startInfo.Arguments = (($resolvedArguments | ForEach-Object { ConvertTo-ProcessArgument ([string]$_) }) -join ' ')
    $startInfo.WorkingDirectory = $WorkingDirectory
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo

    if (!$process.Start()) {
        throw "Nao foi possivel iniciar: $FilePath"
    }

    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $exited = $process.WaitForExit($TimeoutSeconds * 1000)

    if (!$exited) {
        $startedProcessId = $process.Id
        try {
            & "$Env:SystemRoot\System32\taskkill.exe" /PID $startedProcessId /T /F *> $null
            if ($LASTEXITCODE -ne 0 -and !$process.HasExited) {
                $process.Kill()
            }
        } catch {
            try { $process.Kill() } catch { }
        }

        if (!$process.WaitForExit(10000)) {
            throw "Nao foi possivel encerrar o processo $startedProcessId apos timeout"
        }
        $process.WaitForExit()
        $stdout = $stdoutTask.Result
        $stderr = $stderrTask.Result
        if ($StdoutFile) { [System.IO.File]::WriteAllText($StdoutFile, $stdout) }
        if (!$SuppressOutput -and $stdout) { [Console]::Out.Write($stdout) }
        if (!$SuppressOutput -and $stderr) { [Console]::Error.Write($stderr) }

        $safeCommandName = $(if ($DisplayName) { $DisplayName } else { $FilePath })
        $timeoutException = New-Object System.TimeoutException("Timeout de ${TimeoutSeconds}s: $safeCommandName")
        $timeoutException.Data['ProcessId'] = $startedProcessId
        throw $timeoutException
    }

    $process.WaitForExit()
    $stdout = $stdoutTask.Result
    $stderr = $stderrTask.Result
    if ($StdoutFile) { [System.IO.File]::WriteAllText($StdoutFile, $stdout) }
    if (!$SuppressOutput -and $stdout) { [Console]::Out.Write($stdout) }
    if (!$SuppressOutput -and $stderr) { [Console]::Error.Write($stderr) }

    if ($null -eq $process.ExitCode) {
        throw "Processo encerrou sem exit code numerico: $FilePath"
    }

    $exitCode = [int]$process.ExitCode
    if ($AllowedExitCodes -notcontains $exitCode) {
        $safeCommandName = $(if ($DisplayName) { $DisplayName } else { "$FilePath $($Arguments -join ' ')" })
        throw "Comando falhou com exit code ${exitCode}: $safeCommandName"
    }

    return $exitCode
}

function Run-Node {
    param(
        [string]$ScriptPath,
        [string]$TargetDbName,
        [string]$HostDbUrl,
        [string]$HostDbPort,
        [int]$TimeoutSeconds
    )

    $EnvNetwork = "lab_net_$Timestamp"
    $Env:DB_URL = $HostDbUrl
    $Env:DB_PORT = $HostDbPort
    $Env:CONTAINER_NAME = $TargetDbName
    $Env:DUMP_DIR = $DUMP_DIR
    $Env:HOST_DUMP_DIR = $DUMP_DIR
    $Env:DB_NETWORK = $EnvNetwork
    $Env:REHEARSAL_ID = $Timestamp
    $Env:STEP_TIMEOUT_MS = ($TimeoutSeconds * 1000).ToString()
    $Env:FIXTURES_ONLY_DIAGNOSTIC = $(if ($FixturesOnlyDiagnostic) { '1' } else { '0' })

    Invoke-External -FilePath 'node' -Arguments @($ScriptPath) -TimeoutSeconds $TimeoutSeconds -WorkingDirectory $RepoRoot | Out-Null
}

function Run-NodeInternal {
    param(
        [string]$ScriptPath,
        [string]$TargetDbName,
        [string]$Mode,
        [int]$TimeoutSeconds
    )

    $NodeContainerName = "phase2j_${Mode}_$Timestamp"
    $DockerArguments = @(
        'run', '--rm', '--pull=never',
        '--name', $NodeContainerName,
        '--label', "phase2j.rehearsal=$Timestamp",
        '-v', "${RepoRoot}:/app:ro",
        '-v', "${DUMP_DIR}:/dump",
        '-w', '/app',
        '--network', "lab_net_$Timestamp",
        '-e', "DB_URL=postgresql://postgres:postgres@${TargetDbName}:5432/postgres",
        '-e', 'DB_PORT=5432',
        '-e', "CONTAINER_NAME=$TargetDbName",
        '-e', 'DUMP_DIR=/dump',
        '-e', 'HOST_DUMP_DIR=/dump',
        '-e', "DB_NETWORK=lab_net_$Timestamp",
        '-e', "REHEARSAL_ID=$Timestamp",
        '-e', "STEP_TIMEOUT_MS=$($TimeoutSeconds * 1000)"
    )

    if ($Mode -eq 'connection_probe') {
        $DockerArguments += @('-e', 'INTERNAL_CONNECTION_PROBE=1')
    }

    $DockerArguments += @($NodeImageId, 'node', $ScriptPath)
    Invoke-External -FilePath 'docker' -Arguments $DockerArguments -TimeoutSeconds $TimeoutSeconds -DisplayName "Node interno: $Mode" | Out-Null
}

function Start-CoordinatedInternalExport {
    param([string]$TargetDbName)

    $NodeContainerName = "phase2j_export_$Timestamp"
    $ContainerIdFile = Join-Path $DUMP_DIR 'node-export-container-id.txt'
    $DockerArguments = @(
        'run', '-d', '--pull=never',
        '--name', $NodeContainerName,
        '--label', "phase2j.rehearsal=$Timestamp",
        '-v', "${RepoRoot}:/app:ro",
        '-v', "${DUMP_DIR}:/dump",
        '-w', '/app',
        '--network', "lab_net_$Timestamp",
        '-e', "DB_URL=postgresql://postgres:postgres@${TargetDbName}:5432/postgres",
        '-e', 'DB_PORT=5432',
        '-e', "CONTAINER_NAME=$TargetDbName",
        '-e', 'DUMP_DIR=/dump',
        '-e', 'HOST_DUMP_DIR=/dump',
        '-e', "DB_NETWORK=lab_net_$Timestamp",
        '-e', "REHEARSAL_ID=$Timestamp",
        '-e', "STEP_TIMEOUT_MS=$($ExportTimeoutSeconds * 1000)",
        '-e', 'INTERNAL_EXPORT_COORDINATED=1',
        $NodeImageId, 'node', 'tests/backup/01_export.js'
    )

    Invoke-External -FilePath 'docker' -Arguments $DockerArguments -TimeoutSeconds 60 -SuppressOutput -StdoutFile $ContainerIdFile -DisplayName 'iniciar exportador Node interno' | Out-Null
    return $NodeContainerName
}

function Wait-CoordinatedFile {
    param(
        [string]$Path,
        [string]$ContainerName,
        [int]$TimeoutSeconds
    )

    $Deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $Deadline) {
        if (Test-Path -LiteralPath $Path) { return }

        $State = docker inspect --format '{{.State.Status}}' $ContainerName 2>$null
        if ($LASTEXITCODE -ne 0) { throw "Nao foi possivel inspecionar $ContainerName" }
        if ($State -in @('exited', 'dead')) {
            Invoke-External -FilePath 'docker' -Arguments @('logs', $ContainerName) -TimeoutSeconds 30 -DisplayName 'logs do exportador Node interno' | Out-Null
            $ExitCode = docker inspect --format '{{.State.ExitCode}}' $ContainerName
            throw "Exportador Node encerrou antes de criar $Path; exit code $ExitCode"
        }

        Start-Sleep -Milliseconds 250
    }

    throw "Timeout aguardando $Path"
}

function Wait-InternalNodeExit {
    param(
        [string]$ContainerName,
        [int]$TimeoutSeconds
    )

    $Deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $State = docker inspect --format '{{.State.Status}}' $ContainerName 2>$null
        if ($LASTEXITCODE -ne 0) { throw "Nao foi possivel inspecionar $ContainerName" }
        if ($State -in @('exited', 'dead')) { break }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $Deadline)

    if ($State -notin @('exited', 'dead')) {
        throw "Timeout aguardando encerramento de $ContainerName"
    }

    Invoke-External -FilePath 'docker' -Arguments @('logs', $ContainerName) -TimeoutSeconds 30 -DisplayName 'logs do exportador Node interno' | Out-Null
    $ExitCode = [int](docker inspect --format '{{.State.ExitCode}}' $ContainerName)
    Invoke-External -FilePath 'docker' -Arguments @('rm', $ContainerName) -TimeoutSeconds 30 -SuppressOutput -DisplayName 'remover exportador Node interno' | Out-Null
    if ($ExitCode -ne 0) { throw "Exportador Node interno falhou com exit code $ExitCode" }
}

function Write-LabEvidence {
    param(
        [string]$ContainerName,
        [string]$Since
    )

    Write-Host 'EVIDENCE container_state_begin'
    try {
        Invoke-External -FilePath 'docker' -Arguments @('inspect', '--format', 'status={{.State.Status}} running={{.State.Running}} restarting={{.State.Restarting}} oom_killed={{.State.OOMKilled}} exit_code={{.State.ExitCode}} restart_count={{.RestartCount}}', $ContainerName) -TimeoutSeconds 30 | Out-Null
    } catch {
        Write-Host "EVIDENCE container_inspect_error=$($_.Exception.Message)"
    }

    try {
        Invoke-External -FilePath 'docker' -Arguments @('exec', $ContainerName, 'pg_isready', '-U', 'postgres') -TimeoutSeconds 30 | Out-Null
        Write-Host 'EVIDENCE pg_isready exit=0'
    } catch {
        Write-Host "EVIDENCE pg_isready_error=$($_.Exception.Message)"
    }

    try {
        Invoke-External -FilePath 'docker' -Arguments @('exec', $ContainerName, 'psql', '-At', '-U', 'postgres', '-c', "SELECT pid, state, COALESCE(wait_event_type, ''), COALESCE(wait_event, '') FROM pg_stat_activity WHERE application_name = 'phase2j-fixtures-diagnostic';") -TimeoutSeconds 30 | Out-Null
    } catch {
        Write-Host "EVIDENCE pg_stat_activity_error=$($_.Exception.Message)"
    }

    Write-Host 'EVIDENCE postgres_logs_begin'
    try {
        Invoke-External -FilePath 'docker' -Arguments @('logs', '--since', $Since, '--tail', '200', $ContainerName) -TimeoutSeconds 30 | Out-Null
    } catch {
        Write-Host "EVIDENCE postgres_logs_error=$($_.Exception.Message)"
    }
    Write-Host 'EVIDENCE postgres_logs_end'
}

$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"

$DUMP_DIR = "C:\MeuChamado-Backups\Exec_$Timestamp"
$Env:DUMP_DIR = $DUMP_DIR

Write-Host "=========================================="
Write-Host " FASE 2J - ENSAIO REPRODUZIVEL DE BACKUP "
Write-Host " Execucao ID: $Timestamp "
Write-Host "=========================================="

if (!$FixturesOnlyDiagnostic -and !$InternalNetworkRehearsal) {
Write-Host "Validando CLI local e nomes aceitos por --exclude..."
$VersionExit = Invoke-External -FilePath $SupabaseCli -Arguments @('--version') -TimeoutSeconds 30
if ($VersionExit -ne 0) { throw "Probe supabase --version retornou $VersionExit" }
Write-Host 'PROBE supabase_version exit=0'

$RequestedServices = $ExcludedServices.Split(',')
$UnknownServices = @($RequestedServices | Where-Object { $AcceptedServices -notcontains $_ })
if ($UnknownServices.Count -gt 0) {
    throw "Servicos invalidos em --exclude: $($UnknownServices -join ', ')"
}
$ExcludeParseExit = Invoke-External -FilePath $SupabaseCli -Arguments @('start', '--exclude', $ExcludedServices, '--help') -TimeoutSeconds 30
if ($ExcludeParseExit -ne 0) { throw "Parsing de --exclude retornou $ExcludeParseExit" }
Write-Host "--exclude validado localmente: $ExcludedServices"

$ExitSeven = Invoke-External -FilePath $Env:ComSpec -Arguments @('/d', '/s', '/c', 'exit 7') -TimeoutSeconds 30 -AllowedExitCodes @(7)
if ($ExitSeven -ne 7) { throw "Probe controlado deveria retornar 7, retornou $ExitSeven" }
Write-Host 'PROBE controlled_exit exit=7'

$Sentinel = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-Command', 'Start-Sleep -Seconds 30') -WindowStyle Hidden -PassThru
try {
    $TimedOut = $false
    try {
        Invoke-External -FilePath 'powershell.exe' -Arguments @('-NoProfile', '-Command', 'Start-Sleep -Seconds 30') -TimeoutSeconds 1 | Out-Null
    } catch [System.TimeoutException] {
        $TimedOut = $true
        $TimedOutProcessId = [int]$_.Exception.Data['ProcessId']
        Start-Sleep -Milliseconds 200
        if (Get-Process -Id $TimedOutProcessId -ErrorAction SilentlyContinue) {
            throw "Probe de timeout deixou o processo $TimedOutProcessId ativo"
        }
    }

    if (!$TimedOut) { throw 'Probe de timeout nao gerou TimeoutException' }
    if ($Sentinel.HasExited) { throw 'Probe de timeout encerrou processo sentinela nao pertencente ao executor' }
    Write-Host 'PROBE timeout target_stopped=true sentinel_preserved=true'
} finally {
    if (!$Sentinel.HasExited) {
        Stop-Process -Id $Sentinel.Id -Force
        $Sentinel.WaitForExit()
    }
}
} else {
    if ($FixturesOnlyDiagnostic) {
        Write-Host 'Modo diagnostico: somente Lab A, baseline e fixtures.'
    } else {
        Write-Host 'Modo ensaio: transporte Node/PostgreSQL exclusivamente pela rede interna.'
    }
}

New-Item -ItemType Directory -Path $DUMP_DIR -Force | Out-Null

$LabAName = "lab_a_$Timestamp"
$LabBName = "lab_b_$Timestamp"
$LabADir = Join-Path $DUMP_DIR $LabAName
$LabBDir = Join-Path $DUMP_DIR $LabBName
$EvidenceCaptured = $false

try {
    Write-Host "`n>>> [1/5] Preparando Lab A (Origem com Baseline)..."
    New-Item -ItemType Directory -Path $LabADir -Force | Out-Null
    Invoke-External -FilePath $SupabaseCli -Arguments @('init', '--yes') -TimeoutSeconds $InitTimeoutSeconds -WorkingDirectory $LabADir | Out-Null

    # Configure custom ports to avoid conflicts with main project
    $ConfigPath = Join-Path $LabADir "supabase\config.toml"
    $config = Get-Content $ConfigPath -Raw
    $config = $config -replace 'port = 54321', "port = 54331"
    $config = $config -replace 'port = 54322', "port = 54332"
    $config = $config -replace 'shadow_port = 54320', "shadow_port = 54330"
    $config = $config -replace 'port = 54329', "port = 54339"
    $config = $config -replace 'port = 54323', "port = 54333"
    $config = $config -replace 'port = 54324', "port = 54334"
    $config = $config -replace 'inspector_port = 8083', "inspector_port = 8084"
    $config = $config -replace 'port = 54327', "port = 54337"
    Set-Content -Path $ConfigPath -Value $config

    # Do not copy migrations, so it starts completely blank and fast. We will apply baseline manually.
    $LabEvidenceSince = (Get-Date).ToUniversalTime().ToString('o')
    Invoke-External -FilePath $SupabaseCli -Arguments @('start', '--exclude', $ExcludedServices) -TimeoutSeconds $StartTimeoutSeconds -WorkingDirectory $LabADir -SuppressOutput | Out-Null

    $Env:CONTAINER_NAME = "supabase_db_$LabAName"
    $Env:DB_URL = "postgresql://postgres:postgres@127.0.0.1:54332/postgres"
    $Env:DB_PORT = "54332"

    Write-Host "Isolando rede externa do Lab A e testando conectividade..."
    Invoke-External -FilePath 'docker' -Arguments @('network', 'create', '--internal', "lab_net_$Timestamp") -TimeoutSeconds 60 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('network', 'connect', "lab_net_$Timestamp", "supabase_db_$LabAName") -TimeoutSeconds 60 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('network', 'disconnect', "supabase_network_$LabAName", "supabase_db_$LabAName") -TimeoutSeconds 60 | Out-Null

    # Prove curl works, then prove it fails
    Invoke-External -FilePath 'docker' -Arguments @('exec', "supabase_db_$LabAName", 'curl', '--version') -TimeoutSeconds 30 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('exec', "supabase_db_$LabAName", 'curl', '-I', '--connect-timeout', '2', 'https://1.1.1.1') -TimeoutSeconds 30 -AllowedExitCodes @(7, 28) | Out-Null

    if ($InternalNetworkRehearsal) {
        Write-Host 'Validando cliente Node interno: connect + SELECT 1...'
        Run-NodeInternal 'tests/backup/01_export.js' "supabase_db_$LabAName" 'connection_probe' 60
        Write-Host 'RESULT internal_connection_probe exit=0'
    }

    Write-Host "Applying baseline schema to Lab A..."
    $BaselinePath = Join-Path $RepoRoot 'schema_remoto.sql'
    Invoke-External -FilePath 'docker' -Arguments @('cp', $BaselinePath, "supabase_db_${LabAName}:/tmp/schema_remoto.sql") -TimeoutSeconds 60 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('exec', "supabase_db_$LabAName", 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-f', '/tmp/schema_remoto.sql') -TimeoutSeconds $BaselineTimeoutSeconds | Out-Null
    Write-Host 'RESULT baseline exit=0'

    Write-Host "`n>>> [2/5] Rodando Exportacao e Filtro de TOC..."
    if ($InternalNetworkRehearsal) {
        $ExportNodeContainer = $null
        try {
            $ExportNodeContainer = Start-CoordinatedInternalExport "supabase_db_$LabAName"
            $SnapshotReadyPath = Join-Path $DUMP_DIR 'snapshot.ready.json'
            Wait-CoordinatedFile -Path $SnapshotReadyPath -ContainerName $ExportNodeContainer -TimeoutSeconds 120

            $SnapshotData = Get-Content -LiteralPath $SnapshotReadyPath -Raw | ConvertFrom-Json
            $SnapshotId = [string]$SnapshotData.snapId
            if (!$SnapshotId) { throw 'Exportador Node nao forneceu snapshot ID' }

            Invoke-External -FilePath 'docker' -Arguments @('run', '--rm', '--pull=never', '--label', "phase2j.rehearsal=$Timestamp", '-v', "${DUMP_DIR}:/dump", '--network', "lab_net_$Timestamp", '-e', 'PGPASSWORD=postgres', $PostgresImageId, 'pg_dump', '-h', "supabase_db_$LabAName", '-p', '5432', '-U', 'postgres', '-d', 'postgres', '-F', 'c', "--snapshot=$SnapshotId", '-f', '/dump/prod_snapshot.backup') -TimeoutSeconds $ExportTimeoutSeconds -DisplayName 'pg_dump interno com snapshot' | Out-Null
            Write-Host 'RESULT dump exit=0 snapshot_open=true'

            $TocPath = Join-Path $DUMP_DIR 'restauracao.list'
            Invoke-External -FilePath 'docker' -Arguments @('run', '--rm', '--pull=never', '--label', "phase2j.rehearsal=$Timestamp", '-v', "${DUMP_DIR}:/dump", '--network', "lab_net_$Timestamp", $PostgresImageId, 'pg_restore', '-l', '/dump/prod_snapshot.backup') -TimeoutSeconds $ExportTimeoutSeconds -SuppressOutput -StdoutFile $TocPath -DisplayName 'pg_restore interno para TOC' | Out-Null
            [System.IO.File]::WriteAllText((Join-Path $DUMP_DIR 'dump.complete'), 'ok')

            Wait-InternalNodeExit -ContainerName $ExportNodeContainer -TimeoutSeconds $ExportTimeoutSeconds
            $ExportNodeContainer = $null
        } catch {
            [System.IO.File]::WriteAllText((Join-Path $DUMP_DIR 'dump.failed'), $_.Exception.Message)
            if ($ExportNodeContainer) {
                try { Wait-InternalNodeExit -ContainerName $ExportNodeContainer -TimeoutSeconds 30 } catch { }
            }
            Write-LabEvidence -ContainerName "supabase_db_$LabAName" -Since $LabEvidenceSince
            $EvidenceCaptured = $true
            throw
        }
    } else {
        try {
            Run-Node "tests/backup/01_export.js" "supabase_db_$LabAName" $Env:DB_URL "54332" $ExportTimeoutSeconds
        } catch {
            Write-LabEvidence -ContainerName "supabase_db_$LabAName" -Since $LabEvidenceSince
            $EvidenceCaptured = $true
            throw
        }
    }

    if ($FixturesOnlyDiagnostic) {
        Write-Host 'RESULT fixtures exit=0'
        Write-LabEvidence -ContainerName "supabase_db_$LabAName" -Since $LabEvidenceSince
        Write-Host 'Diagnostico Lab A concluido; dump, Lab B e restore nao serao executados.'
        return
    }

    Write-Host 'RESULT fixtures_dump exit=0'

    Write-Host "`n>>> [3/5] Preparando Lab B (Destino Limpo)..."
    New-Item -ItemType Directory -Path $LabBDir -Force | Out-Null
    Invoke-External -FilePath $SupabaseCli -Arguments @('init', '--yes') -TimeoutSeconds $InitTimeoutSeconds -WorkingDirectory $LabBDir | Out-Null

    $ConfigPath = Join-Path $LabBDir "supabase\config.toml"
    $config = Get-Content $ConfigPath -Raw
    $config = $config -replace 'port = 54321', "port = 54341"
    $config = $config -replace 'port = 54322', "port = 54342"
    $config = $config -replace 'shadow_port = 54320', "shadow_port = 54340"
    $config = $config -replace 'port = 54329', "port = 54349"
    $config = $config -replace 'port = 54323', "port = 54343"
    $config = $config -replace 'port = 54324', "port = 54344"
    $config = $config -replace 'inspector_port = 8083', "inspector_port = 8085"
    $config = $config -replace 'port = 54327', "port = 54347"
    Set-Content -Path $ConfigPath -Value $config

    $LabBEvidenceSince = (Get-Date).ToUniversalTime().ToString('o')
    Invoke-External -FilePath $SupabaseCli -Arguments @('start', '--exclude', $ExcludedServices) -TimeoutSeconds $StartTimeoutSeconds -WorkingDirectory $LabBDir -SuppressOutput | Out-Null

    $Env:DB_URL = "postgresql://postgres:postgres@127.0.0.1:54342/postgres"

    Write-Host "Isolando rede externa do Lab B e testando conectividade..."
    Invoke-External -FilePath 'docker' -Arguments @('network', 'connect', "lab_net_$Timestamp", "supabase_db_$LabBName") -TimeoutSeconds 60 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('network', 'disconnect', "supabase_network_$LabBName", "supabase_db_$LabBName") -TimeoutSeconds 60 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('exec', "supabase_db_$LabBName", 'curl', '--version') -TimeoutSeconds 30 | Out-Null
    Invoke-External -FilePath 'docker' -Arguments @('exec', "supabase_db_$LabBName", 'curl', '-I', '--connect-timeout', '2', 'https://1.1.1.1') -TimeoutSeconds 30 -AllowedExitCodes @(7, 28) | Out-Null

    Write-Host "`n>>> [4/5] Executando Restauro Seletivo no Lab B..."
    Invoke-External -FilePath 'docker' -Arguments @('run', '--rm', '--pull=never', '--label', "phase2j.rehearsal=$Timestamp", '-v', "${DUMP_DIR}:/dump", '--network', "lab_net_$Timestamp", '-e', 'PGPASSWORD=postgres', $PostgresImageId, 'pg_restore', '-h', "supabase_db_$LabBName", '-p', '5432', '-U', 'postgres', '-d', 'postgres', '-F', 'c', '-e', '--single-transaction', '--no-owner', '--no-acl', '--use-list=/dump/restauracao_filtrada.list', '/dump/prod_snapshot.backup') -TimeoutSeconds $RestoreTimeoutSeconds -DisplayName 'pg_restore interno de dados' | Out-Null
    Write-Host 'RESULT restore_data exit=0'

    Write-Host "Recompondo Owners e ACLs..."
    Invoke-External -FilePath 'docker' -Arguments @('run', '--rm', '--pull=never', '--label', "phase2j.rehearsal=$Timestamp", '-v', "${DUMP_DIR}:/dump", '--network', "lab_net_$Timestamp", '-e', 'PGPASSWORD=postgres', $PostgresImageId, 'pg_restore', '-h', "supabase_db_$LabBName", '-p', '5432', '-U', 'postgres', '-d', 'postgres', '-F', 'c', '-e', '--single-transaction', '--use-list=/dump/acls_owners.list', '/dump/prod_snapshot.backup') -TimeoutSeconds $RestoreTimeoutSeconds -DisplayName 'pg_restore interno de ACLs' | Out-Null
    Write-Host 'RESULT restore_acls exit=0'

    Write-Host "`n>>> [5/5] Validando RLS, ACLs e Contagens no Lab B..."
    if ($InternalNetworkRehearsal) {
        Run-NodeInternal 'tests/backup/02_validate.js' "supabase_db_$LabBName" 'validation' $ValidationTimeoutSeconds
    } else {
        Run-Node "tests/backup/02_validate.js" "supabase_db_$LabBName" $Env:DB_URL "54342" $ValidationTimeoutSeconds
    }
    Write-Host 'RESULT counts_acls_rls exit=0'

    Write-Host "Ensaio concluido com sucesso!"

} catch {
    Write-Host "FIRST_FAILURE $($_.Exception.Message)"
    if (!$EvidenceCaptured) {
        $LabAContainer = "supabase_db_$LabAName"
        $LabBContainer = "supabase_db_$LabBName"
        if (docker ps -a --filter "name=^/${LabAContainer}$" --format '{{.Names}}') {
            Write-LabEvidence -ContainerName $LabAContainer -Since $LabEvidenceSince
        }
        if (docker ps -a --filter "name=^/${LabBContainer}$" --format '{{.Names}}') {
            Write-LabEvidence -ContainerName $LabBContainer -Since $LabBEvidenceSince
        }
    }
    throw
} finally {
    Write-Host "`n>>> [LIMPEZA] Desfazendo recursos descartaveis da execucao $Timestamp..."
    try {
        $TransientContainers = @(docker ps -aq --filter "label=phase2j.rehearsal=$Timestamp")
        if ($TransientContainers.Count -gt 0) {
            Invoke-External -FilePath 'docker' -Arguments (@('rm', '-f') + $TransientContainers) -TimeoutSeconds $CleanupTimeoutSeconds | Out-Null
        }
    } catch {
        Write-Warning "Falha ao remover containers transitorios: $($_.Exception.Message)"
    }
    if (Test-Path $LabADir) {
        try {
            Invoke-External -FilePath $SupabaseCli -Arguments @('stop', '--workdir', $LabADir, '--no-backup') -TimeoutSeconds $CleanupTimeoutSeconds | Out-Null
        } catch {
            Write-Warning "Falha ao parar Lab A: $($_.Exception.Message)"
        }
    }
    if (Test-Path $LabBDir) {
        try {
            Invoke-External -FilePath $SupabaseCli -Arguments @('stop', '--workdir', $LabBDir, '--no-backup') -TimeoutSeconds $CleanupTimeoutSeconds | Out-Null
        } catch {
            Write-Warning "Falha ao parar Lab B: $($_.Exception.Message)"
        }
    }
    # Clean up the internal network
    try {
        $InternalNetwork = "lab_net_$Timestamp"
        $NetworkId = docker network ls --filter "name=^${InternalNetwork}$" --format "{{.ID}}" 2>$null
        if ($LASTEXITCODE -eq 0 -and $NetworkId) {
            Invoke-External -FilePath 'docker' -Arguments @('network', 'rm', $InternalNetwork) -TimeoutSeconds $CleanupTimeoutSeconds | Out-Null
        }
    } catch {
        Write-Warning "Falha ao remover rede interna: $($_.Exception.Message)"
    }
    # Remove ONLY the execution directory
    Remove-Item $DUMP_DIR -Force -Recurse -ErrorAction SilentlyContinue
}
