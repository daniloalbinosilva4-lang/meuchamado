param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Za-z0-9_.-]+$')]
    [string]$RunId,

    [string]$ComposeProject,

    [Parameter(Mandatory = $true)]
    [string[]]$ExpectedContainers
)

$ErrorActionPreference = 'Stop'

function Invoke-DockerJson {
    param([string[]]$Arguments)

    $output = & docker @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "docker $($Arguments[0]) failed with exit code $LASTEXITCODE"
    }
    return ($output | Out-String | ConvertFrom-Json)
}

$containerNames = @(& docker ps -a --filter "label=phase2j.restore=$RunId" --format '{{.Names}}')
if ($LASTEXITCODE -ne 0) { throw 'Could not enumerate restore containers' }

if ($ComposeProject) {
    $composeNames = @(& docker ps -a --filter "label=com.docker.compose.project=$ComposeProject" --format '{{.Names}}')
    if ($LASTEXITCODE -ne 0) { throw 'Could not enumerate restore Compose services' }
    $containerNames += $composeNames
}

$containerNames = @($containerNames | Where-Object { $_ } | Sort-Object -Unique)
if ($containerNames.Count -eq 0) { throw 'No restore containers were found' }

$missing = @($ExpectedContainers | Where-Object { $_ -notin $containerNames })
if ($missing.Count -gt 0) {
    throw "Expected restore containers were not inventoried: $($missing -join ', ')"
}

foreach ($containerName in $containerNames) {
    $inspection = @(Invoke-DockerJson -Arguments @('inspect', $containerName))[0]
    $networkNames = @($inspection.NetworkSettings.Networks.PSObject.Properties.Name)

    if ($networkNames.Count -eq 0) {
        throw "$containerName is not attached to the approved internal restore network"
    }

    if ($inspection.HostConfig.NetworkMode -eq 'host') {
        throw "$containerName uses the host network"
    }

    $publishedPorts = @(
        $inspection.NetworkSettings.Ports.PSObject.Properties |
            Where-Object { $null -ne $_.Value }
    )
    if ($publishedPorts.Count -gt 0) {
        throw "$containerName publishes host ports"
    }

    $extraHosts = @($inspection.HostConfig.ExtraHosts)
    if ($extraHosts | Where-Object { $_ -match 'host-gateway|host\.docker\.internal' }) {
        throw "$containerName has a host gateway entry"
    }

    foreach ($networkName in $networkNames) {
        $network = @(Invoke-DockerJson -Arguments @('network', 'inspect', $networkName))[0]
        if ($network.Internal -ne $true) {
            throw "$containerName is attached to non-internal network $networkName"
        }
    }

    Write-Host "ISOLATED $containerName networks=$($networkNames -join ',')"
}

Write-Host "ISOLATION_OK containers=$($containerNames.Count)"
