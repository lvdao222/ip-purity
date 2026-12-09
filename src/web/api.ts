import type { BatchProgress, ClashStatus, NodeReport, SettingsPayload } from './types.ts';

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

export const api = {
  status: () => json<ClashStatus>('/api/clash/status'),
  settings: () => json<SettingsPayload>('/api/settings'),
  saveSettings: (body: unknown) =>
    json('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  detectCurrent: (mode: 'clash' | 'direct', fast: boolean) =>
    json<NodeReport>('/api/detect/current', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode,
        fast,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    }),
  detectIp: (ip: string) =>
    json<NodeReport>('/api/detect/ip', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ip, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    }),
  select: (group: string, node: string) =>
    json('/api/clash/select', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ group, node }),
    }),
  history: () =>
    json<{ runs: unknown[]; reports: NodeReport[] }>('/api/history'),
};

export interface BatchHandlers {
  onStart: (data: { total: number }) => void;
  onProgress: (progress: BatchProgress) => void;
  onReport: (report: NodeReport) => void;
  onDone: (data: { runId: string; count: number }) => void;
  onError: (message: string) => void;
}

export function startBatch(
  opts: { groups: string[]; fast: boolean },
  handlers: BatchHandlers,
): { close: () => void } {
  const params = new URLSearchParams({
    fast: opts.fast ? '1' : '0',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (opts.groups.length) params.set('groups', opts.groups.join(','));

  const source = new EventSource(`/api/batch/stream?${params.toString()}`);
  const on = <T,>(name: string, fn: (data: T) => void) => {
    source.addEventListener(name, (event) => {
      fn(JSON.parse((event as MessageEvent).data) as T);
    });
  };

  on('start', handlers.onStart);
  on('progress', handlers.onProgress);
  on('report', handlers.onReport);
  on('done', handlers.onDone);
  on('error', (data: { error: string }) => {
    handlers.onError(data.error);
    source.close();
  });
  source.onerror = () => {
    source.close();
  };

  return { close: () => source.close() };
}
