import { fetchText } from '../http.ts';
import type { SourceTrace, UnlockResult } from '../types.ts';

const BLOCKED_REGIONS = new Set(['CN', 'HK', 'RU', 'IR', 'KP', 'CU', 'SY', 'BY']);

function parseTrace(body: string): Record<string, string> {
  return Object.fromEntries(
    body
      .trim()
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => {
        const idx = line.indexOf('=');
        return [line.slice(0, idx), line.slice(idx + 1)];
      }),
  );
}

interface Outcome {
  result: UnlockResult;
  trace: SourceTrace;
}

function build(
  service: string,
  status: UnlockResult['status'],
  detail: string,
  started: number,
  ok = true,
  error?: string,
): Outcome {
  return {
    result: { service, status, detail },
    trace: { source: `unlock:${service}`, ok, ms: Date.now() - started, error },
  };
}

async function probeNetflix(proxy: string | null): Promise<Outcome> {
  const started = Date.now();
  const ids = ['80057281', '81040344', '81231974'];
  let blockedCount = 0;
  let okCount = 0;
  let lastError = '';

  for (const id of ids) {
    try {
      const res = await fetchText(`https://www.netflix.com/title/${id}`, {
        proxy,
        timeoutMs: 12_000,
      });
      if (res.status === 404) {
        blockedCount += 1;
      } else if (res.status >= 200 && res.status < 300) {
        if (res.body.includes('locally-unavailable')) blockedCount += 1;
        else okCount += 1;
      } else {
        lastError = `HTTP ${res.status}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (okCount === 0 && blockedCount === 0) {
    return build('Netflix', 'unknown', lastError || '全部请求失败', started, false, lastError);
  }
  if (okCount === 0) {
    return build('Netflix', 'blocked', `${blockedCount}/${ids.length} 个片源在本区不可播放`, started);
  }
  if (blockedCount === 0) {
    return build('Netflix', 'ok', `${okCount}/${ids.length} 个片源可播放`, started);
  }
  return build(
    'Netflix',
    'ok',
    `${okCount}/${ids.length} 个片源可播放（部分片源区域限制）`,
    started,
  );
}

async function probeDisney(proxy: string | null): Promise<Outcome> {
  const started = Date.now();
  try {
    const res = await fetchText('https://www.disneyplus.com/', { proxy, timeoutMs: 12_000 });
    if (res.status === 403) return build('Disney+', 'blocked', 'HTTP 403', started);
    if (res.status >= 400) return build('Disney+', 'unknown', `HTTP ${res.status}`, started);
    const lower = res.body.toLowerCase();
    if (
      lower.includes('not available in your region') ||
      lower.includes('not available in your country')
    ) {
      return build('Disney+', 'blocked', '页面提示地区不可用', started);
    }
    if (res.body.length < 5_000) {
      return build('Disney+', 'unknown', `响应过短 (${res.body.length}B)`, started);
    }
    return build('Disney+', 'ok', `首页可访问 (${Math.round(res.body.length / 1024)}KB)`, started);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return build('Disney+', 'unknown', message, started, false, message);
  }
}

async function probeYouTube(proxy: string | null): Promise<Outcome> {
  const started = Date.now();
  try {
    const res = await fetchText('https://www.youtube.com/premium', { proxy, timeoutMs: 12_000 });
    if (res.status >= 400) return build('YouTube Premium', 'unknown', `HTTP ${res.status}`, started);
    if (res.body.includes('Premium is not available in your country')) {
      return build('YouTube Premium', 'blocked', '页面明确提示本区不提供 Premium', started);
    }
    if (res.body.includes('"isPremium":true') || res.body.includes('premiumOffer')) {
      return build('YouTube Premium', 'ok', 'Premium 页面可访问', started);
    }
    if (res.body.length > 100_000) {
      return build('YouTube Premium', 'ok', 'Premium 页面可访问（无拒绝提示）', started);
    }
    return build('YouTube Premium', 'unknown', `响应过短 (${res.body.length}B)`, started);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return build('YouTube Premium', 'unknown', message, started, false, message);
  }
}

async function probeCloudflareFronted(
  service: string,
  host: string,
  proxy: string | null,
): Promise<Outcome> {
  const started = Date.now();
  try {
    const res = await fetchText(`https://${host}/cdn-cgi/trace`, { proxy, timeoutMs: 10_000 });
    if (res.status !== 200) return build(service, 'unknown', `HTTP ${res.status}`, started);
    const trace = parseTrace(res.body);
    const loc = trace.loc ?? '';
    if (!loc) return build(service, 'unknown', 'trace 无 loc 字段', started);
    if (BLOCKED_REGIONS.has(loc)) {
      return build(service, 'blocked', `边缘节点报告地区 ${loc}`, started);
    }
    return build(service, 'ok', `可达，边缘 ${trace.colo ?? '?'} / ${loc}`, started);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return build(service, 'unknown', message, started, false, message);
  }
}

async function probeGemini(proxy: string | null): Promise<Outcome> {
  const started = Date.now();
  try {
    const res = await fetchText('https://gemini.google.com/', {
      proxy,
      timeoutMs: 12_000,
      maxRedirections: 0,
    });
    const location = String(res.headers.location ?? '');
    if (location.includes('/sorry/')) {
      return build('Gemini', 'unknown', '触发 Google 人机验证，无法判定', started);
    }
    if (res.status >= 400) return build('Gemini', 'unknown', `HTTP ${res.status}`, started);
    if (res.body.includes('not available in your country')) {
      return build('Gemini', 'blocked', '页面提示本区不可用', started);
    }
    if (res.status >= 300) {
      return build('Gemini', 'ok', `跳转 ${location.slice(0, 60)}`, started);
    }
    return build('Gemini', 'ok', '页面可访问', started);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return build('Gemini', 'unknown', message, started, false, message);
  }
}

export async function checkUnlocks(
  proxy: string | null,
  concurrency = 3,
): Promise<{ results: UnlockResult[]; traces: SourceTrace[] }> {
  const probes = [
    () => probeNetflix(proxy),
    () => probeDisney(proxy),
    () => probeYouTube(proxy),
    () => probeCloudflareFronted('ChatGPT', 'chatgpt.com', proxy),
    () => probeCloudflareFronted('Claude', 'claude.ai', proxy),
    () => probeGemini(proxy),
  ];

  const results: UnlockResult[] = [];
  const traces: SourceTrace[] = [];

  for (let i = 0; i < probes.length; i += concurrency) {
    const batch = probes.slice(i, i + concurrency).map((fn) => fn());
    for (const outcome of await Promise.all(batch)) {
      results.push(outcome.result);
      traces.push(outcome.trace);
    }
  }

  return { results, traces };
}
