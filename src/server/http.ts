import { Agent, ProxyAgent, request } from 'undici';

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_HEADER_SIZE = 64 * 1024;

const direct = new Agent({ connect: { timeout: 10_000 }, maxHeaderSize: MAX_HEADER_SIZE });
const proxied = new Map<string, ProxyAgent>();

function agentFor(proxy?: string | null) {
  if (!proxy) return direct;
  let agent = proxied.get(proxy);
  if (!agent) {
    agent = new ProxyAgent({
      uri: proxy,
      connect: { timeout: 10_000 },
      maxHeaderSize: MAX_HEADER_SIZE,
    });
    proxied.set(proxy, agent);
  }
  return agent;
}

export interface FetchOptions {
  proxy?: string | null;
  timeoutMs?: number;
  headers?: Record<string, string>;
  maxRedirections?: number;
  signal?: AbortSignal;
}

export interface FetchResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  ms: number;
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const started = Date.now();
  const timeout = opts.timeoutMs ?? 15_000;
  const maxRedirects = opts.maxRedirections ?? 3;
  let target = url;

  for (let hop = 0; ; hop += 1) {
    const res = await request(target, {
      dispatcher: agentFor(opts.proxy),
      method: 'GET',
      headers: {
        'user-agent': UA,
        'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8',
        ...opts.headers,
      },
      headersTimeout: timeout,
      bodyTimeout: timeout,
      signal: opts.signal,
    });

    const location = res.headers.location;
    if (
      res.statusCode >= 300 &&
      res.statusCode < 400 &&
      typeof location === 'string' &&
      hop < maxRedirects
    ) {
      await res.body.dump();
      target = new URL(location, target).toString();
      continue;
    }

    const body = await res.body.text();
    return { status: res.statusCode, headers: res.headers, body, ms: Date.now() - started };
  }
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchText(url, opts);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status}`);
  }
  return JSON.parse(res.body) as T;
}

export async function closeAgents(): Promise<void> {
  await Promise.all([direct.close(), ...[...proxied.values()].map((a) => a.close())]);
  proxied.clear();
}

/**
 * 切换代理节点后必须调用。
 *
 * undici 会按 origin 复用连接，而 HTTP 代理的 CONNECT 隧道是「绑定当时那个节点」的。
 * 不复用池就会一直走旧节点，批量检测会出现「节点 A 的 IP 记到节点 B 头上」。
 */
export async function resetProxyAgent(proxy: string): Promise<void> {
  const agent = proxied.get(proxy);
  if (!agent) return;
  proxied.delete(proxy);
  try {
    await agent.close();
  } catch {
    /* ignore */
  }
}
