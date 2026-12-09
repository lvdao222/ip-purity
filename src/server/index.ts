import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { PORT, ROOT, loadSettings, saveSettings, type Settings } from './config.ts';
import { ClashClient, GROUP_TYPES } from './clash/client.ts';
import { startDelayProbe, type DelayProbe } from './clash/delay.ts';
import { discoverClash, findMihomo, runtimeConfigPath } from './clash/discover.ts';
import { getEgressIp, lookupIp } from './detect/ip.ts';
import { buildReport } from './detect/report.ts';
import { resolveNodes, runBatch } from './detect/batch.ts';
import { pruneRuntimeDirs } from './clash/sidecar.ts';
import { persistSelection } from './clash/persist.ts';
import { resetProxyAgent } from './http.ts';
import { latestRunReports, listReports, listRuns, nodeHistory, pruneFailedRuns } from './db.ts';
import type { BatchProgress, NodeReport } from './types.ts';

const app = Fastify({ logger: false });

pruneRuntimeDirs();

app.addHook('onSend', async (_req, reply) => {
  reply.header('cache-control', 'no-store');
});

function activeClient(): ClashClient | null {
  const settings = loadSettings();
  const discovered = discoverClash();
  const controller = settings.controller ?? discovered?.controller;
  if (!controller) return null;
  const secret = settings.secret ?? discovered?.secret ?? null;
  const base = controller.startsWith('http') ? controller : `http://${controller}`;
  return new ClashClient(base, secret);
}

app.get('/api/health', async () => ({ ok: true, version: '0.1.0' }));

app.post('/api/history/prune', async () => ({ removed: pruneFailedRuns() }));

app.get('/api/settings', async () => {
  const settings = loadSettings();
  const discovered = discoverClash();
  return {
    settings,
    discovered: discovered
      ? { controller: discovered.controller, source: discovered.source, mixedPort: discovered.mixedPort }
      : null,
    mihomo: findMihomo(),
    configFile: runtimeConfigPath(),
  };
});

app.put('/api/settings', async (req) => {
  const body = req.body as Partial<Settings>;
  const current = loadSettings();
  const next: Settings = {
    ...current,
    ...body,
    keys: { ...current.keys, ...(body.keys ?? {}) },
    batch: { ...current.batch, ...(body.batch ?? {}) },
  };
  return saveSettings(next);
});

app.get('/api/clash/status', async () => {
  const client = activeClient();
  if (!client) return { connected: false, reason: '未发现 Clash 配置' };
  try {
    const [version, proxies] = await Promise.all([client.version(), client.proxies()]);
    const groups = Object.values(proxies.proxies).filter((p) => GROUP_TYPES.has(p.type));
    return {
      connected: true,
      base: client.base,
      version: version.version,
      groups: groups.map((g) => ({
        name: g.name,
        type: g.type,
        now: g.now ?? null,
        count: g.all?.length ?? 0,
      })),
    };
  } catch (err) {
    return {
      connected: false,
      base: client.base,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
});

app.post('/api/clash/select', async (req, reply) => {
  const body = req.body as { group?: string; node?: string };
  if (!body.group || !body.node) return reply.code(400).send({ error: 'group and node required' });
  const client = activeClient();
  if (!client) return reply.code(503).send({ error: 'clash not available' });
  try {
    await client.select(body.group, body.node);
    return { ok: true, group: body.group, node: body.node, persisted: false };
  } catch (err) {
    return reply.code(502).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/clash/persist', async (req, reply) => {
  const body = req.body as { group?: string; node?: string; confirm?: boolean };
  if (!body.group || !body.node) return reply.code(400).send({ error: 'group and node required' });
  if (body.confirm !== true) {
    return reply.code(400).send({ error: '需要 confirm: true 才能写入 profiles.yaml' });
  }
  try {
    return persistSelection(body.group, body.node);
  } catch (err) {
    return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/nodes', async () => {
  const client = activeClient();
  if (!client) return { connected: false, nodes: [] };
  try {
    const proxies = await client.proxies();
    const nodes = Object.values(proxies.proxies)
      .filter((p) => !GROUP_TYPES.has(p.type))
      .map((p) => ({ name: p.name, type: p.type, delay: p.history?.at(-1)?.delay ?? null }));
    return { connected: true, nodes };
  } catch (err) {
    return { connected: false, nodes: [], reason: err instanceof Error ? err.message : String(err) };
  }
});

app.get('/api/history', async (req) => {
  const query = req.query as { runId?: string; limit?: string };
  const limit = Math.min(Number(query.limit ?? 200) || 200, 1000);
  return { runs: listRuns(40), reports: listReports(query.runId, limit) };
});

app.get('/api/history/node/:node', async (req) => {
  const { node } = req.params as { node: string };
  return { node, history: nodeHistory(decodeURIComponent(node)) };
});

app.get('/api/history/latest', async () => ({ reports: latestRunReports() }));

interface DetectBody {
  mode?: 'clash' | 'direct' | 'proxy';
  proxy?: string;
  fast?: boolean;
  timezone?: string;
}

app.post('/api/detect/current', async (req, reply) => {
  const body = (req.body ?? {}) as DetectBody;
  const settings = loadSettings();
  let proxy: string | null = body.proxy ?? settings.proxy;
  if (body.mode === 'direct') proxy = null;
  if (body.mode === 'clash') proxy = settings.proxy;

  try {
    await resetProxyAgent(proxy ?? '');
    const egress = await getEgressIp(proxy);
    const report = await buildReport({
      node: body.mode === 'direct' ? 'DIRECT' : '当前出口',
      ip: egress.ip,
      proxy,
      settings,
      clientTimezone: body.timezone ?? null,
      fast: body.fast ?? false,
    });
    return report;
  } catch (err) {
    return reply.code(502).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/detect/ip', async (req, reply) => {
  const body = req.body as { ip?: string; timezone?: string };
  if (!body.ip) return reply.code(400).send({ error: 'ip required' });
  const settings = loadSettings();
  try {
    const report = await buildReport({
      node: body.ip,
      ip: body.ip,
      proxy: null,
      settings,
      clientTimezone: body.timezone ?? null,
      fast: false,
      skipLeak: true,
    });
    return report;
  } catch (err) {
    return reply.code(502).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

const running = new Set<AbortController>();

app.post('/api/batch/cancel', async () => {
  for (const controller of running) controller.abort();
  return { ok: true, cancelled: running.size };
});

app.get('/api/batch/stream', async (req, reply) => {
  const body = req.query as { groups?: string; fast?: string; timezone?: string };
  const settings = loadSettings();
  const client = activeClient();
  const exe = settings.mihomoPath ?? findMihomo();
  const configFile = runtimeConfigPath();

  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });

  const send = (event: string, data: unknown) => {
    reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  if (!client || !exe || !configFile) {
    send('error', { error: 'Clash 或 mihomo 不可用，请检查设置' });
    reply.raw.end();
    return reply;
  }

  const groups = body.groups ? body.groups.split(',').filter(Boolean) : [];
  const controller = new AbortController();
  running.add(controller);

  req.raw.on('close', () => controller.abort());

  let nodes: string[];
  let delayProbe: DelayProbe;
  try {
    const proxies = await client.proxies();
    nodes = await resolveNodes(client, groups);
    delayProbe = startDelayProbe(client, nodes, proxies, {
      timeoutMs: Math.min(5000, settings.batch.timeoutMs),
    });
  } catch (err) {
    send('error', { error: err instanceof Error ? err.message : String(err) });
    reply.raw.end();
    return reply;
  }

  if (!nodes.length) {
    send('error', { error: '没有可检测的节点' });
    reply.raw.end();
    return reply;
  }

  send('start', { total: nodes.length });

  try {
    const result = await runBatch({
      settings,
      exe,
      configFile,
      nodes,
      clashDelay: (node) => delayProbe.get(node),
      fast: body.fast === '1',
      clientTimezone: body.timezone ?? null,
      signal: controller.signal,
      onProgress: (progress: BatchProgress) => send('progress', progress),
      onReport: (report: NodeReport) => send('report', report),
    });
    send('done', { runId: result.runId, count: result.reports.length });
  } catch (err) {
    send('error', { error: err instanceof Error ? err.message : String(err) });
  } finally {
    running.delete(controller);
    reply.raw.end();
  }
  return reply;
});

const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  const { default: fastifyStatic } = await import('@fastify/static').catch(() => ({ default: null }));
  if (fastifyStatic) {
    await app.register(fastifyStatic, { root: dist, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.raw.url?.startsWith('/api')) return reply.code(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }
}

await app.listen({ port: PORT, host: '127.0.0.1' });
console.log(`ip-purity server on http://127.0.0.1:${PORT}`);
