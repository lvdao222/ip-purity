import { fetchJson, fetchText } from '../http.ts';
import type { IpProfile, RiskFlags, SourceTrace } from '../types.ts';

interface IpWho {
  ip: string;
  success: boolean;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  connection?: { asn?: number; org?: string; isp?: string };
  timezone?: { id?: string };
}

interface IpApi {
  status: string;
  query?: string;
  country?: string;
  countryCode?: string;
  regionName?: string;
  city?: string;
  isp?: string;
  org?: string;
  as?: string;
  asname?: string;
  proxy?: boolean;
  hosting?: boolean;
  mobile?: boolean;
}

interface Ipsb {
  ip: string;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  asn?: number;
  asn_organization?: string;
  isp?: string;
  timezone?: string;
  latitude?: number;
  longitude?: number;
}

export interface IpInfoResult {
  profile: IpProfile;
  risk: Partial<RiskFlags>;
  traces: SourceTrace[];
}

async function timed<T>(
  source: string,
  fn: () => Promise<T>,
  traces: SourceTrace[],
): Promise<T | null> {
  const started = Date.now();
  try {
    const value = await fn();
    traces.push({ source, ok: true, ms: Date.now() - started });
    return value;
  } catch (err) {
    traces.push({
      source,
      ok: false,
      ms: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function getEgressIp(proxy: string | null): Promise<{ ip: string; traces: SourceTrace[] }> {
  const traces: SourceTrace[] = [];
  const ipwho = await timed(
    'ipwho.is',
    () => fetchJson<IpWho>('https://ipwho.is/', { proxy }),
    traces,
  );
  if (ipwho?.success && ipwho.ip) return { ip: ipwho.ip, traces };

  const ipify = await timed(
    'ipify',
    () => fetchJson<{ ip: string }>('https://api.ipify.org?format=json', { proxy }),
    traces,
  );
  if (ipify?.ip) return { ip: ipify.ip, traces };

  throw new Error('unable to determine egress ip');
}

export async function lookupIp(ip: string, proxy: string | null): Promise<IpInfoResult> {
  const traces: SourceTrace[] = [];
  const [ipwho, ipapi, ipsb] = await Promise.all([
    timed(
      'ipwho.is',
      () => fetchJson<IpWho>(`https://ipwho.is/${ip}`, { proxy }),
      traces,
    ),
    timed(
      'ip-api.com',
      () =>
        fetchJson<IpApi>(
          `http://ip-api.com/json/${ip}?fields=status,query,country,countryCode,regionName,city,isp,org,as,asname,proxy,hosting,mobile`,
          { proxy },
        ),
      traces,
    ),
    timed('api.ip.sb', () => fetchJson<Ipsb>(`https://api.ip.sb/geoip/${ip}`, { proxy }), traces),
  ]);

  const profile: IpProfile = {
    ip,
    country: ipwho?.country ?? ipapi?.country ?? ipsb?.country ?? null,
    countryCode: ipwho?.country_code ?? ipapi?.countryCode ?? ipsb?.country_code ?? null,
    region: ipwho?.region ?? ipapi?.regionName ?? ipsb?.region ?? null,
    city: ipwho?.city ?? ipapi?.city ?? ipsb?.city ?? null,
    asn: ipwho?.connection?.asn ?? ipsb?.asn ?? parseAsn(ipapi?.as) ?? null,
    asnOrg: ipwho?.connection?.org ?? ipsb?.asn_organization ?? ipapi?.asname ?? ipapi?.org ?? null,
    isp: ipwho?.connection?.isp ?? ipapi?.isp ?? ipsb?.isp ?? null,
    timezone: ipwho?.timezone?.id ?? ipsb?.timezone ?? null,
    latitude: ipwho?.latitude ?? ipsb?.latitude ?? null,
    longitude: ipwho?.longitude ?? ipsb?.longitude ?? null,
    countrySources: [
      { source: 'ipwho.is', countryCode: ipwho?.country_code ?? null },
      { source: 'ip-api.com', countryCode: ipapi?.countryCode ?? null },
      { source: 'api.ip.sb', countryCode: ipsb?.country_code ?? null },
    ],
  };

  const risk: Partial<RiskFlags> = {};
  if (ipapi) {
    risk.proxy = ipapi.proxy ?? null;
    risk.hosting = ipapi.hosting ?? null;
    risk.mobile = ipapi.mobile ?? null;
  }

  return { profile, risk, traces };
}

function parseAsn(as: string | undefined): number | null {
  if (!as) return null;
  const match = /^AS(\d+)/.exec(as.trim());
  return match ? Number(match[1]) : null;
}

export async function cloudflareTrace(
  proxy: string | null,
): Promise<{ ip: string; colo: string; loc: string } | null> {
  try {
    const res = await fetchText('https://1.1.1.1/cdn-cgi/trace', { proxy, timeoutMs: 8000 });
    const map = Object.fromEntries(
      res.body
        .trim()
        .split('\n')
        .map((line) => {
          const idx = line.indexOf('=');
          return [line.slice(0, idx), line.slice(idx + 1)];
        }),
    );
    return { ip: map.ip ?? '', colo: map.colo ?? '', loc: map.loc ?? '' };
  } catch {
    return null;
  }
}
