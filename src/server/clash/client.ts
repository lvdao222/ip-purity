export interface ProxyEntry {
  name: string;
  type: string;
  now?: string;
  all?: string[];
  history?: { time: string; delay: number }[];
}

export interface ProxiesResponse {
  proxies: Record<string, ProxyEntry>;
}

export class ClashClient {
  readonly base: string;
  private readonly secret?: string | null;

  constructor(base: string, secret?: string | null) {
    this.base = base;
    this.secret = secret;
  }

  private headers(): Record<string, string> {
    return this.secret ? { authorization: `Bearer ${this.secret}` } : {};
  }

  async get<T>(apiPath: string): Promise<T> {
    const res = await fetch(`${this.base}${apiPath}`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Clash API ${res.status} ${apiPath}`);
    return (await res.json()) as T;
  }

  async put(apiPath: string, body: unknown): Promise<void> {
    const res = await fetch(`${this.base}${apiPath}`, {
      method: 'PUT',
      headers: { ...this.headers(), 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Clash API ${res.status} ${apiPath}`);
  }

  version(): Promise<{ version: string; meta?: boolean }> {
    return this.get('/version');
  }

  proxies(): Promise<ProxiesResponse> {
    return this.get('/proxies');
  }

  select(group: string, node: string): Promise<void> {
    return this.put(`/proxies/${encodeURIComponent(group)}`, { name: node });
  }

  async delay(
    name: string,
    opts: { url?: string; timeoutMs?: number } = {},
  ): Promise<number | null> {
    const query = new URLSearchParams({
      url: opts.url ?? 'https://www.gstatic.com/generate_204',
      timeout: String(opts.timeoutMs ?? 5000),
    });
    try {
      const res = await this.get<{ delay: number }>(
        `/proxies/${encodeURIComponent(name)}/delay?${query.toString()}`,
      );
      return res.delay > 0 ? res.delay : null;
    } catch {
      return null;
    }
  }
}

export const GROUP_TYPES = new Set(['Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Relay']);
