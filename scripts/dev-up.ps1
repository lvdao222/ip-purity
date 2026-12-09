$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root '.runtime'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'server.log'
$proc = Start-Process -FilePath 'node' `
    -ArgumentList @("`"$(Join-Path $root 'src\server\index.ts')`"") `
    -WorkingDirectory $root `
    -RedirectStandardOutput $log `
    -RedirectStandardError "$log.err" `
    -WindowStyle Hidden `
    -PassThru
Start-Sleep -Seconds 4
Write-Output "pid=$($proc.Id)"
try {
    Invoke-RestMethod 'http://127.0.0.1:7788/api/health' -TimeoutSec 5 | ConvertTo-Json -Compress
} catch {
    Write-Output "health err: $($_.Exception.Message)"
    Get-Content $log -ErrorAction SilentlyContinue | Select-Object -Last 20
    Get-Content "$log.err" -ErrorAction SilentlyContinue | Select-Object -Last 20
}
