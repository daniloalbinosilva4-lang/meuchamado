[CmdletBinding()]
param(
    [string]$BackupDirectory = 'C:\MeuChamado-Backups\Prod_20261007_134318',
    [string]$ExpectedSha256 = '47F93823A784234E622F195AF7911975402D63B6A3031B5D7AB3E7406F7C807F',
    [switch]$AclSelfTestOnly,
    [switch]$MountSelfTestOnly,
    [switch]$MountPreflightOnly,
    [switch]$StopAfterRestoreMain
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$BackupRoot = (Resolve-Path 'C:\MeuChamado-Backups').Path.TrimEnd('\')
$SourceDirectory = (Resolve-Path -LiteralPath $BackupDirectory).Path
$DumpPath = Join-Path $SourceDirectory 'prod_snapshot.backup'
$CountsPath = Join-Path $SourceDirectory 'counts.json'
$CatalogPath = Join-Path $SourceDirectory 'catalog.json'
$RunId = Get-Date -Format 'yyyyMMdd_HHmmss'
$Label = "phase2j.restore=$RunId"
$WorkDirectory = Join-Path $BackupRoot "Restore_$RunId"
$ContainerName = "meuchamado_restore_db_$RunId"
$VolumeName = "meuchamado_restore_data_$RunId"
$NetworkName = "meuchamado_restore_net_$RunId"
$SupabasePostgresImage = 'sha256:06ddc7962e11'
$RestoreExecutor = 'supabase_admin'
$RestoreDatabase = 'restore_lab'
$SchemaProbeDatabase = 'restore_schema_probe'
$ApprovedSchemas = @('public', 'private', 'backup', 'auth', 'storage')
$FullDataSchemas = @('public', 'private', 'backup')
$RequiredExtensions = @('pg_stat_statements', 'pgcrypto', 'supabase_vault', 'unaccent', 'uuid-ossp')
$RequiredExtensionSchemas = [ordered]@{
    pg_stat_statements = 'extensions'
    pgcrypto = 'extensions'
    supabase_vault = 'vault'
    unaccent = 'public'
    'uuid-ossp' = 'extensions'
}

$ExitCodes = [ordered]@{}
$Result = [ordered]@{}
$CleanupErrors = [System.Collections.Generic.List[string]]::new()
$PrimaryError = $null
$Success = $false
$CreatedWorkDirectory = $false
$CreatedNetwork = $false
$CreatedVolume = $false
$CreatedContainer = $false
$RestoreDiagnosticPath = Join-Path $WorkDirectory 'restore-main.stderr.log'
$SchemaProbeDiagnosticPath = Join-Path $WorkDirectory 'restore-schema-probe.stderr.log'

function ConvertTo-ProcessArgument {
    param([string]$Value)

    if ($Value -notmatch '[\s"]') { return $Value }
    return '"' + ($Value -replace '"', '\"') + '"'
}

function Invoke-Process {
    param(
        [string]$FilePath,
        [string[]]$Arguments,
        [int]$TimeoutSeconds,
        [int[]]$AllowedExitCodes = @(0),
        [string]$Step,
        [string]$DiagnosticPath
    )

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $FilePath
    $startInfo.Arguments = (($Arguments | ForEach-Object { ConvertTo-ProcessArgument ([string]$_) }) -join ' ')
    $startInfo.WorkingDirectory = $RepoRoot
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $startInfo
    if (-not $process.Start()) { throw "Nao foi possivel iniciar a etapa: $Step" }

    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)

    while (-not $process.HasExited -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 250
        $process.Refresh()
    }

    if (-not $process.HasExited) {
        $startedProcessId = $process.Id
        try {
            & "$Env:SystemRoot\System32\taskkill.exe" /PID $startedProcessId /T /F *> $null
            if ($LASTEXITCODE -ne 0 -and -not $process.HasExited) { $process.Kill() }
        } catch {
            try { $process.Kill() } catch { }
        }
        [void]$process.WaitForExit(10000)
        throw "Timeout de ${TimeoutSeconds}s na etapa: $Step"
    }

    $process.WaitForExit()
    $stdout = $stdoutTask.Result
    $stderr = $stderrTask.Result
    $exitCode = [int]$process.ExitCode

    if ($DiagnosticPath) {
        [IO.File]::WriteAllText(
            $DiagnosticPath,
            $stderr,
            (New-Object Text.UTF8Encoding($false))
        )
    }

    if ($AllowedExitCodes -notcontains $exitCode) {
        throw "Etapa falhou com exit code ${exitCode}: $Step"
    }

    [pscustomobject]@{
        ExitCode = $exitCode
        Stdout = $stdout
        Stderr = $stderr
    }
}

function Invoke-Docker {
    param(
        [string[]]$Arguments,
        [int]$TimeoutSeconds,
        [int[]]$AllowedExitCodes = @(0),
        [string]$Step,
        [string]$DiagnosticPath
    )

    Invoke-Process -FilePath 'docker.exe' -Arguments $Arguments -TimeoutSeconds $TimeoutSeconds -AllowedExitCodes $AllowedExitCodes -Step $Step -DiagnosticPath $DiagnosticPath
}

function Get-SafeRestoreDiagnostic {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $lines = @(Get-Content -LiteralPath $Path)
    $errorIndex = -1
    $firstError = $null

    for ($index = 0; $index -lt $lines.Count; $index += 1) {
        if ($lines[$index] -match '(?i)\bERROR:\s*(?<message>.*)$') {
            $errorIndex = $index
            $firstError = $Matches.message.Trim()
            break
        }
    }

    if (-not $firstError) {
        $genericError = @($lines | Where-Object { $_ -match '(?i)^pg_restore:\s+error:' } | Select-Object -First 1)
        if ($genericError.Count -eq 1) {
            $firstError = ($genericError[0] -replace '(?i)^pg_restore:\s+error:\s*', '').Trim()
        }
    }

    if ($firstError) {
        $firstError = $firstError -replace '(:\s*)"[^"]+"$', '$1"<redacted>"'
        $firstError = $firstError -replace '(?i)\b(DETAIL|CONTEXT|Command was):.*$', ''
    }

    $sqlState = $null
    foreach ($line in $lines) {
        if ($line -match '(?i)\bSQLSTATE(?:\s+|\s*[:=]\s*)(?<state>[0-9A-Z]{5})\b') {
            $sqlState = $Matches.state
            break
        }
    }

    $tocEntryId = $null
    $tocEntry = $null
    if ($errorIndex -ge 0) {
        for ($index = $errorIndex; $index -ge 0; $index -= 1) {
            if ($lines[$index] -match '(?i)from TOC entry\s+(?<id>\d+);\s*(?<entry>.+)$') {
                $tocEntryId = $Matches.id
                $tocEntry = $Matches.entry.Trim()
                break
            }
        }
    }
    if (-not $tocEntry) {
        foreach ($line in $lines) {
            if ($line -match '(?i)from TOC entry\s+(?<id>\d+);\s*(?<entry>.+)$') {
                $tocEntryId = $Matches.id
                $tocEntry = $Matches.entry.Trim()
                break
            }
        }
    }

    $objectType = $null
    if ($tocEntry -and $tocEntry -match '^\d+\s+\d+\s+(?<description>.+)$') {
        $description = $Matches.description
        foreach ($candidate in @(
            'MATERIALIZED VIEW DATA', 'TABLE DATA', 'SEQUENCE SET', 'FK CONSTRAINT',
            'ROW SECURITY', 'DEFAULT ACL', 'CHECK CONSTRAINT', 'SCHEMA', 'TABLE',
            'FUNCTION', 'PROCEDURE', 'VIEW', 'SEQUENCE', 'TYPE', 'INDEX', 'TRIGGER',
            'POLICY', 'CONSTRAINT', 'RULE', 'COMMENT', 'ACL'
        )) {
            if ($description.StartsWith($candidate + ' ', [StringComparison]::OrdinalIgnoreCase)) {
                $objectType = $candidate
                break
            }
        }
    }

    [pscustomobject]@{
        first_postgresql_error = $firstError
        sqlstate = $sqlState
        object_type = $objectType
        toc_entry_id = $tocEntryId
        toc_entry = $tocEntry
        raw_stderr_preserved_until_cleanup = $true
    }
}

function Assert-ProtectedDirectoryAcl {
    param([string]$Path)

    $directory = [IO.DirectoryInfo]::new($Path)
    $acl = $directory.GetAccessControl([Security.AccessControl.AccessControlSections]::Access)
    if (-not $acl.AreAccessRulesProtected) { throw "ACL nao protegida: $Path" }

    $operatorSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $systemSid = New-Object Security.Principal.SecurityIdentifier 'S-1-5-18'
    $adminsSid = New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544'
    $allowedSids = @($operatorSid.Value, $systemSid.Value, $adminsSid.Value)
    $rules = @($acl.GetAccessRules(
        $true,
        $true,
        [Security.Principal.SecurityIdentifier]
    ))

    if ($rules.Count -ne 3) {
        throw "ACL nao contem exatamente tres regras: $Path"
    }

    foreach ($rule in $rules) {
        if ($rule.IdentityReference -isnot [Security.Principal.SecurityIdentifier]) {
            throw "ACL retornou identidade que nao e SID: $Path"
        }
        $sid = ([Security.Principal.SecurityIdentifier]$rule.IdentityReference).Value
        if (
            $rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or
            $sid -notin $allowedSids -or
            $rule.IsInherited
        ) {
            throw "ACL efetiva inesperada: $Path"
        }
        $fullControl = [Security.AccessControl.FileSystemRights]::FullControl
        if (($rule.FileSystemRights -band $fullControl) -ne $fullControl) {
            throw "ACL sem FullControl para uma identidade autorizada: $Path"
        }
    }

    foreach ($sid in $allowedSids) {
        if (@($rules | Where-Object {
            ([Security.Principal.SecurityIdentifier]$_.IdentityReference).Value -eq $sid
        }).Count -ne 1) {
            throw "ACL nao contem exatamente as identidades autorizadas: $Path"
        }
    }
}

function New-ProtectedDirectory {
    param([string]$Path)

    if (Test-Path -LiteralPath $Path) { throw "Diretorio temporario ja existe: $Path" }
    [void](New-Item -ItemType Directory -Path $Path)
    $script:CreatedWorkDirectory = $true

    $operatorSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $systemSid = New-Object Security.Principal.SecurityIdentifier 'S-1-5-18'
    $adminsSid = New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544'
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)

    foreach ($sid in @($operatorSid, $systemSid, $adminsSid)) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule(
            $sid,
            'FullControl',
            'ContainerInherit,ObjectInherit',
            'None',
            'Allow'
        )
        [void]$acl.AddAccessRule($rule)
    }

    $directory = [IO.DirectoryInfo]::new($Path)
    $directory.SetAccessControl($acl)
    Assert-ProtectedDirectoryAcl -Path $Path
}

function Assert-ReadOnlyBackupMount {
    param(
        [string]$InspectJson,
        [string]$ExpectedSource,
        [string]$ExpectedDestination
    )

    $mountDocument = $InspectJson.Trim() | ConvertFrom-Json
    $mounts = @($mountDocument | ForEach-Object { $_ })
    $destinationMatches = @($mounts | Where-Object {
        [string]$_.Destination -eq $ExpectedDestination
    })

    if ($destinationMatches.Count -ne 1) {
        throw "Destino do backup nao possui exatamente um mount: $ExpectedDestination"
    }

    $mount = $destinationMatches[0]
    if ([string]$mount.Type -ne 'bind') {
        throw 'Mount do backup nao e do tipo bind'
    }

    $expectedFullPath = [IO.Path]::GetFullPath($ExpectedSource).TrimEnd([char]'\')
    $rawSource = ([string]$mount.Source).Replace('\', '/')
    if ($rawSource -match '^(?:/run/desktop/mnt/host|/host_mnt)/(?<drive>[A-Za-z])(?:/(?<rest>.*))?$') {
        $drive = $Matches.drive.ToUpperInvariant()
        $rest = if ($Matches.rest) { $Matches.rest.Replace('/', '\') } else { '' }
        $actualFullPath = if ($rest) { "${drive}:\$rest" } else { "${drive}:\" }
    } elseif ($rawSource -match '^[A-Za-z]:/') {
        $actualFullPath = [IO.Path]::GetFullPath($rawSource.Replace('/', '\'))
    } else {
        throw 'Source do mount usa formato nao reconhecido pelo gate'
    }
    $actualFullPath = $actualFullPath.TrimEnd([char]'\')
    if (-not [string]::Equals($actualFullPath, $expectedFullPath, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Source do mount diverge: expected=<$expectedFullPath> actual=<$actualFullPath>"
    }

    if ($mount.PSObject.Properties.Name -notcontains 'RW' -or $mount.RW -isnot [bool]) {
        throw 'docker inspect nao retornou RW booleano para o backup'
    }
    if ([bool]$mount.RW) {
        throw 'Backup esta montado com escrita habilitada'
    }

    [pscustomobject]@{
        Source = $actualFullPath
        Destination = [string]$mount.Destination
        Type = [string]$mount.Type
        RW = [bool]$mount.RW
    }
}

if ($AclSelfTestOnly) {
    $probeDirectory = Join-Path $BackupRoot "AclProbe_$RunId"
    $probeError = $null
    $probeCleanupError = $null

    try {
        New-ProtectedDirectory -Path $probeDirectory
        Assert-ProtectedDirectoryAcl -Path $probeDirectory
    } catch {
        $probeError = $_
    } finally {
        if (Test-Path -LiteralPath $probeDirectory -PathType Container) {
            try {
                $resolvedProbe = (Resolve-Path -LiteralPath $probeDirectory).Path
                if (-not $resolvedProbe.StartsWith($BackupRoot + '\AclProbe_', [StringComparison]::OrdinalIgnoreCase)) {
                    throw 'Probe de ACL fora da raiz de limpeza autorizada'
                }
                Remove-Item -LiteralPath $resolvedProbe -Recurse -Force
            } catch {
                $probeCleanupError = $_
            }
        }
    }

    [ordered]@{
        success = $null -eq $probeError -and $null -eq $probeCleanupError
        acl_uses_security_identifiers = $true
        access_rules_protected = $null -eq $probeError
        exact_allowed_identity_count = if ($null -eq $probeError) { 3 } else { $null }
        primary_error = if ($probeError) { $probeError.Exception.Message } else { $null }
        cleanup_error = if ($probeCleanupError) { $probeCleanupError.Exception.Message } else { $null }
        probe_directory_exists = Test-Path -LiteralPath $probeDirectory
    } | ConvertTo-Json -Depth 4

    if ($probeError -or $probeCleanupError -or (Test-Path -LiteralPath $probeDirectory)) { exit 1 }
    exit 0
}

if ($MountSelfTestOnly) {
    $probeDirectory = Join-Path $BackupRoot "MountProbe_$RunId"
    $probeContainer = "meuchamado_restore_mount_probe_$RunId"
    $probeError = $null
    $probeCleanupErrors = [System.Collections.Generic.List[string]]::new()
    $readExit = $null
    $writeExit = $null
    $mountEvidence = $null

    try {
        New-ProtectedDirectory -Path $probeDirectory
        [IO.File]::WriteAllText(
            (Join-Path $probeDirectory 'fixture.txt'),
            'mount-probe',
            (New-Object Text.UTF8Encoding($false))
        )

        [void](Invoke-Docker -Arguments @(
            'run', '-d', '--pull=never', '--name', $probeContainer,
            '--network', 'none',
            '--mount', "type=bind,src=$probeDirectory,dst=/source,readonly",
            $SupabasePostgresImage, 'sleep', '60'
        ) -TimeoutSeconds 60 -Step 'iniciar probe de mount read-only')

        $read = Invoke-Docker -Arguments @(
            'exec', $probeContainer, 'cat', '/source/fixture.txt'
        ) -TimeoutSeconds 30 -Step 'ler arquivo ficticio pelo mount'
        $readExit = $read.ExitCode
        if ($read.Stdout.Trim() -ne 'mount-probe') { throw 'Leitura do arquivo ficticio divergiu' }

        $write = Invoke-Docker -Arguments @(
            'exec', $probeContainer, 'touch', '/source/should-not-exist.txt'
        ) -TimeoutSeconds 30 -AllowedExitCodes @(1) -Step 'negar escrita no mount'
        $writeExit = $write.ExitCode
        if (Test-Path -LiteralPath (Join-Path $probeDirectory 'should-not-exist.txt')) {
            throw 'Tentativa de escrita criou arquivo no source'
        }

        $inspect = Invoke-Docker -Arguments @(
            'inspect', $probeContainer, '--format', '{{json .Mounts}}'
        ) -TimeoutSeconds 30 -Step 'inspecionar mount ficticio'
        $mountEvidence = Assert-ReadOnlyBackupMount -InspectJson $inspect.Stdout -ExpectedSource $probeDirectory -ExpectedDestination '/source'
    } catch {
        $probeError = $_
    } finally {
        try {
            $probeIds = @(docker.exe ps -aq --filter "name=^/$probeContainer$")
            if ($LASTEXITCODE -ne 0) { throw 'Falha ao consultar container do probe' }
            foreach ($probeId in $probeIds) {
                if ($probeId) {
                    [void](Invoke-Docker -Arguments @('rm', '-f', $probeId) -TimeoutSeconds 60 -Step 'remover container do probe')
                }
            }
        } catch {
            $probeCleanupErrors.Add("container:$($_.Exception.Message)")
        }

        if (Test-Path -LiteralPath $probeDirectory -PathType Container) {
            try {
                $resolvedProbe = (Resolve-Path -LiteralPath $probeDirectory).Path
                if (-not $resolvedProbe.StartsWith($BackupRoot + '\MountProbe_', [StringComparison]::OrdinalIgnoreCase)) {
                    throw 'Probe de mount fora da raiz de limpeza autorizada'
                }
                Remove-Item -LiteralPath $resolvedProbe -Recurse -Force
            } catch {
                $probeCleanupErrors.Add("directory:$($_.Exception.Message)")
            }
        }
    }

    [ordered]@{
        success = $null -eq $probeError -and $probeCleanupErrors.Count -eq 0
        read_exit = $readExit
        write_exit = $writeExit
        mount = if ($mountEvidence) {
            [ordered]@{
                source_matches = $true
                destination = $mountEvidence.Destination
                type = $mountEvidence.Type
                rw = $mountEvidence.RW
            }
        } else { $null }
        primary_error = if ($probeError) { $probeError.Exception.Message } else { $null }
        cleanup_errors = @($probeCleanupErrors)
        probe_container_exists = @(docker.exe ps -aq --filter "name=^/$probeContainer$").Count -gt 0
        probe_directory_exists = Test-Path -LiteralPath $probeDirectory
    } | ConvertTo-Json -Depth 5

    if (
        $probeError -or
        $probeCleanupErrors.Count -gt 0 -or
        @(docker.exe ps -aq --filter "name=^/$probeContainer$").Count -gt 0 -or
        (Test-Path -LiteralPath $probeDirectory)
    ) { exit 1 }
    exit 0
}

function ConvertFrom-TocLine {
    param([string]$Line)

    if ($Line -notmatch '^\d+;\s+\d+\s+\d+\s+(?<rest>.+)$') { return $null }
    $rest = $Matches.rest
    $types = @(
        'MATERIALIZED VIEW DATA', 'SEQUENCE OWNED BY', 'DEFAULT ACL',
        'FK CONSTRAINT', 'TABLE DATA', 'SEQUENCE SET', 'CHECK CONSTRAINT',
        'ROW SECURITY', 'MATERIALIZED VIEW', 'FOREIGN TABLE', 'TABLE ATTACH',
        'PROCEDURE', 'FUNCTION', 'SCHEMA', 'EXTENSION', 'TYPE', 'TABLE',
        'SEQUENCE', 'VIEW', 'DEFAULT', 'CONSTRAINT', 'INDEX', 'TRIGGER',
        'POLICY', 'RULE', 'COMMENT', 'ACL'
    )
    $type = @($types | Where-Object { $rest.StartsWith($_ + ' ') } | Select-Object -First 1)
    if ($type.Count -ne 1) { return $null }
    $tail = $rest.Substring($type[0].Length + 1)
    if ($tail -notmatch '^(?<schema>\S+)\s+(?<name>.*?)\s+(?<owner>\S+)$') { return $null }

    [pscustomobject]@{
        Line = $Line
        Type = $type[0]
        Schema = $Matches.schema
        Name = $Matches.name
        Owner = $Matches.owner
    }
}

function Test-ApprovedTocEntry {
    param($Entry)

    if ($Entry.Schema -in $ApprovedSchemas) { return $true }
    if ($Entry.Type -eq 'SCHEMA' -and $Entry.Name -in $ApprovedSchemas) { return $true }
    if (
        $Entry.Type -in @('ACL', 'COMMENT') -and
        $Entry.Schema -eq '-' -and
        $Entry.Name -match '^SCHEMA\s+(?<schema>\S+)$' -and
        $Matches.schema -in $ApprovedSchemas
    ) { return $true }
    return $false
}

function Get-TableDataName {
    param([string]$Line)

    if ($Line -match '\sTABLE DATA\s+(?<schema>[^\s]+)\s+(?<table>[^\s]+)\s+') {
        return "$($Matches.schema).$($Matches.table)"
    }
    return $null
}

function New-RestorePlan {
    param(
        [string]$SourceTocPath,
        [string]$MainListPath,
        [string[]]$ExpectedTables
    )

    $lines = @(Get-Content -LiteralPath $SourceTocPath)
    $selected = [System.Collections.Generic.List[string]]::new()
    $includedTables = [System.Collections.Generic.List[string]]::new()
    $excludedTables = [System.Collections.Generic.List[string]]::new()
    $header = @($lines | Where-Object { $_.StartsWith(';') -or [string]::IsNullOrWhiteSpace($_) })
    $owners = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $typeCounts = @{}
    $roleEntries = [System.Collections.Generic.List[string]]::new()
    $tableOwners = [ordered]@{}
    $schemaOwners = [ordered]@{}

    foreach ($line in $lines) {
        if ($line.StartsWith(';') -or [string]::IsNullOrWhiteSpace($line)) { continue }
        $entry = ConvertFrom-TocLine -Line $line
        if (-not $entry) { continue }
        if ($entry.Type -eq 'EXTENSION') { continue }
        if ($entry.Type -eq 'COMMENT' -and $entry.Schema -eq '-' -and $entry.Name -match '^EXTENSION\s') { continue }

        if ($entry.Type -eq 'TABLE DATA') {
            $tableName = "$($entry.Schema).$(($entry.Name -split '\s+')[0])"
            $isIncluded = $tableName -in $ExpectedTables
            if ($isIncluded) {
                $selected.Add($line)
                $includedTables.Add($tableName)
            } else {
                $excludedTables.Add($tableName)
            }
            continue
        }

        if ($entry.Type -eq 'SEQUENCE SET' -and $entry.Schema -notin $FullDataSchemas) { continue }
        if (-not (Test-ApprovedTocEntry -Entry $entry)) { continue }

        $selected.Add($line)
        $typeCounts[$entry.Type] = 1 + ($typeCounts[$entry.Type] -as [int])
        if ($entry.Owner -and $entry.Owner -ne '-') { [void]$owners.Add($entry.Owner) }
        if ($entry.Type -in @('ACL', 'DEFAULT ACL', 'POLICY')) { $roleEntries.Add($line) }
        if ($entry.Type -eq 'TABLE') {
            $tableName = "$($entry.Schema).$(($entry.Name -split '\s+')[0])"
            $tableOwners[$tableName] = $entry.Owner
        }
        if ($entry.Type -eq 'SCHEMA' -and $entry.Name -in $ApprovedSchemas) {
            $schemaOwners[$entry.Name] = $entry.Owner
        }
    }

    $actualIncluded = @($includedTables | Sort-Object -Unique)
    $expected = @($ExpectedTables | Sort-Object -Unique)
    if (($actualIncluded -join "`n") -ne ($expected -join "`n")) {
        throw 'O conjunto TABLE DATA filtrado diverge do catalogo do snapshot'
    }

    $main = @($header) + @($selected)
    [IO.File]::WriteAllLines($MainListPath, [string[]]$main, (New-Object Text.UTF8Encoding($false)))

    [pscustomobject]@{
        IncludedTables = $actualIncluded
        ExcludedTables = @($excludedTables | Sort-Object -Unique)
        MainEntries = @($main | Where-Object { $_ -and -not $_.StartsWith(';') }).Count
        RequiredOwners = @($owners | Sort-Object)
        TypeCounts = $typeCounts
        RoleEntries = @($roleEntries)
        TableOwners = $tableOwners
        SchemaOwners = $schemaOwners
    }
}

function Invoke-PsqlScalar {
    param([string]$Sql, [string]$Step, [string]$Database = $RestoreDatabase)

    $result = Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'psql', '--no-psqlrc', '--quiet', '--tuples-only', '--no-align',
        '--set', 'ON_ERROR_STOP=1', '--username=postgres', "--dbname=$Database",
        '--command', $Sql
    ) -TimeoutSeconds 60 -Step $Step

    $lines = @($result.Stdout -split "`r?`n" | Where-Object { $_ -ne '' })
    if ($lines.Count -ne 1) { throw "Etapa nao retornou um unico valor agregado: $Step" }
    return $lines[0].Trim()
}

function Invoke-PsqlLines {
    param([string]$Sql, [string]$Step, [string]$Database = 'postgres')

    $result = Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'psql', '--no-psqlrc', '--quiet', '--tuples-only', '--no-align',
        '--set', 'ON_ERROR_STOP=1', '--username=postgres', "--dbname=$Database",
        '--command', $Sql
    ) -TimeoutSeconds 60 -Step $Step

    return @($result.Stdout -split "`r?`n" | Where-Object { $_ -ne '' } | ForEach-Object { $_.Trim() })
}

function Get-RequiredRolesFromSql {
    param([string]$Path)

    $roles = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($line in Get-Content -LiteralPath $Path) {
        if ($line -notmatch '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES|CREATE POLICY)\b') { continue }

        foreach ($match in [regex]::Matches($line, '\bFOR ROLE\s+(?<role>"(?:""|[^"])+"|[A-Za-z_][A-Za-z0-9_$]*)')) {
            [void]$roles.Add($match.Groups['role'].Value.Trim('"'))
        }
        foreach ($match in [regex]::Matches($line, '\b(?:TO|FROM)\s+(?<roles>.+?)(?=\s+WITH GRANT OPTION\s*;|\s+USING\s*\(|\s+WITH CHECK\s*\(|;|$)')) {
            foreach ($rawRole in ($match.Groups['roles'].Value -split ',')) {
                $role = $rawRole.Trim().Trim('"')
                if ($role -and $role -ne 'PUBLIC') { [void]$roles.Add($role) }
            }
        }
    }
    return @($roles | Sort-Object)
}

function Ensure-LocalRoles {
    param([string[]]$RequiredRoles)

    $existing = @(Invoke-PsqlLines -Sql 'SELECT rolname FROM pg_catalog.pg_roles ORDER BY rolname;' -Step 'inventariar roles locais')
    $created = [System.Collections.Generic.List[string]]::new()
    foreach ($role in @($RequiredRoles | Sort-Object -Unique)) {
        if ($role -notmatch '^[A-Za-z_][A-Za-z0-9_$]*$') { throw "Role inesperada no dump: $role" }
        if ($role -in $existing) { continue }
        $quotedRole = Quote-Identifier $role
        [void](Invoke-Docker -Arguments @(
            'exec', $ContainerName,
            'psql', '--no-psqlrc', '--set', 'ON_ERROR_STOP=1',
            '--username=postgres', '--dbname=postgres', '--command',
            "CREATE ROLE $quotedRole NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;"
        ) -TimeoutSeconds 60 -Step "criar role local $role")
        $created.Add($role)
    }

    $requiredLiterals = @($RequiredRoles | Sort-Object -Unique | ForEach-Object { Quote-Literal $_ }) -join ','
    $presentCount = Invoke-PsqlScalar -Database 'postgres' -Sql "SELECT count(*)::text FROM pg_catalog.pg_roles WHERE rolname IN ($requiredLiterals);" -Step 'validar roles requeridas'
    if ([int]$presentCount -ne @($RequiredRoles | Sort-Object -Unique).Count) { throw 'Nem todas as roles requeridas existem localmente' }
    foreach ($role in $created) {
        $canLogin = Invoke-PsqlScalar -Database 'postgres' -Sql "SELECT rolcanlogin::text FROM pg_catalog.pg_roles WHERE rolname = $(Quote-Literal $role);" -Step "validar NOLOGIN $role"
        if ($canLogin -ne 'false') { throw "Role local criada com LOGIN: $role" }
    }
    return @($created)
}

function Assert-RestoreExecutor {
    if ($RestoreExecutor -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
        throw 'Role executora do restore possui identificador invalido'
    }

    $result = Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'psql', '--no-psqlrc', '--quiet', '--tuples-only', '--no-align',
        '--set', 'ON_ERROR_STOP=1', "--username=$RestoreExecutor", '--dbname=postgres',
        '--command', "SELECT current_user || '|' || rolsuper::text FROM pg_catalog.pg_roles WHERE rolname = current_user;"
    ) -TimeoutSeconds 60 -Step 'validar executor superusuario local do restore'

    $identity = @($result.Stdout -split "`r?`n" | Where-Object { $_ -ne '' } | ForEach-Object { $_.Trim() })
    if ($identity.Count -ne 1 -or $identity[0] -ne "$RestoreExecutor|true") {
        throw 'Executor local do restore nao e a role superusuaria esperada'
    }
}

function New-RecoveryDatabase {
    param([string]$Database)

    if ($Database -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { throw 'Nome de database local invalido' }
    [void](Invoke-Docker -Arguments @(
        'exec', $ContainerName, 'createdb', '--username=postgres', '--template=template0', $Database
    ) -TimeoutSeconds 120 -Step "criar database vazio $Database")
}

function Initialize-RecoveryDatabase {
    param([string]$Database)

    $extensionLiterals = @($RequiredExtensions | ForEach-Object { Quote-Literal $_ }) -join ','
    $availableCount = Invoke-PsqlScalar -Database $Database -Sql "SELECT count(*)::text FROM pg_catalog.pg_available_extensions WHERE name IN ($extensionLiterals);" -Step "validar extensoes disponiveis em $Database"
    if ([int]$availableCount -ne $RequiredExtensions.Count) { throw "Extensao requerida indisponivel em $Database" }

    $bootstrapSql = @'
CREATE SCHEMA extensions AUTHORIZATION postgres;
CREATE SCHEMA vault AUTHORIZATION postgres;
CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION supabase_vault WITH SCHEMA vault;
CREATE EXTENSION unaccent WITH SCHEMA public;
CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions;
ALTER SCHEMA extensions OWNER TO postgres;
'@
    $bootstrapFileName = "bootstrap-$Database.sql"
    $bootstrapPath = Join-Path $WorkDirectory $bootstrapFileName
    [IO.File]::WriteAllText(
        $bootstrapPath,
        $bootstrapSql,
        (New-Object Text.UTF8Encoding($false))
    )
    [void](Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'psql', '--no-psqlrc', '--set', 'ON_ERROR_STOP=1',
        '--username=postgres', "--dbname=$Database", "--file=/work/$bootstrapFileName"
    ) -TimeoutSeconds 180 -Step "preparar extensoes em $Database")

    $installedCount = Invoke-PsqlScalar -Database $Database -Sql "SELECT count(*)::text FROM pg_catalog.pg_extension WHERE extname IN ($extensionLiterals);" -Step "confirmar extensoes instaladas em $Database"
    if ([int]$installedCount -ne $RequiredExtensions.Count) { throw "Extensoes requeridas nao foram instaladas em $Database" }
    foreach ($extension in $RequiredExtensionSchemas.GetEnumerator()) {
        $actualSchema = Invoke-PsqlScalar -Database $Database -Sql "SELECT n.nspname FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace WHERE e.extname=$(Quote-Literal ([string]$extension.Key));" -Step "validar schema da extensao $($extension.Key) em $Database"
        if ($actualSchema -ne [string]$extension.Value) { throw "Schema divergente para extensao $($extension.Key) em $Database" }
    }
}

function Get-InlineConstraintCount {
    param([string]$SchemaSqlPath)

    $sql = [IO.File]::ReadAllText($SchemaSqlPath)
    $count = 0
    foreach ($tableMatch in [regex]::Matches($sql, '(?ms)^CREATE TABLE\s+.+?\s*\((?<body>.*?)^\);\s*$')) {
        $count += [regex]::Matches($tableMatch.Groups['body'].Value, '(?m)^\s+CONSTRAINT\s+').Count
    }
    return $count
}

function Assert-AggregateCount {
    param(
        [string]$Name,
        [int]$Expected,
        [string]$Sql
    )

    $actual = [int](Invoke-PsqlScalar -Sql $Sql -Step "validar quantidade $Name")
    if ($actual -ne $Expected) { throw "Quantidade divergente para ${Name}: esperado=$Expected atual=$actual" }
    return $actual
}

function Quote-Identifier {
    param([string]$Value)
    return '"' + $Value.Replace('"', '""') + '"'
}

function Quote-Literal {
    param([string]$Value)
    return "'" + $Value.Replace("'", "''") + "'"
}

function Remove-ContainerIfPresent {
    $ids = @(docker.exe ps -aq --filter "name=^/$ContainerName$")
    if ($LASTEXITCODE -ne 0) { $CleanupErrors.Add('container-query'); return }
    foreach ($id in $ids) {
        if ($id) {
            $remove = Invoke-Process -FilePath 'docker.exe' -Arguments @('rm', '-f', $id) -TimeoutSeconds 120 -AllowedExitCodes @(0) -Step 'cleanup container'
            if ($remove.ExitCode -ne 0) { $CleanupErrors.Add('container-remove') }
        }
    }
}

function Remove-VolumeIfPresent {
    $names = @(docker.exe volume ls --filter "name=^$VolumeName$" --format '{{.Name}}')
    if ($LASTEXITCODE -ne 0) { $CleanupErrors.Add('volume-query'); return }
    if ($names -contains $VolumeName) {
        try { [void](Invoke-Docker -Arguments @('volume', 'rm', $VolumeName) -TimeoutSeconds 120 -Step 'cleanup volume') }
        catch { $CleanupErrors.Add("volume-remove:$($_.Exception.Message)") }
    }
}

function Remove-NetworkIfPresent {
    $names = @(docker.exe network ls --filter "name=^$NetworkName$" --format '{{.Name}}')
    if ($LASTEXITCODE -ne 0) { $CleanupErrors.Add('network-query'); return }
    if ($names -contains $NetworkName) {
        try { [void](Invoke-Docker -Arguments @('network', 'rm', $NetworkName) -TimeoutSeconds 120 -Step 'cleanup network') }
        catch { $CleanupErrors.Add("network-remove:$($_.Exception.Message)") }
    }
}

try {
    if (-not $SourceDirectory.StartsWith($BackupRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Backup fora da raiz protegida aprovada'
    }
    Assert-ProtectedDirectoryAcl -Path $SourceDirectory
    foreach ($required in @($DumpPath, $CountsPath, $CatalogPath)) {
        if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Artefato ausente: $(Split-Path -Leaf $required)" }
    }

    $actualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $DumpPath).Hash.ToUpperInvariant()
    if ($actualHash -ne $ExpectedSha256.ToUpperInvariant()) { throw 'SHA-256 do dump diverge do valor aprovado' }
    $ExitCodes.hash = 0

    $catalog = Get-Content -Raw -LiteralPath $CatalogPath | ConvertFrom-Json
    $counts = Get-Content -Raw -LiteralPath $CountsPath | ConvertFrom-Json
    $expectedTables = @($catalog.tables | ForEach-Object { "$($_.schema_name).$($_.table_name)" } | Sort-Object -Unique)
    $countTables = @($counts.PSObject.Properties.Name | Sort-Object -Unique)
    if (($expectedTables -join "`n") -ne ($countTables -join "`n")) {
        throw 'Catalogo e contagens do snapshot possuem escopos diferentes'
    }
    if ((@($catalog.restoreScope.fullSchemas) -join ',') -ne 'public,private,backup') {
        throw 'Escopo de schemas do catalogo nao e o aprovado'
    }
    if ((@($catalog.restoreScope.dataOnlyTables) -join ',') -ne 'auth.users,storage.buckets,storage.objects') {
        throw 'Escopo data-only do catalogo nao e o aprovado'
    }

    [void](Invoke-Docker -Arguments @('image', 'inspect', $SupabasePostgresImage) -TimeoutSeconds 30 -Step 'imagem PostgreSQL imutavel')
    $ExitCodes.image_preflight = 0
    New-ProtectedDirectory -Path $WorkDirectory

    [void](Invoke-Docker -Arguments @('network', 'create', '--internal', '--label', $Label, $NetworkName) -TimeoutSeconds 60 -Step 'criar rede interna')
    $CreatedNetwork = $true
    [void](Invoke-Docker -Arguments @('volume', 'create', '--label', $Label, $VolumeName) -TimeoutSeconds 60 -Step 'criar volume descartavel')
    $CreatedVolume = $true

    [void](Invoke-Docker -Arguments @(
        'run', '-d', '--pull=never', '--name', $ContainerName, '--label', $Label,
        '--network', $NetworkName,
        '--mount', "type=volume,src=$VolumeName,dst=/var/lib/postgresql/data",
        '--mount', "type=bind,src=$SourceDirectory,dst=/source,readonly",
        '--mount', "type=bind,src=$WorkDirectory,dst=/work",
        '--env', 'POSTGRES_PASSWORD=restore-local-only',
        $SupabasePostgresImage,
        'postgres', '-D', '/etc/postgresql', '-c', 'shared_preload_libraries='
    ) -TimeoutSeconds 60 -Step 'iniciar PostgreSQL isolado')
    $CreatedContainer = $true

    $ready = $false
    $readySuccesses = 0
    $readyDeadline = [DateTime]::UtcNow.AddSeconds(180)
    while (-not $ready -and [DateTime]::UtcNow -lt $readyDeadline) {
        $probe = Invoke-Docker -Arguments @('exec', $ContainerName, 'pg_isready', '--username=postgres', '--dbname=postgres') -TimeoutSeconds 10 -AllowedExitCodes @(0, 1, 2) -Step 'aguardar PostgreSQL'
        if ($probe.ExitCode -eq 0) {
            $readySuccesses += 1
            if ($readySuccesses -ge 3) { $ready = $true }
        } else {
            $readySuccesses = 0
        }
        if (-not $ready) { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) { throw 'PostgreSQL local nao ficou pronto em 180s' }
    $ExitCodes.database_start = 0

    $isolation = Invoke-Process -FilePath 'powershell.exe' -Arguments @(
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
        (Join-Path $RepoRoot 'tests\backup\assert_restore_isolation.ps1'),
        '-RunId', $RunId, '-ExpectedContainers', $ContainerName
    ) -TimeoutSeconds 60 -Step 'docker inspect do isolamento'
    $ExitCodes.isolation_inspect = $isolation.ExitCode

    $mountResult = Invoke-Docker -Arguments @('inspect', $ContainerName, '--format', '{{json .Mounts}}') -TimeoutSeconds 30 -Step 'inspecionar mounts'
    $sourceMount = Assert-ReadOnlyBackupMount -InspectJson $mountResult.Stdout -ExpectedSource $SourceDirectory -ExpectedDestination '/source'
    $mountDocument = $mountResult.Stdout.Trim() | ConvertFrom-Json
    $mounts = @($mountDocument | ForEach-Object { $_ })
    $workMount = @($mounts | Where-Object { $_.Destination -eq '/work' })
    $dataMount = @($mounts | Where-Object { $_.Destination -eq '/var/lib/postgresql/data' })
    if ($workMount.Count -ne 1 -or $workMount[0].RW -ne $true) { throw 'Workdir protegido nao esta read-write' }
    if ($dataMount.Count -ne 1 -or $dataMount[0].Type -ne 'volume') { throw 'PGDATA nao esta em volume descartavel' }
    $ExitCodes.mount_inspect = 0

    if ($MountPreflightOnly) {
        $Result.mount_source_matches = $true
        $Result.mount_destination = $sourceMount.Destination
        $Result.mount_type = $sourceMount.Type
        $Result.mount_rw = $sourceMount.RW
        $Success = $true
    } else {

    $egress = Invoke-Docker -Arguments @(
        'exec', $ContainerName, 'curl', '-I', '--connect-timeout', '2', 'https://1.1.1.1'
    ) -TimeoutSeconds 15 -AllowedExitCodes @(7, 28) -Step 'prova negativa de saida externa'
    $ExitCodes.egress_blocked = $egress.ExitCode

    $preloads = Invoke-PsqlScalar -Database 'postgres' -Sql "SELECT CASE WHEN current_setting('shared_preload_libraries') = '' THEN '<EMPTY>' ELSE current_setting('shared_preload_libraries') END;" -Step 'validar workers desativados'
    if ($preloads -ne '<EMPTY>') { throw 'shared_preload_libraries nao esta vazio' }
    $cronState = Invoke-PsqlScalar -Database 'postgres' -Sql "SELECT CASE WHEN to_regclass('cron.job') IS NULL THEN 'absent' ELSE 'present' END;" -Step 'detectar cron.job'
    if ($cronState -eq 'present') {
        $cronCount = Invoke-PsqlScalar -Database 'postgres' -Sql 'SELECT count(*)::text FROM cron.job;' -Step 'contar jobs cron'
        if ($cronCount -ne '0') { throw 'Laboratorio possui jobs cron ativos antes do restore' }
    }
    $ExitCodes.jobs_disabled = 0

    $sourceTocPath = Join-Path $WorkDirectory 'source.list'
    $toc = Invoke-Docker -Arguments @('exec', $ContainerName, 'pg_restore', '--list', '/source/prod_snapshot.backup') -TimeoutSeconds 120 -Step 'ler TOC do dump'
    [IO.File]::WriteAllText($sourceTocPath, $toc.Stdout, (New-Object Text.UTF8Encoding($false)))
    $ExitCodes.pg_restore_list = $toc.ExitCode

    $mainListPath = Join-Path $WorkDirectory 'restore-main.list'
    $restorePlan = New-RestorePlan -SourceTocPath $sourceTocPath -MainListPath $mainListPath -ExpectedTables $expectedTables
    $ExitCodes.toc_filter = 0

    $roleListPath = Join-Path $WorkDirectory 'restore-role-entries.list'
    $roleSqlPath = Join-Path $WorkDirectory 'restore-role-entries.sql'
    [IO.File]::WriteAllLines(
        $roleListPath,
        [string[]](@($restorePlan.RoleEntries)),
        (New-Object Text.UTF8Encoding($false))
    )
    [void](Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'pg_restore', '--schema-only', '--use-list=/work/restore-role-entries.list',
        '--file=/work/restore-role-entries.sql', '/source/prod_snapshot.backup'
    ) -TimeoutSeconds 120 -Step 'extrair roles de ACL e policies')
    $aclRoles = @(Get-RequiredRolesFromSql -Path $roleSqlPath)
    $requiredRoles = @($restorePlan.RequiredOwners + $aclRoles | Sort-Object -Unique)
    $createdRoles = @(Ensure-LocalRoles -RequiredRoles $requiredRoles)
    Assert-RestoreExecutor
    $ExitCodes.roles_prepare = 0
    $ExitCodes.restore_executor = 0

    $selectedSchemaPath = Join-Path $WorkDirectory 'restore-selected-schema.sql'
    [void](Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'pg_restore', '--schema-only', '--no-owner', '--no-acl',
        '--use-list=/work/restore-main.list', '--file=/work/restore-selected-schema.sql',
        '/source/prod_snapshot.backup'
    ) -TimeoutSeconds 180 -Step 'materializar DDL selecionado para preflight')
    $inlineConstraintCount = Get-InlineConstraintCount -SchemaSqlPath $selectedSchemaPath
    $ExitCodes.selected_ddl_extract = 0

    New-RecoveryDatabase -Database $SchemaProbeDatabase
    Initialize-RecoveryDatabase -Database $SchemaProbeDatabase
    $schemaProbe = Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'pg_restore', '--verbose', '--schema-only', '--exit-on-error', '--single-transaction',
        "--username=$RestoreExecutor", "--dbname=$SchemaProbeDatabase", '--use-list=/work/restore-main.list',
        '/source/prod_snapshot.backup'
    ) -TimeoutSeconds 900 -Step 'preflight transacional de DDL e dependencias' -DiagnosticPath $SchemaProbeDiagnosticPath
    $ExitCodes.schema_dependency_preflight = $schemaProbe.ExitCode
    [void](Invoke-Docker -Arguments @(
        'exec', $ContainerName, 'dropdb', '--username=postgres', $SchemaProbeDatabase
    ) -TimeoutSeconds 120 -Step 'remover database do preflight de DDL')
    $ExitCodes.schema_probe_cleanup = 0

    New-RecoveryDatabase -Database $RestoreDatabase
    Initialize-RecoveryDatabase -Database $RestoreDatabase
    $ExitCodes.schema_prepare = 0

    $restoreMain = Invoke-Docker -Arguments @(
        'exec', $ContainerName,
        'pg_restore', '--verbose', '--exit-on-error', '--single-transaction',
        "--username=$RestoreExecutor", "--dbname=$RestoreDatabase", '--use-list=/work/restore-main.list',
        '/source/prod_snapshot.backup'
    ) -TimeoutSeconds 900 -Step 'restore seletivo principal' -DiagnosticPath $RestoreDiagnosticPath
    $ExitCodes.restore_main = $restoreMain.ExitCode

    if ($StopAfterRestoreMain) {
        $Result.restore_main_completed = $true
        $Success = $true
    } else {

    $countMatches = 0
    $metadataMatches = 0
    foreach ($table in @($catalog.tables)) {
        $schema = [string]$table.schema_name
        $name = [string]$table.table_name
        if ($schema -notmatch '^[A-Za-z_][A-Za-z0-9_]*$' -or $name -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
            throw 'Identificador inesperado no catalogo protegido'
        }
        $tableKey = "$schema.$name"
        $qualified = "$(Quote-Identifier $schema).$(Quote-Identifier $name)"
        $actualCount = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM $qualified;" -Step "contagem agregada $tableKey"
        $expectedCount = [string]$counts.PSObject.Properties[$tableKey].Value
        if ($actualCount -ne $expectedCount) { throw "Divergencia de contagem em $tableKey" }
        $countMatches += 1

        $metadataSql = @"
SELECT pg_catalog.pg_get_userbyid(c.relowner)
       || '|' || c.relrowsecurity::text
       || '|' || c.relforcerowsecurity::text
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = $(Quote-Literal $schema)
  AND c.relname = $(Quote-Literal $name)
  AND c.relkind IN ('r', 'p');
"@
        $actualMetadata = Invoke-PsqlScalar -Sql $metadataSql -Step "owner ACL RLS $tableKey"
        $expectedRls = if ([bool]$table.rls_enabled) { 'true' } else { 'false' }
        $expectedForced = if ([bool]$table.rls_forced) { 'true' } else { 'false' }
        $expectedMetadata = "$($table.owner)|$expectedRls|$expectedForced"
        if ($actualMetadata -ne $expectedMetadata) { throw "Divergencia de owner/ACL/RLS em $tableKey" }

        $expectedAcl = if ($null -eq $table.acl) { '<NULL>' } else { [string]$table.acl }
        $expectedAclExpression = if ($expectedAcl -eq '<NULL>') {
            "pg_catalog.acldefault('r', expected_owner.oid)"
        } else {
            "$(Quote-Literal $expectedAcl)::aclitem[]"
        }
        $aclDifferenceSql = @"
WITH target AS (
    SELECT c.relacl, c.relowner
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = $(Quote-Literal $schema)
      AND c.relname = $(Quote-Literal $name)
      AND c.relkind IN ('r', 'p')
),
expected_owner AS (
    SELECT oid
    FROM pg_catalog.pg_roles
    WHERE rolname = $(Quote-Literal ([string]$table.owner))
),
actual_acl AS (
    SELECT *
    FROM target,
         LATERAL pg_catalog.aclexplode(
             COALESCE(target.relacl, pg_catalog.acldefault('r', target.relowner))
         )
),
expected_acl AS (
    SELECT *
    FROM expected_owner,
         LATERAL pg_catalog.aclexplode($expectedAclExpression)
),
difference AS (
    (SELECT grantor, grantee, privilege_type, is_grantable FROM actual_acl
     EXCEPT
     SELECT grantor, grantee, privilege_type, is_grantable FROM expected_acl)
    UNION ALL
    (SELECT grantor, grantee, privilege_type, is_grantable FROM expected_acl
     EXCEPT
     SELECT grantor, grantee, privilege_type, is_grantable FROM actual_acl)
)
SELECT count(*)::text FROM difference;
"@
        $aclDifference = Invoke-PsqlScalar -Sql $aclDifferenceSql -Step "ACL efetiva $tableKey"
        if ($aclDifference -ne '0') { throw "Divergencia de ACL efetiva em $tableKey" }
        $metadataMatches += 1
    }
    $ExitCodes.counts = 0
    $ExitCodes.owners_acls_rls = 0

    $schemaSqlList = "'public','private','backup','auth','storage'"
    $structureCounts = [ordered]@{}
    $structureCounts.tables = Assert-AggregateCount -Name 'tables' -Expected ([int]($restorePlan.TypeCounts['TABLE'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ($schemaSqlList) AND c.relkind IN ('r','p');"
    $structureCounts.functions = Assert-AggregateCount -Name 'non-extension functions' -Expected ([int]($restorePlan.TypeCounts['FUNCTION'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ($schemaSqlList) AND p.prokind='f' AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e');"
    $structureCounts.types = Assert-AggregateCount -Name 'types' -Expected ([int]($restorePlan.TypeCounts['TYPE'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname IN ($schemaSqlList) AND t.typtype IN ('e','d');"
    $structureCounts.sequences = Assert-AggregateCount -Name 'sequences' -Expected ([int]($restorePlan.TypeCounts['SEQUENCE'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ($schemaSqlList) AND c.relkind='S';"
    $expectedNonForeignConstraints = [int]($restorePlan.TypeCounts['CONSTRAINT'] -as [int]) + $inlineConstraintCount
    $structureCounts.constraints = Assert-AggregateCount -Name 'non-FK constraints' -Expected $expectedNonForeignConstraints -Sql "SELECT count(*)::text FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_namespace n ON n.oid=c.connamespace WHERE n.nspname IN ($schemaSqlList) AND c.contype <> 'f';"
    $structureCounts.foreign_keys = Assert-AggregateCount -Name 'foreign keys' -Expected ([int]($restorePlan.TypeCounts['FK CONSTRAINT'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_namespace n ON n.oid=c.connamespace WHERE n.nspname IN ($schemaSqlList) AND c.contype='f';"
    $structureCounts.indexes = Assert-AggregateCount -Name 'standalone indexes' -Expected ([int]($restorePlan.TypeCounts['INDEX'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class t ON t.oid=i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_catalog.pg_constraint c ON c.conindid=i.indexrelid WHERE n.nspname IN ($schemaSqlList) AND c.oid IS NULL;"
    $structureCounts.triggers = Assert-AggregateCount -Name 'user triggers' -Expected ([int]($restorePlan.TypeCounts['TRIGGER'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ($schemaSqlList) AND NOT t.tgisinternal;"
    $structureCounts.policies = Assert-AggregateCount -Name 'policies' -Expected ([int]($restorePlan.TypeCounts['POLICY'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_policies WHERE schemaname IN ($schemaSqlList);"
    $structureCounts.rls_tables = Assert-AggregateCount -Name 'RLS-enabled tables' -Expected ([int]($restorePlan.TypeCounts['ROW SECURITY'] -as [int])) -Sql "SELECT count(*)::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ($schemaSqlList) AND c.relkind IN ('r','p') AND c.relrowsecurity;"
    $ExitCodes.structure_counts = 0

    foreach ($ownerEntry in $restorePlan.TableOwners.GetEnumerator()) {
        $parts = ([string]$ownerEntry.Key).Split('.', 2)
        if ($parts.Count -ne 2 -or $parts[0] -notmatch '^[A-Za-z_][A-Za-z0-9_]*$' -or $parts[1] -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
            throw 'Tabela inesperada no mapa de owners do TOC'
        }
        $actualOwner = Invoke-PsqlScalar -Sql "SELECT pg_catalog.pg_get_userbyid(c.relowner) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$(Quote-Literal $parts[0]) AND c.relname=$(Quote-Literal $parts[1]) AND c.relkind IN ('r','p');" -Step "validar owner $($ownerEntry.Key)"
        if ($actualOwner -ne [string]$ownerEntry.Value) { throw "Owner divergente em $($ownerEntry.Key)" }
    }
    foreach ($ownerEntry in $restorePlan.SchemaOwners.GetEnumerator()) {
        $actualOwner = Invoke-PsqlScalar -Sql "SELECT pg_catalog.pg_get_userbyid(n.nspowner) FROM pg_catalog.pg_namespace n WHERE n.nspname=$(Quote-Literal ([string]$ownerEntry.Key));" -Step "validar owner schema $($ownerEntry.Key)"
        if ($actualOwner -ne [string]$ownerEntry.Value) { throw "Owner divergente no schema $($ownerEntry.Key)" }
    }
    $ExitCodes.all_table_and_schema_owners = 0

    $invalidConstraints = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_namespace n ON n.oid=c.connamespace WHERE n.nspname IN ($schemaSqlList) AND NOT c.convalidated;" -Step 'validar constraints'
    if ($invalidConstraints -ne '0') { throw 'Existem constraints nao validadas no restore' }
    $invalidIndexes = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class t ON t.oid=i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname IN ($schemaSqlList) AND (NOT i.indisvalid OR NOT i.indisready);" -Step 'validar indices'
    if ($invalidIndexes -ne '0') { throw 'Existem indices invalidos ou nao prontos no restore' }
    $authTriggerDependency = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid JOIN pg_catalog.pg_namespace pn ON pn.oid=p.pronamespace WHERE n.nspname='auth' AND c.relname='users' AND t.tgname='on_auth_user_created_create_profile' AND pn.nspname='public' AND p.proname='handle_new_auth_user';" -Step 'validar dependencia trigger auth.users'
    if ($authTriggerDependency -ne '1') { throw 'Trigger auth.users nao referencia public.handle_new_auth_user' }
    $authInboundFks = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class r ON r.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace WHERE c.contype='f' AND c.confrelid='auth.users'::regclass AND n.nspname='public';" -Step 'validar FKs public para auth.users'
    if ($authInboundFks -ne '10') { throw 'Quantidade de FKs public para auth.users diverge' }
    $storageDependency = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM pg_catalog.pg_constraint WHERE contype='f' AND conrelid='storage.objects'::regclass AND confrelid='storage.buckets'::regclass;" -Step 'validar dependencia storage.objects'
    if ($storageDependency -ne '1') { throw 'FK storage.objects para storage.buckets ausente' }
    $ExitCodes.dependencies = 0

    $excludedManagedTables = @($restorePlan.ExcludedTables | Where-Object { $_ -match '^(auth|storage)\.' })
    foreach ($tableKey in $excludedManagedTables) {
        $parts = $tableKey.Split('.', 2)
        if ($parts.Count -ne 2 -or $parts[0] -notmatch '^[A-Za-z_][A-Za-z0-9_]*$' -or $parts[1] -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
            throw 'Tabela gerenciada excluida possui identificador inesperado'
        }
        $excludedCount = Invoke-PsqlScalar -Sql "SELECT count(*)::text FROM $(Quote-Identifier $parts[0]).$(Quote-Identifier $parts[1]);" -Step "validar tabela gerenciada vazia $tableKey"
        if ($excludedCount -ne '0') { throw "Dados indevidos restaurados em $tableKey" }
    }
    $ExitCodes.excluded_managed_data = 0

    $cronStateAfter = Invoke-PsqlScalar -Sql "SELECT CASE WHEN to_regclass('cron.job') IS NULL THEN 'absent' ELSE 'present' END;" -Step 'revalidar cron.job'
    if ($cronStateAfter -eq 'present') {
        $cronCountAfter = Invoke-PsqlScalar -Sql 'SELECT count(*)::text FROM cron.job;' -Step 'recontar jobs cron'
        if ($cronCountAfter -ne '0') { throw 'Restore introduziu jobs cron' }
    }
    $ExitCodes.post_restore_jobs = 0

    $Result.dump_sha256 = $actualHash
    $Result.classification = 'recuperacao logica seletiva PostgreSQL'
    $Result.restored_tables = @($restorePlan.IncludedTables)
    $Result.excluded_table_data = @($restorePlan.ExcludedTables)
    $Result.required_roles = @($requiredRoles)
    $Result.created_nologin_roles = @($createdRoles)
    $Result.restore_executor = $RestoreExecutor
    $Result.required_extensions = @($RequiredExtensions)
    $Result.required_extension_schemas = $RequiredExtensionSchemas
    $Result.counts_matched = $countMatches
    $Result.metadata_matched = $metadataMatches
    $Result.structure_counts = $structureCounts
    $Result.excluded_managed_tables_verified_empty = $excludedManagedTables.Count
    $Result.main_toc_entries = $restorePlan.MainEntries
    $Result.acl_toc_entries = [int]($restorePlan.TypeCounts['ACL'] -as [int]) + [int]($restorePlan.TypeCounts['DEFAULT ACL'] -as [int])
    $Result.inline_constraints = $inlineConstraintCount
    $Result.egress_probe_exit = $egress.ExitCode
    $Success = $true
    }
    }
} catch {
    $PrimaryError = $_
    $safeRestoreDiagnostic = Get-SafeRestoreDiagnostic -Path $RestoreDiagnosticPath
    if (-not $safeRestoreDiagnostic) {
        $safeRestoreDiagnostic = Get-SafeRestoreDiagnostic -Path $SchemaProbeDiagnosticPath
    }
    if ($safeRestoreDiagnostic) { $Result.restore_diagnostic = $safeRestoreDiagnostic }
} finally {
    try { Remove-ContainerIfPresent } catch { $CleanupErrors.Add("container:$($_.Exception.Message)") }
    try { Remove-VolumeIfPresent } catch { $CleanupErrors.Add("volume:$($_.Exception.Message)") }
    try { Remove-NetworkIfPresent } catch { $CleanupErrors.Add("network:$($_.Exception.Message)") }

    if ($CreatedWorkDirectory -and (Test-Path -LiteralPath $WorkDirectory -PathType Container)) {
        try {
            $resolvedWork = (Resolve-Path -LiteralPath $WorkDirectory).Path
            if (-not $resolvedWork.StartsWith($BackupRoot + '\Restore_', [StringComparison]::OrdinalIgnoreCase)) {
                throw 'Workdir fora da raiz de limpeza autorizada'
            }
            Remove-Item -LiteralPath $resolvedWork -Recurse -Force
        } catch {
            $CleanupErrors.Add("workdir:$($_.Exception.Message)")
        }
    }
}

$remainingContainers = @(docker.exe ps -a --filter "label=$Label" --format '{{.Names}}')
$remainingVolumes = @(docker.exe volume ls --filter "label=$Label" --format '{{.Name}}')
$remainingNetworks = @(docker.exe network ls --filter "label=$Label" --format '{{.Name}}')
$sourceStillExists = Test-Path -LiteralPath $DumpPath -PathType Leaf
$sourceHashAfter = if ($sourceStillExists) { (Get-FileHash -Algorithm SHA256 -LiteralPath $DumpPath).Hash.ToUpperInvariant() } else { $null }

$summary = [ordered]@{
    success = $Success
    first_failure = if ($PrimaryError) { $PrimaryError.Exception.Message } else { $null }
    exit_codes = $ExitCodes
    result = $Result
    cleanup_errors = @($CleanupErrors)
    remaining = [ordered]@{
        containers = @($remainingContainers | Where-Object { $_ })
        volumes = @($remainingVolumes | Where-Object { $_ })
        networks = @($remainingNetworks | Where-Object { $_ })
        workdir_exists = Test-Path -LiteralPath $WorkDirectory
    }
    original = [ordered]@{
        exists = $sourceStillExists
        hash_preserved = $sourceHashAfter -eq $ExpectedSha256.ToUpperInvariant()
    }
}
$summary | ConvertTo-Json -Depth 8

if ($PrimaryError) { [Console]::Error.WriteLine("FIRST_FAILURE: $($PrimaryError.Exception.Message)") }
foreach ($cleanupError in $CleanupErrors) { [Console]::Error.WriteLine("CLEANUP_FAILURE: $cleanupError") }

if (
    $PrimaryError -or
    $CleanupErrors.Count -gt 0 -or
    @($remainingContainers | Where-Object { $_ }).Count -gt 0 -or
    @($remainingVolumes | Where-Object { $_ }).Count -gt 0 -or
    @($remainingNetworks | Where-Object { $_ }).Count -gt 0 -or
    (Test-Path -LiteralPath $WorkDirectory) -or
    -not $sourceStillExists -or
    $sourceHashAfter -ne $ExpectedSha256.ToUpperInvariant()
) {
    exit 1
}

exit 0
