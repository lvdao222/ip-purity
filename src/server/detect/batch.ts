import { randomUUID } from 'node:crypto';
import type { Settings } from '../config.ts';
import { ClashClient, GROUP_TYPES } from '../clash/client.ts';
import { loadProxiesRaw, proxyNamesFromBlock, startSidecar } from '../clash/sidecar.ts';
import { getEgressIp } from './ip.ts';
import { buildReport } from './report.ts';
import type { BatchProgress, NodeReport, SourceTrace } from '../types.ts';
import { createRun, finishRun, saveReport } from '../db.ts';
import { resetProxyAgent } from '../http.ts';

export interface BatchOptions {
  settings: Settings;
  exe: string;
  configFile: string;
  nodes: string[];
  clashDelay: (node: string) => Promise<number | null>;
  fast: boolean;
  clientTimezone: string | null;
  onProgress: (progress: BatchProgress) => void;
  onReport: (report: NodeReport) => void;
  signal: AbortSignal;
}

interface Job {
  node: string;
  sidecarIndex: number;
}

const SKIP = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'COMPATIBLE', 'GLOBAL']);

export async function resolveNodes(client: ClashClient, groups?: string[]): Promise<string[]> {
  const proxies = await client.proxies();
  const all = proxies.proxies;
  const names = new Set<string>();

  const roots = groups?.length
    ? groups
    : Object.values(all)
        .filter((p) => p.type === 'Selector')
        .map((p) => p.name);

  const walk = (name: string) => {
    const entry = all[name];
    if (!entry) return;
    if (SKIP.has(name)) return;
    if (!GROUP_TYPES.has(entry.type)) {
      names.add(name);
      return;
    }
    for (const child of entry.all ?? []) walk(child);
  };

  for (const root of roots) walk(root);
  return [...names];
}

export async function runBatch(opts: BatchOptions): Promise<{ runId: string; reports: NodeReport[] }> {
  const { settings, exe, configFile, nodes, clashDelay, fast, clientTimezone, signal } = opts;
  const runId = randomUUID();
  createRun(runId, fast ? 'batch-fast' : 'batch', nodes.length);

  const raw = loadProxiesRaw(configFile);
  const available = new Set(raw.names);
  const targets = nodes.filter((n) => available.has(n));

  const workerCount = Math.max(1, Math.min(settings.batch.workers, Math.ceil(targets.length / 3) || 1));
  const reports: NodeReport[] = [];
  const progress: BatchProgress = {
    total: targets.length,
    done: 0,
    running: [],
    failed: 0,
    startedAt: Date.now(),
  };

  const emit = () => opts.onProgress({ ...progress, running: [...progress.running] });

  const queues: Job[][] = Array.from({ length: workerCount }, () => []);
  targets.forEach((node, i) => queues[i % workerCount].push({ node, sidecarIndex: i % workerCount }));

  const workers = queues.map(async (queue, index) => {
    if (!queue.length) return;
    const secret = `purity-${runId.slice(0, 8)}-${index}`;
    let sidecar: Awaited<ReturnType<typeof startSidecar>>;
    try {
      const wanted = new Set(queue.map((j) => j.node));
      const { block } = sliceProxies(raw.block, wanted);
      sidecar = await startSidecar({
        proxiesBlock: block,
        names: [...wanted].filter((n) => available.has(n)),
        index,
        exe,
        secret,
      });
    } catch (err) {
      for (const job of queue) {
        const report = failedReport(job.node, err);
        report.clashDelay = await clashDelay(job.node).catch(() => null);
        reports.push(report);
        saveReport(runId, report);
        opts.onReport(report);
        progress.done += 1;
        progress.failed += 1;
      }
      emit();
      return;
    }
    const proxy = `http://127.0.0.1:${sidecar.port}`;

    try {
      for (const job of queue) {
        if (signal.aborted) break;
        progress.running.push(job.node);
        emit();
        try {
          await sidecar.client.select('PROBE', job.node);
          await resetProxyAgent(proxy);
          await new Promise((r) => setTimeout(r, 120));
          const egress = await getEgressWithRetry(proxy);
          const report = await buildReport({
            node: job.node,
            ip: egress.ip,
            proxy,
            settings,
            clientTimezone,
            fast,
          });
          report.clashDelay = await clashDelay(job.node).catch(() => null);
          reports.push(report);
          saveReport(runId, report);
          opts.onReport(report);
        } catch (err) {
          progress.failed += 1;
          const report = failedReport(job.node, err);
          report.clashDelay = await clashDelay(job.node).catch(() => null);
          reports.push(report);
          saveReport(runId, report);
          opts.onReport(report);
        } finally {
          progress.running = progress.running.filter((n) => n !== job.node);
          progress.done += 1;
          emit();
        }
      }
    } finally {
      await sidecar.stop();
    }
  });

  await Promise.all(workers);
  progress.finishedAt = Date.now();
  finishRun(runId);
  emit();
  return { runId, reports };
}

async function getEgressWithRetry(proxy: string): Promise<{ ip: string; traces: SourceTrace[] }> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await getEgressIp(proxy);
    } catch (err) {
      lastError = err;
      await resetProxyAgent(proxy);
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function sliceProxies(
  block: string,
  wanted: Set<string>,
): { block: string; names: string[] } {
  const lines = block.split('\n');
  const kept: string[] = [];
  const names: string[] = [];
  let current: string[] | null = null;
  let currentName: string | null = null;

  const flush = () => {
    if (current && currentName && wanted.has(currentName)) {
      kept.push(...current);
      names.push(currentName);
    }
  };

  for (const line of lines) {
    if (/^\s*-\s*name:/.test(line)) {
      flush();
      current = [line];
      const match = /^\s*-\s*name:\s*(.+?)\s*$/.exec(line);
      currentName = match ? match[1].replace(/^['"]|['"]$/g, '') : null;
    } else if (current) {
      current.push(line);
    }
  }
  flush();

  return { block: kept.join('\n'), names };
}

function failedReport(node: string, err: unknown): NodeReport {
  return {
    node,
    ip: '',
    profile: null,
    origin: {
      registrationCountry: null,
      source: 'unknown',
      attribute: 'unknown',
      detail: '节点不可用',
    },
    risk: {
      proxy: null,
      hosting: null,
      mobile: null,
      vpn: null,
      tor: null,
      fraudScore: null,
      fraudSource: null,
      abuseConfidence: null,
      scamalytics: null,
    },
    ippure: null,
    blacklists: [],
    dns: {
      resolverIp: null,
      resolverOrg: null,
      resolverCountry: null,
      consistent: null,
      severity: 'unknown',
      detail: '节点不可用',
    },
    unlocks: [],
    score: 0,
    grade: 'F',
    items: [],
    sources: [],
    measuredAt: Date.now(),
    durationMs: 0,
    error: err instanceof Error ? err.message : String(err),
  };
}
