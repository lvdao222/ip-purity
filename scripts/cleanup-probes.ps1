$root = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $root '.runtime'

if (-not (Test-Path -LiteralPath $runtime)) {
    Write-Output "nothing to clean"
    exit 0
}

$runtimeRoot = (Resolve-Path -LiteralPath $runtime).Path

Get-ChildItem -LiteralPath $runtime -Directory |
    Where-Object { $_.Name -like 'sidecar-*' -or $_.Name -like 'full-*' -or $_.Name -like 'hy2-*' } |
    ForEach-Object {
        if (-not $_.FullName.StartsWith($runtimeRoot + '\')) {
            Write-Output "skip $($_.FullName)"
            return
        }
        Remove-Item -LiteralPath $_.FullName -Recurse -Force
        Write-Output "removed $($_.FullName)"
    }

Get-ChildItem -LiteralPath $runtime -File |
    Where-Object { $_.Name -in @('geoip.dat', 'geosite.dat') } |
    ForEach-Object {
        Remove-Item -LiteralPath $_.FullName -Force
        Write-Output "removed $($_.FullName)"
    }
