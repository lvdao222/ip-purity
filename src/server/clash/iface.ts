import { execFileSync } from 'node:child_process';
import os from 'node:os';

let cached: string | null | undefined;

/**
 * 找到承载默认路由的物理网卡。
 *
 * 为什么必须绑定：Clash Verge 的 TUN 会以 metric 0 抢走默认路由，
 * sidecar 发出的 UDP/QUIC（hysteria2 等）会被自己的 TUN 接回去，
 * 表现为握手超时。绑定物理网卡后流量直接走真实出口。
 */
export function physicalInterface(): string | null {
  if (cached !== undefined) return cached;
  if (os.platform() !== 'win32') {
    cached = null;
    return cached;
  }
  try {
    const script = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      '$OutputEncoding = [System.Text.Encoding]::UTF8',
      "$routes = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |",
      '  Where-Object { $_.NextHop -ne "0.0.0.0" } |',
      '  Sort-Object InterfaceMetric, RouteMetric;',
      'foreach ($r in $routes) {',
      '  $a = Get-NetAdapter -InterfaceIndex $r.InterfaceIndex -ErrorAction SilentlyContinue;',
      '  if ($a -and $a.Status -eq "Up" -and $a.InterfaceDescription -notmatch "Tunnel|Wintun|WireGuard|Hyper-V") {',
      '    Write-Output $a.Name; break;',
      '  }',
      '}',
    ].join('\n');
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 8000, windowsHide: true },
    ).trim();
    cached = out.split(/\r?\n/)[0]?.trim() || null;
  } catch {
    cached = null;
  }
  return cached;
}
