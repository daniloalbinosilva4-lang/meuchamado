[CmdletBinding()]
param(
    [switch]$ValidateLocalOnly,
    [string]$RepoRoot = 'C:\Projetos\Meu-Chamado-Codex',
    [string]$RunDirectory = 'C:\MeuChamado-Backups\Prod_20261007_134318',
    [string]$CredentialPath = 'C:\MeuChamado-Backups\.credentials\production-backup.pgpass',
    [string]$CaPath = 'C:\MeuChamado-Backups\.credentials\prod-ca-2021.crt'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PostgresImage = 'sha256:ae69c452f483507a6b99fb654cf93aad7fe156ffd2c56247707eef4e36d3c12b'
$NodeImage = 'sha256:8f693eaa7e0a8e71560c9a82b55fd54c2ae920a2ba5d2cde28bac7d1c01c9ba5'
$ExpectedCaSha256 = '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA'
$RunId = (Split-Path -Leaf $RunDirectory) -replace '^Prod_', ''
$Label = "phase2j.production-backup=$RunId"
$CredentialVolume = "meuchamado_backup_credentials_$RunId"
$Coordinator = "meuchamado_backup_coordinator_$RunId"
$DumpJob = "meuchamado_pg_dump_$RunId"
$PreflightJob = "meuchamado_backup_preflight_$RunId"
$MountProbe = "meuchamado_backup_mount_probe_$RunId"
$FakeCredential = Join-Path $RunDirectory '.production-backup-preflight.pgpass'

$PrimaryError = $null
$CleanupErrors = [System.Collections.Generic.List[string]]::new()
$CreatedCredentialVolume = $false
$CreatedCoordinator = $false
$CreatedMountProbe = $false
$Success = $false
$ExitCodes = [ordered]@{}
$Result = [ordered]@{}
$DbHost = $null
$DbUser = $null
$SnapshotId = $null

function Invoke-DockerRaw {
    param([string[]]$Arguments)

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = @(& docker @Arguments 2>&1 | ForEach-Object { [string]$_ })
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }

    [pscustomobject]@{ ExitCode = $exitCode; Output = $output }
}

function Invoke-DockerChecked {
    param([string[]]$Arguments, [string]$Step)

    $result = Invoke-DockerRaw -Arguments $Arguments
    if ($result.ExitCode -ne 0) {
        throw "$Step falhou com exit code $($result.ExitCode). $($result.Output -join ' | ')"
    }
    $result
}

function Get-ExactContainerIds {
    param([string]$Name)

    $result = Invoke-DockerRaw -Arguments @('ps', '-aq', '--filter', "name=^/$Name$")
    if ($result.ExitCode -ne 0) {
        throw "Falha ao consultar container $Name (exit $($result.ExitCode))"
    }
    @($result.Output | Where-Object { $_ })
}

function Remove-ContainerIfPresent {
    param([string]$Name, [System.Collections.Generic.List[string]]$Errors)

    try {
        foreach ($id in @(Get-ExactContainerIds -Name $Name)) {
            $remove = Invoke-DockerRaw -Arguments @('rm', '-f', $id)
            if ($remove.ExitCode -ne 0) {
                $Errors.Add("container-${Name}:$($remove.ExitCode)")
            }
        }
    } catch {
        $Errors.Add("container-${Name}:$($_.Exception.Message)")
    }
}

function Remove-VolumeIfPresent {
    param([string]$Name, [System.Collections.Generic.List[string]]$Errors)

    try {
        $list = Invoke-DockerRaw -Arguments @('volume', 'ls', '--filter', "name=^$Name$", '--format', '{{.Name}}')
        if ($list.ExitCode -ne 0) {
            $Errors.Add("volume-query-${Name}:$($list.ExitCode)")
            return
        }
        if (@($list.Output | Where-Object { $_ -eq $Name }).Count -eq 1) {
            $remove = Invoke-DockerRaw -Arguments @('volume', 'rm', $Name)
            if ($remove.ExitCode -ne 0) {
                $Errors.Add("volume-${Name}:$($remove.ExitCode)")
            }
        }
    } catch {
        $Errors.Add("volume-${Name}:$($_.Exception.Message)")
    }
}

function ConvertTo-SafeDatabaseMessage {
    param([string]$Message)

    $safe = $Message
    if ($DbHost) { $safe = $safe -replace [regex]::Escape($DbHost), '<db-host>' }
    if ($DbUser) { $safe = $safe -replace [regex]::Escape($DbUser), '<db-user>' }
    $safe
}

function Assert-CaCertificate {
    if (-not (Test-Path -LiteralPath $CaPath -PathType Leaf)) {
        throw 'CA oficial não encontrada'
    }

    $certificate = New-Object Security.Cryptography.X509Certificates.X509Certificate2($CaPath)
    $fingerprint = $certificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256)
    $basicConstraints = @($certificate.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.19' })
    $keyUsage = @($certificate.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.15' })
    $isCa = $basicConstraints.Count -eq 1 -and
        ([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]$basicConstraints[0]).CertificateAuthority
    $keyFlags = if ($keyUsage.Count -eq 1) {
        ([Security.Cryptography.X509Certificates.X509KeyUsageExtension]$keyUsage[0]).KeyUsages
    } else {
        [Security.Cryptography.X509Certificates.X509KeyUsageFlags]0
    }
    $canSign = ($keyFlags -band [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign) -ne 0

    if (
        $fingerprint -ne $ExpectedCaSha256 -or
        $certificate.Subject -ne $certificate.Issuer -or
        -not $isCa -or
        -not $canSign -or
        [DateTime]::UtcNow -lt $certificate.NotBefore.ToUniversalTime() -or
        [DateTime]::UtcNow -gt $certificate.NotAfter.ToUniversalTime()
    ) {
        throw 'CA oficial não corresponde à raiz validada'
    }
}

function Assert-EmptyRunDirectory {
    if (-not (Test-Path -LiteralPath $RunDirectory -PathType Container)) {
        throw 'Diretório definitivo não encontrado'
    }
    if (@(Get-ChildItem -LiteralPath $RunDirectory -Force).Count -ne 0) {
        throw 'Diretório definitivo não está vazio'
    }
}

function Stage-Credential {
    param([string]$SourcePath)

    Invoke-DockerChecked -Step 'criação do volume de credencial' -Arguments @(
        'volume', 'create', '--label', $Label, $CredentialVolume
    ) | Out-Null
    $script:CreatedCredentialVolume = $true

    $copyCommand = 'umask 077; cp /input/pgpass /run/credentials/pgpass; chmod 600 /run/credentials/pgpass'
    Invoke-DockerChecked -Step 'cópia binária da credencial' -Arguments @(
        'run', '--rm', '--pull=never', '--label', $Label,
        '--mount', "type=bind,src=$SourcePath,dst=/input/pgpass,readonly",
        '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials",
        '--entrypoint', 'sh', $PostgresImage, '-ceu', $copyCommand
    ) | Out-Null

    $sourceHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $SourcePath).Hash.ToLowerInvariant()
    $volumeHashResult = Invoke-DockerChecked -Step 'hash da credencial no volume' -Arguments @(
        'run', '--rm', '--pull=never', '--label', $Label,
        '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly",
        '--entrypoint', 'sha256sum', $PostgresImage, '/run/credentials/pgpass'
    )
    $volumeHash = (($volumeHashResult.Output[-1]).Trim() -split '\s+')[0].ToLowerInvariant()
    if ($sourceHash -ne $volumeHash) { throw 'Cópia binária da credencial divergiu da origem' }

    $stat = Invoke-DockerChecked -Step 'permissões Linux da credencial' -Arguments @(
        'run', '--rm', '--pull=never', '--label', $Label,
        '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly",
        '--entrypoint', 'stat', $PostgresImage, '-c', '%a|%u|%g', '/run/credentials/pgpass'
    )
    if (($stat.Output[-1]).Trim() -ne '600|0|0') {
        throw 'Credencial no volume não está 0600 root:root'
    }
}

function Invoke-LocalValidation {
    $fakePassword = 'fictitious-only:escape\validation'
    $escapedPassword = $fakePassword.Replace('\', '\\').Replace(':', '\:')
    $line = "fake.pooler.supabase.com:5432:postgres:postgres.fake:$escapedPassword"
    [IO.File]::WriteAllText($FakeCredential, $line + "`n", (New-Object Text.UTF8Encoding($false)))
    $fakePassword = $null
    $escapedPassword = $null
    $line = $null

    Stage-Credential -SourcePath $FakeCredential

    $common = @(
        'run', '--rm', '--pull=never', '--label', $Label,
        '--mount', "type=bind,src=$RepoRoot,dst=/workspace,readonly",
        '--mount', "type=bind,src=$RunDirectory,dst=/backup",
        '--mount', "type=bind,src=$CaPath,dst=/run/ca/prod-ca-2021.crt,readonly",
        '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly",
        '--workdir', '/workspace',
        '--env', 'PGHOST=fake.pooler.supabase.com',
        '--env', 'PGPORT=5432',
        '--env', 'PGDATABASE=postgres',
        '--env', 'PGUSER=postgres.fake',
        '--env', 'PGPASSFILE=/run/credentials/pgpass',
        '--env', 'PGSSLMODE=verify-full',
        '--env', 'PGSSLROOTCERT=/run/ca/prod-ca-2021.crt',
        '--env', "BACKUP_CA_SHA256=$ExpectedCaSha256",
        '--env', 'BACKUP_DIR=/backup',
        '--env', 'BACKUP_VALIDATE_CONFIG_ONLY=1',
        '--env', 'DATABASE_URL=postgresql://ignored.invalid/ignored',
        $NodeImage, 'node', 'tests/backup/03_production_snapshot.js'
    )
    Invoke-DockerChecked -Step 'validação efetiva do TLS do coordenador' -Arguments $common | Out-Null

    $invalidMode = [System.Collections.Generic.List[string]]::new()
    $invalidMode.AddRange([string[]]$common)
    $modeIndex = $invalidMode.IndexOf('PGSSLMODE=verify-full')
    $invalidMode[$modeIndex] = 'PGSSLMODE=require'
    $negative = Invoke-DockerRaw -Arguments $invalidMode.ToArray()
    if ($negative.ExitCode -eq 0 -or ($negative.Output -join ' ') -notmatch 'PGSSLMODE must be verify-full') {
        throw 'Coordenador não rejeitou PGSSLMODE diferente de verify-full'
    }

    Invoke-DockerChecked -Step 'criação do probe de mounts' -Arguments @(
        'create', '--name', $MountProbe, '--label', $Label,
        '--mount', "type=bind,src=$RepoRoot,dst=/workspace,readonly",
        '--mount', "type=bind,src=$RunDirectory,dst=/backup",
        '--mount', "type=bind,src=$CaPath,dst=/run/ca/prod-ca-2021.crt,readonly",
        '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly",
        $NodeImage, 'true'
    ) | Out-Null
    $script:CreatedMountProbe = $true
    $mountJson = Invoke-DockerChecked -Step 'inspect dos mounts' -Arguments @(
        'inspect', $MountProbe, '--format', '{{json .Mounts}}'
    )
    $mounts = ($mountJson.Output[-1] | ConvertFrom-Json)
    foreach ($expected in @(
        @{ Destination = '/workspace'; ReadWrite = $false },
        @{ Destination = '/backup'; ReadWrite = $true },
        @{ Destination = '/run/ca/prod-ca-2021.crt'; ReadWrite = $false },
        @{ Destination = '/run/credentials'; ReadWrite = $false }
    )) {
        $match = @($mounts | Where-Object { $_.Destination -eq $expected.Destination })
        if ($match.Count -ne 1 -or $match[0].RW -ne $expected.ReadWrite) {
            throw "Mount inválido: $($expected.Destination)"
        }
    }

    $Result.local_tls = 'trusted-ca, rejectUnauthorized=true, hostname-check=enabled'
    $Result.mounts = 'repo-ro, ca-ro, credential-ro, backup-rw'
    $Result.invalid_sslmode_rejected = $true
}

try {
    Assert-CaCertificate
    Assert-EmptyRunDirectory
    Invoke-DockerChecked -Step 'imagem PostgreSQL imutável' -Arguments @(
        'image', 'inspect', $PostgresImage, '--format', '{{.Id}}'
    ) | Out-Null
    Invoke-DockerChecked -Step 'imagem Node imutável' -Arguments @(
        'image', 'inspect', $NodeImage, '--format', '{{.Id}}'
    ) | Out-Null

    if ($ValidateLocalOnly) {
        Invoke-LocalValidation
        $Success = $true
    } else {
        if (-not (Test-Path -LiteralPath $CredentialPath -PathType Leaf)) {
            throw 'Credencial protegida não encontrada'
        }

        $poolerPath = Join-Path $RepoRoot 'supabase\.temp\pooler-url'
        $projectRefPath = Join-Path $RepoRoot 'supabase\.temp\project-ref'
        $rawMetadata = (Get-Content -Raw -LiteralPath $poolerPath).Trim()
        $connectionUri = [Uri]$rawMetadata
        if ($connectionUri.Host -notmatch 'pooler\.supabase\.com$' -or $connectionUri.Port -ne 5432) {
            throw 'Endpoint não é o session pooler aprovado'
        }
        $DbHost = $connectionUri.Host
        $DbPort = [string]$connectionUri.Port
        $DbName = $connectionUri.AbsolutePath.Trim('/')
        $DbUser = [Uri]::UnescapeDataString(($connectionUri.UserInfo -split ':', 2)[0])
        $projectRef = (Get-Content -Raw -LiteralPath $projectRefPath).Trim()
        if ($DbUser -notmatch '^postgres\.([a-z0-9]+)$' -or $Matches[1] -ne $projectRef) {
            throw 'Projeto do endpoint não corresponde ao projeto esperado'
        }
        $rawMetadata = $null
        $connectionUri = $null
        $projectRef = $null

        Stage-Credential -SourcePath $CredentialPath
        $commonSecurityArgs = @(
            '--mount', "type=bind,src=$CaPath,dst=/run/ca/prod-ca-2021.crt,readonly",
            '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly",
            '--env', 'PGPASSFILE=/run/credentials/pgpass',
            '--env', 'PGSSLMODE=verify-full',
            '--env', 'PGSSLROOTCERT=/run/ca/prod-ca-2021.crt'
        )

        $preflightSql = "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT current_setting('transaction_isolation') || '|' || current_setting('transaction_read_only') || '|' || (length(pg_export_snapshot()) > 0)::text; ROLLBACK;"
        $preflightArgs = @('run', '--rm', '--pull=never', '--name', $PreflightJob, '--label', $Label) +
            $commonSecurityArgs + @(
                $PostgresImage, 'psql', '--no-password', '--set', 'ON_ERROR_STOP=1', '--quiet',
                '--tuples-only', '--no-align', "--host=$DbHost", "--port=$DbPort",
                "--username=$DbUser", "--dbname=$DbName", '--command', $preflightSql
            )
        $preflight = Invoke-DockerRaw -Arguments $preflightArgs
        $ExitCodes.remote_readonly_preflight = $preflight.ExitCode
        if ($preflight.ExitCode -ne 0) {
            throw "Preflight remoto falhou. $(ConvertTo-SafeDatabaseMessage ($preflight.Output -join ' | '))"
        }
        if (@($preflight.Output | Where-Object { $_.Trim() -eq 'repeatable read|on|true' }).Count -ne 1) {
            throw 'Preflight remoto não confirmou read-only e snapshot'
        }

        $coordinatorArgs = @(
            'run', '-d', '--pull=never', '--name', $Coordinator, '--label', $Label,
            '--mount', "type=bind,src=$RepoRoot,dst=/workspace,readonly",
            '--mount', "type=bind,src=$RunDirectory,dst=/backup",
            '--mount', "type=bind,src=$CaPath,dst=/run/ca/prod-ca-2021.crt,readonly",
            '--mount', "type=volume,src=$CredentialVolume,dst=/run/credentials,readonly",
            '--workdir', '/workspace',
            '--env', "PGHOST=$DbHost", '--env', "PGPORT=$DbPort",
            '--env', "PGDATABASE=$DbName", '--env', "PGUSER=$DbUser",
            '--env', 'PGPASSFILE=/run/credentials/pgpass',
            '--env', 'PGSSLMODE=verify-full',
            '--env', 'PGSSLROOTCERT=/run/ca/prod-ca-2021.crt',
            '--env', "BACKUP_CA_SHA256=$ExpectedCaSha256",
            '--env', 'BACKUP_DIR=/backup',
            '--env', 'COORDINATION_TIMEOUT_MS=1800000',
            $NodeImage, 'node', 'tests/backup/03_production_snapshot.js'
        )
        Invoke-DockerChecked -Step 'inicialização do coordenador' -Arguments $coordinatorArgs | Out-Null
        $CreatedCoordinator = $true

        $snapshotReady = Join-Path $RunDirectory 'snapshot.ready.json'
        $deadline = (Get-Date).AddSeconds(120)
        while ((Get-Date) -lt $deadline) {
            if (Test-Path -LiteralPath $snapshotReady -PathType Leaf) { break }
            $ids = @(Get-ExactContainerIds -Name $Coordinator)
            if ($ids.Count -ne 1) { throw 'Coordenador desapareceu antes do snapshot' }
            $state = Invoke-DockerChecked -Step 'estado do coordenador' -Arguments @(
                'inspect', $Coordinator, '--format', '{{.State.Running}}|{{.State.ExitCode}}'
            )
            if (($state.Output[-1]).Trim() -ne 'true|0') {
                $logs = Invoke-DockerRaw -Arguments @('logs', $Coordinator)
                throw "Coordenador encerrou antes do snapshot. $(ConvertTo-SafeDatabaseMessage ($logs.Output -join ' | '))"
            }
            Start-Sleep -Milliseconds 500
        }
        if (-not (Test-Path -LiteralPath $snapshotReady -PathType Leaf)) {
            throw 'Timeout aguardando snapshot.ready.json'
        }
        $SnapshotId = [string]((Get-Content -Raw -LiteralPath $snapshotReady | ConvertFrom-Json).snapshotId)
        if ($SnapshotId -notmatch '^[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9]+$') {
            throw 'Identificador de snapshot inválido'
        }

        $dumpArgs = @('run', '--rm', '--pull=never', '--name', $DumpJob, '--label', $Label,
            '--mount', "type=bind,src=$RunDirectory,dst=/backup") + $commonSecurityArgs + @(
                $PostgresImage, 'pg_dump', "--host=$DbHost", "--port=$DbPort",
                "--username=$DbUser", "--dbname=$DbName", '--no-password', '--format=custom',
                "--snapshot=$SnapshotId", '--file=/backup/prod_snapshot.backup'
            )
        $dump = Invoke-DockerRaw -Arguments $dumpArgs
        $ExitCodes.pg_dump = $dump.ExitCode
        if ($dump.ExitCode -ne 0) {
            [IO.File]::WriteAllText((Join-Path $RunDirectory 'dump.failed'), "exit=$($dump.ExitCode)`n")
            throw "pg_dump falhou. $(ConvertTo-SafeDatabaseMessage ($dump.Output -join ' | '))"
        }
        [IO.File]::WriteAllText((Join-Path $RunDirectory 'dump.complete'), "ok`n")

        $wait = Invoke-DockerChecked -Step 'espera do coordenador' -Arguments @('wait', $Coordinator)
        $coordinatorExit = [int](($wait.Output[-1]).Trim())
        $ExitCodes.coordinator = $coordinatorExit
        if ($coordinatorExit -ne 0) {
            $logs = Invoke-DockerRaw -Arguments @('logs', $Coordinator)
            throw "Coordenador falhou. $(ConvertTo-SafeDatabaseMessage ($logs.Output -join ' | '))"
        }

        $dumpPath = Join-Path $RunDirectory 'prod_snapshot.backup'
        $countsPath = Join-Path $RunDirectory 'counts.json'
        $catalogPath = Join-Path $RunDirectory 'catalog.json'
        foreach ($required in @($dumpPath, $countsPath, $catalogPath, (Join-Path $RunDirectory 'coordinator.complete'))) {
            if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
                throw "Artefato obrigatório ausente: $(Split-Path -Leaf $required)"
            }
        }
        $dumpInfo = Get-Item -LiteralPath $dumpPath
        if ($dumpInfo.Length -le 0) { throw 'Dump vazio' }
        $countedTables = @((Get-Content -Raw -LiteralPath $countsPath | ConvertFrom-Json).PSObject.Properties).Count
        $catalogTables = @((Get-Content -Raw -LiteralPath $catalogPath | ConvertFrom-Json).tables).Count

        $toc = Invoke-DockerChecked -Step 'pg_restore --list' -Arguments @(
            'run', '--rm', '--pull=never', '--label', $Label,
            '--mount', "type=bind,src=$RunDirectory,dst=/backup,readonly",
            $PostgresImage, 'pg_restore', '--list', '/backup/prod_snapshot.backup'
        )
        $tocPath = Join-Path $RunDirectory 'restauracao.list'
        [IO.File]::WriteAllLines($tocPath, [string[]]$toc.Output, (New-Object Text.UTF8Encoding($false)))
        $ExitCodes.pg_restore_list = 0
        $dumpHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $dumpPath).Hash.ToUpperInvariant()

        $manifest = [ordered]@{
            completed_at_utc = [DateTime]::UtcNow.ToString('o')
            endpoint_class = 'session-pooler'
            tls = 'verify-full'
            ca_sha256 = $ExpectedCaSha256
            transaction = 'REPEATABLE READ READ ONLY'
            dump_file = 'prod_snapshot.backup'
            dump_size_bytes = $dumpInfo.Length
            dump_sha256 = $dumpHash
            counted_tables = $countedTables
            catalog_tables = $catalogTables
            toc_entries = $toc.Output.Count
            exit_codes = $ExitCodes
        }
        [IO.File]::WriteAllText(
            (Join-Path $RunDirectory 'backup-manifest.json'),
            ($manifest | ConvertTo-Json -Depth 5) + "`n",
            (New-Object Text.UTF8Encoding($false))
        )
        $Result.dump_size_bytes = $dumpInfo.Length
        $Result.dump_sha256 = $dumpHash
        $Result.counted_tables = $countedTables
        $Result.catalog_tables = $catalogTables
        $Result.toc_entries = $toc.Output.Count
        $Success = $true
    }
} catch {
    $PrimaryError = $_
} finally {
    Remove-ContainerIfPresent -Name $DumpJob -Errors $CleanupErrors
    Remove-ContainerIfPresent -Name $PreflightJob -Errors $CleanupErrors
    Remove-ContainerIfPresent -Name $MountProbe -Errors $CleanupErrors
    Remove-ContainerIfPresent -Name $Coordinator -Errors $CleanupErrors
    Remove-VolumeIfPresent -Name $CredentialVolume -Errors $CleanupErrors

    if (Test-Path -LiteralPath $FakeCredential -PathType Leaf) {
        try { Remove-Item -LiteralPath $FakeCredential -Force }
        catch { $CleanupErrors.Add("fake-credential:$($_.Exception.Message)") }
    }

    if (-not $ValidateLocalOnly -and (Test-Path -LiteralPath $CredentialPath -PathType Leaf)) {
        try {
            $resolved = (Resolve-Path -LiteralPath $CredentialPath).Path
            $credentialRoot = (Resolve-Path -LiteralPath (Split-Path -Parent $CredentialPath)).Path.TrimEnd('\')
            if (-not $resolved.StartsWith($credentialRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
                throw 'Credencial fora da raiz autorizada'
            }
            Remove-Item -LiteralPath $resolved -Force
        } catch {
            $CleanupErrors.Add("credential-file:$($_.Exception.Message)")
        }
    }

    $DbHost = $null
    $DbUser = $null
    $SnapshotId = $null
}

$remainingContainers = (Invoke-DockerRaw -Arguments @('ps', '-a', '--filter', "label=$Label", '--format', '{{.Names}}')).Output
$remainingVolumes = (Invoke-DockerRaw -Arguments @('volume', 'ls', '--filter', "label=$Label", '--format', '{{.Name}}')).Output
$summary = [ordered]@{
    success = $Success
    primary_error = if ($PrimaryError) { $PrimaryError.Exception.Message } else { $null }
    cleanup_errors = @($CleanupErrors)
    exit_codes = $ExitCodes
    result = $Result
    remaining = @{ containers = @($remainingContainers); volumes = @($remainingVolumes) }
}
$summary | ConvertTo-Json -Depth 7

if ($PrimaryError) {
    [Console]::Error.WriteLine("Primary failure: $($PrimaryError.Exception.Message)")
}
foreach ($cleanupError in $CleanupErrors) {
    [Console]::Error.WriteLine("Cleanup failure: $cleanupError")
}

if (
    $PrimaryError -or
    $CleanupErrors.Count -gt 0 -or
    @($remainingContainers | Where-Object { $_ }).Count -gt 0 -or
    @($remainingVolumes | Where-Object { $_ }).Count -gt 0
) {
    exit 1
}

exit 0
