import { fetchText } from '../http.ts';
import type { IppureInfo, SourceTrace } from '../types.ts';

interface RawIppure {
  ip?: unknown;
  asn?: unknown;
  asOrganization?: unknown;
  country?: unknown;
  countryCode?: unknown;
  region?: unknown;
  city?: unknown;
  timezone?: unknown;
  fraudScore?: unknown;
  isResidential?: unknown;
  isBroadcast?: unknown;
}

export interface IppureLookup {
  info: IppureInfo | null;
  trace: SourceTrace;
}

export async function fetchIppure(
  proxy: string | null,
  expectedIp: string,
  timeoutMs = 8000,
): Promise<IppureLookup> {
  const started = Date.now();
  try {
    const res = await fetchText('https://my.ippure.com/v1/info', {
      proxy,
      timeoutMs,
      headers: { accept: 'application/json' },
    });
    const mitigated = res.headers['cf-mitigated'];
    if (res.status === 403 && mitigated) {
      return failed(started, 'Cloudflare challenge（该出口 IP 被要求人机验证）');
    }
    if (res.status !== 200) {
      return failed(started, `HTTP ${res.status}`);
    }
    const raw = JSON.parse(res.body) as RawIppure;
    const ip = text(raw.ip);
    if (!ip) return failed(started, '返回内容缺少 IP');
    if (expectedIp && ip !== expectedIp) {
      return failed(started, `出口不一致：期望 ${expectedIp}，实际 ${ip}`);
    }

    return {
      info: {
        ip,
        asn: number(raw.asn),
        asOrganization: text(raw.asOrganization),
        country: text(raw.country),
        countryCode: text(raw.countryCode)?.toUpperCase() ?? null,
        region: text(raw.region),
        city: text(raw.city),
        timezone: text(raw.timezone),
        fraudScore: number(raw.fraudScore),
        isResidential: bool(raw.isResidential),
        isBroadcast: bool(raw.isBroadcast),
      },
      trace: { source: 'ippure', ok: true, ms: Date.now() - started },
    };
  } catch (err) {
    return failed(started, err instanceof Error ? err.message : String(err));
  }
}

function failed(started: number, error: string): IppureLookup {
  return {
    info: null,
    trace: { source: 'ippure', ok: false, ms: Date.now() - started, error },
  };
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function number(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function bool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}
