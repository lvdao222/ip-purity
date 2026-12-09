import type { ClashClient, ProxiesResponse } from './client.ts';

export const DELAY_TEST_URL = 'https://www.gstatic.com/generate_204';

export interface DelayProbe {
  get(node: string): Promise<number | null>;
  settle(): Promise<void>;
}

export interface DelayProbeOptions {
  timeoutMs?: number;
  concurrency?: number;
  historyTtlMs?: number;
}

export function startDelayProbe(
  client: ClashClient,
  nodes: string[],
  proxies: ProxiesResponse,
  opts: DelayProbeOptions = {},
): DelayProbe {
  const timeoutMs = opts.timeoutMs ?? 5000;
  const concurrency = Math.max(1, opts.concurrency ?? 12);
  const ttl = opts.historyTtlMs ?? 10 * 60_000;

  const results = new Map<string, Promise<number | null>>();
  const pendingNodes: string[] = [];

  for (const node of nodes) {
    const last = proxies.proxies[node]?.history?.at(-1);
    if (last && last.delay > 0 && isFresh(last.time, ttl)) {
      results.set(node, Promise.resolve(last.delay));
    } else {
      pendingNodes.push(node);
    }
  }

  const limiter = createLimiter(concurrency);
  for (const node of pendingNodes) {
    results.set(
      node,
      limiter(() => client.delay(node, { url: DELAY_TEST_URL, timeoutMs })),
    );
  }

  const settled = Promise.all([...results.values()]).then(() => undefined);

  return {
    get: (node) => results.get(node) ?? Promise.resolve(null),
    settle: () => settled.catch(() => undefined),
  };
}

function createLimiter(concurrency: number) {
  let active = 0;
  const waiters: Array<() => void> = [];

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= concurrency) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    } else {
      active += 1;
    }
    try {
      return await task();
    } finally {
      const next = waiters.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

function isFresh(time: string, ttlMs: number): boolean {
  const parsed = Date.parse(time.replace(/(\.\d{3})\d+/, '$1'));
  if (!Number.isFinite(parsed)) return false;
  const age = Date.now() - parsed;
  return age >= 0 && age < ttlMs;
}
