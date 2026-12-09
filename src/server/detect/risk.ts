import { fetchJson, fetchText } from '../http.ts';
import type { BlacklistResult, RiskFlags, SourceTrace } from '../types.ts';

interface ProxyCheck {
  status: string;
  [ip: string]:
    | string
    | {
        asn?: string;
        provider?: string;
        proxy?: string;
        type?: string;
        risk?: number;
        isocode?: string;
        country?: string;
      };
}

export async function proxycheck(
  ip: string,
  proxy: string | null,
  key: string,
): Promise<{ risk: Partial<RiskFlags>; trace: SourceTrace }> {
  const started = Date.now();
  const url = `https://proxycheck.io/v2/${ip}?vpn=1&asn=1&risk=1${key ? `&key=${key}` : ''}`;
  try {
    const data = await fetchJson<ProxyCheck>(url, { proxy });
    const entry = data[ip];
    const record = typeof entry === 'object' && entry !== null ? entry : null;
    return {
      risk: {
        vpn: record?.proxy === 'yes' ? true : record?.proxy === 'no' ? false : null,
        proxy: record?.proxy === 'yes' ? true : record?.proxy === 'no' ? false : null,
      },
      trace: { source: 'proxycheck.io', ok: true, ms: Date.now() - started },
    };
  } catch (err) {
    return {
      risk: {},
      trace: {
        source: 'proxycheck.io',
        ok: false,
        ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

export async function scamalytics(
  ip: string,
  proxy: string | null,
): Promise<{ score: number | null; trace: SourceTrace }> {
  const started = Date.now();
  try {
    const res = await fetchText(`https://scamalytics.com/ip/${ip}`, { proxy, timeoutMs: 12_000 });
    const match = /Fraud Score:\s*(\d+)/i.exec(res.body);
    return {
      score: match ? Number(match[1]) : null,
      trace: { source: 'scamalytics.com', ok: true, ms: Date.now() - started },
    };
  } catch (err) {
    return {
      score: null,
      trace: {
        source: 'scamalytics.com',
        ok: false,
        ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

export async function abuseipdb(
  ip: string,
  key: string,
): Promise<{ confidence: number | null; trace: SourceTrace }> {
  const started = Date.now();
  if (!key) {
    return {
      confidence: null,
      trace: { source: 'abuseipdb', ok: false, ms: 0, error: 'needs api key' },
    };
  }
  try {
    const res = await fetchText(
      `https://api.abuseipdb.com/api/v2/check?ipAddress=${ip}&maxAgeInDays=90`,
      { headers: { key, accept: 'application/json' }, timeoutMs: 10_000 },
    );
    const json = JSON.parse(res.body) as { data?: { abuseConfidenceScore?: number } };
    return {
      confidence: json.data?.abuseConfidenceScore ?? null,
      trace: { source: 'abuseipdb', ok: true, ms: Date.now() - started },
    };
  } catch (err) {
    return {
      confidence: null,
      trace: {
        source: 'abuseipdb',
        ok: false,
        ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

const DNSBLS = [
  { zone: 'bl.spamcop.net', name: 'SpamCop' },
  { zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT L1' },
  { zone: 'all.s5h.net', name: 's5h.net' },
  { zone: 'dnsbl.dronebl.org', name: 'DroneBL' },
  { zone: 'b.barracudacentral.org', name: 'Barracuda' },
];

interface DohAnswer {
  Status: number;
  Answer?: { data: string }[];
}

const DOH_ENDPOINTS = [
  (name: string) => `https://cloudflare-dns.com/dns-query?name=${name}&type=A`,
  (name: string) => `https://dns.google/resolve?name=${name}&type=A`,
];

async function dohLookup(name: string, proxy: string | null): Promise<DohAnswer> {
  let lastError: unknown;
  for (const endpoint of DOH_ENDPOINTS) {
    try {
      return await fetchJson<DohAnswer>(endpoint(name), {
        proxy,
        timeoutMs: 8000,
        headers: { accept: 'application/dns-json' },
      });
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function dnsblLookup(
  ip: string,
  proxy: string | null,
): Promise<{ results: BlacklistResult[]; traces: SourceTrace[] }> {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    return { results: [], traces: [] };
  }
  const reversed = ip.split('.').reverse().join('.');
  const traces: SourceTrace[] = [];
  const results = await Promise.all(
    DNSBLS.map(async (bl) => {
      const started = Date.now();
      try {
        const data = await dohLookup(`${reversed}.${bl.zone}`, proxy);
        traces.push({ source: `dnsbl:${bl.zone}`, ok: true, ms: Date.now() - started });
        const listed = data.Status === 0 && (data.Answer?.length ?? 0) > 0;
        return {
          name: bl.name,
          listed,
          detail: listed ? (data.Answer ?? []).map((a) => a.data).join(', ') : undefined,
        };
      } catch (err) {
        traces.push({
          source: `dnsbl:${bl.zone}`,
          ok: false,
          ms: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        });
        return { name: bl.name, listed: null };
      }
    }),
  );
  return { results, traces };
}
