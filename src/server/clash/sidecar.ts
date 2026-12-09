import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { RUNTIME_DIR, ensureDirs } from '../config.ts';
import { ClashClient } from './client.ts';
import { physicalInterface } from './iface.ts';
import { discoverClash } from './discover.ts';

export interface RawProxies {
  block: string;
  names: string[];
}

function stripQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function proxyNamesFromBlock(block: string): string[] {
  const names: string[] = [];
  for (const line of block.split('\n')) {
    const match = /^\s*-\s*name:\s*(.+?)\s*$/.exec(line);
    if (match) names.push(stripQuotes(match[1]));
  }
  return names;
}

/**
 * 直接截取配置里的 `proxies:` 原始文本块，避免任何 YAML 往返。
 * 原因：`short-id: 3206e665` 在 YAML 1.2 里会被当成浮点数并溢出成 Infinity，
 * 再序列化就变成 `.inf`，mihomo 报 invalid REALITY short ID。
 */
export function loadProxiesRaw(configFile: string): RawProxies {
  const lines = fs.readFileSync(configFile, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((line) => /^proxies:\s*$/.test(line));
  if (start === -1) return { block: '  []', names: [] };

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^[A-Za-z_][\w-]*:\s*/.test(lines[i])) {
      end = i;
      break;
    }
  }

  const block = lines.slice(start + 1, end).join('\n');
  return { block, names: proxyNamesFromBlock(block) };
}

export function buildSidecarConfig(
  proxiesBlock: string,
  names: string[],
  port: number,
  controllerPort: number,
  secret: string,
  iface?: string | null,
  hosts?: Record<string, string>,
): string {
  const groupList = names.map((name) => `      - ${JSON.stringify(name)}`).join('\n');
  const hostLines = Object.entries(hosts ?? {}).map(
    ([host, ip]) => `  ${JSON.stringify(host)}: ${JSON.stringify(ip)}`,
  );
  return [
    `mixed-port: ${port}`,
    'allow-lan: false',
    'mode: rule',
    'log-level: warning',
    'ipv6: false',
    `external-controller: 127.0.0.1:${controllerPort}`,
    `secret: ${JSON.stringify(secret)}`,
    'find-process-mode: off',
    'geodata-mode: false',
    'geo-auto-update: false',
    'unified-delay: true',
    ...(iface ? [`interface-name: ${JSON.stringify(iface)}`] : []),
    'dns:',
    '  enable: true',
    '  ipv6: false',
    '  enhanced-mode: normal',
    '  nameserver:',
    '    - 223.5.5.5',
    '    - 119.29.29.29',
    '  proxy-server-nameserver:',
    '    - 223.5.5.5',
    '    - 119.29.29.29',
    ...(hostLines.length ? ['hosts:', ...hostLines] : []),
    'proxies:',
    proxiesBlock,
    'proxy-groups:',
    '  - name: PROBE',
    '    type: select',
    '    proxies:',
    groupList,
    'rules:',
    '  - MATCH,PROBE',
    '',
  ].join('\n');
}

export interface SidecarOptions {
  proxiesBlock: string;
  names: string[];
  index: number;
  exe: string;
  secret: string;
  iface?: string | null;
}

export interface SidecarHandle {
  index: number;
  port: number;
  controllerPort: number;
  client: ClashClient;
  dir: string;
  stop: () => Promise<void>;
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function pickPorts(index: number): Promise<{ port: number; controllerPort: number }> {
  for (let bump = 0; bump < 40; bump += 1) {
    const port = 7911 + index * 2 + bump * 20;
    const controllerPort = 9101 + index * 2 + bump * 20;
    if ((await portFree(port)) && (await portFree(controllerPort))) {
      return { port, controllerPort };
    }
  }
  throw new Error('no free port for sidecar');
}

async function waitReady(client: ClashClient, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await client.version();
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(String(lastError));
}

/**
 * 主 Clash 的 TUN 会把 DNS 劫持成 fake-ip（198.18.x.x），sidecar 绑定物理网卡后
 * 拿不到这些地址，节点服务器域名就会解析失败。这里先用主 Clash 的 /dns/query
 * 拿真实 IP，再写进 sidecar 的 hosts，保证代理服务器域名能直连。
 */
async function resolveProxyHosts(proxiesBlock: string): Promise<Record<string, string>> {
  const hostnames = new Set<string>();
  for (const line of proxiesBlock.split('\n')) {
    const match = /^\s*(?:-\s*)?server:\s*(.+?)\s*$/.exec(line);
    if (!match) continue;
    const value = stripQuotes(match[1]);
    if (!value || net.isIP(value)) continue;
    hostnames.add(value);
  }
  if (!hostnames.size) return {};

  const discovered = discoverClash();
  if (!discovered) return {};
  const client = new ClashClient(`http://${discovered.controller}`, discovered.secret);
  const hosts: Record<string, string> = {};

  await Promise.all(
    [...hostnames].map(async (host) => {
      try {
        const answer = await client.get<{ Answer?: { type: number; data: string }[] }>(
          `/dns/query?name=${encodeURIComponent(host)}&type=A`,
        );
        const ip = answer.Answer?.find((item) => item.type === 1)?.data;
        if (ip && net.isIP(ip) === 4) hosts[host] = ip;
      } catch {
        /* 主 Clash 不可用时退回 sidecar 自己的 DNS */
      }
    }),
  );
  return hosts;
}

export async function startSidecar(opts: SidecarOptions): Promise<SidecarHandle> {
  ensureDirs();
  const { port, controllerPort } = await pickPorts(opts.index);
  const dir = path.join(RUNTIME_DIR, `sidecar-${opts.index}-${Date.now()}`);
  fs.mkdirSync(dir, { recursive: true });
  const hosts = await resolveProxyHosts(opts.proxiesBlock);

  const configPath = path.join(dir, 'config.yaml');
  fs.writeFileSync(
    configPath,
    buildSidecarConfig(
      opts.proxiesBlock,
      opts.names,
      port,
      controllerPort,
      opts.secret,
      opts.iface ?? physicalInterface(),
      hosts,
    ),
    'utf8',
  );

  const logFile = path.join(dir, 'sidecar.log');
  const log = fs.openSync(logFile, 'a');
  let proc: ChildProcess | null = spawn(opts.exe, ['-f', configPath, '-d', dir], {
    windowsHide: true,
    stdio: ['ignore', log, log],
  });
  fs.closeSync(log);

  const client = new ClashClient(`http://127.0.0.1:${controllerPort}`, opts.secret);

  const stop = async (keepDir = false) => {
    if (proc && !proc.killed) {
      try {
        proc.kill();
      } catch {
        /* ignore */
      }
    }
    proc = null;
    await new Promise((r) => setTimeout(r, 150));
    if (!keepDir) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  };

  try {
    await waitReady(client);
  } catch (err) {
    let tail = '';
    try {
      tail = fs.readFileSync(logFile, 'utf8').split('\n').slice(-6).join('\n');
    } catch {
      /* ignore */
    }
    await stop(true);
    throw new Error(`sidecar ${opts.index} (port ${port}) failed: ${String(err)} ${tail}`);
  }

  return { index: opts.index, port, controllerPort, client, dir, stop };
}

/** 清理上次异常退出留下的 sidecar 目录，避免 .runtime 越积越多。 */
export function pruneRuntimeDirs(): number {
  ensureDirs();
  let removed = 0;
  for (const entry of fs.readdirSync(RUNTIME_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!/^sidecar-\d+-\d+$/.test(entry.name)) continue;
    try {
      fs.rmSync(path.join(RUNTIME_DIR, entry.name), { recursive: true, force: true });
      removed += 1;
    } catch {
      /* ignore */
    }
  }
  return removed;
}
