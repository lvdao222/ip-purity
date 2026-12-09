import type { DnsLeak, NodeReport, RiskFlags, SourceTrace, UnlockResult } from '../types.ts';
import type { Settings } from '../config.ts';
import { lookupIp } from './ip.ts';
import { abuseipdb, dnsblLookup, proxycheck, scamalytics } from './risk.ts';
import { checkDnsLeak } from './dns.ts';
import { checkUnlocks } from './unlock.ts';
import { scoreReport } from './score.ts';
import { buildOrigin } from './origin.ts';
import { fetchIppure, type IppureLookup } from './ippure.ts';

export interface ReportInput {
  node: string;
  ip: string;
  proxy: string | null;
  settings: Settings;
  clientTimezone: string | null;
  fast: boolean;
  skipLeak?: boolean;
}

export async function buildReport(input: ReportInput): Promise<NodeReport> {
  const started = Date.now();
  const { node, ip, proxy, settings, clientTimezone, fast, skipLeak } = input;
  const sources: SourceTrace[] = [];
  const keys = settings.keys;

  const ippurePromise: Promise<IppureLookup | null> = skipLeak
    ? Promise.resolve(null)
    : fetchIppure(proxy, ip, Math.min(settings.batch.timeoutMs, 10_000));
  const [lookup, ippure] = await Promise.all([
    lookupIp(ip, proxy),
    ippurePromise,
  ]);
  sources.push(...lookup.traces);
  if (ippure) sources.push(ippure.trace);

  if (lookup.profile && ippure?.info?.countryCode) {
    lookup.profile.countrySources.push({
      source: 'ippure',
      countryCode: ippure.info.countryCode,
    });
  }

  const risk: RiskFlags = {
    proxy: lookup.risk.proxy ?? null,
    hosting: lookup.risk.hosting ?? null,
    mobile: lookup.risk.mobile ?? null,
    vpn: null,
    tor: null,
    fraudScore: ippure?.info?.fraudScore ?? null,
    fraudSource: ippure?.info?.fraudScore != null ? 'ippure' : null,
    abuseConfidence: null,
    scamalytics: null,
  };

  const [pc, scam, abuse] = await Promise.all([
    fast ? Promise.resolve(null) : proxycheck(ip, proxy, keys.proxycheck),
    fast ? Promise.resolve(null) : scamalytics(ip, proxy),
    keys.abuseipdb ? abuseipdb(ip, keys.abuseipdb) : Promise.resolve(null),
  ]);

  if (pc) {
    risk.vpn = pc.risk.vpn ?? risk.vpn;
    sources.push(pc.trace);
  }
  if (scam) {
    risk.scamalytics = scam.score;
    if (risk.fraudScore == null) {
      risk.fraudScore = scam.score;
      risk.fraudSource = 'scamalytics';
    }
    sources.push(scam.trace);
  }
  if (abuse) {
    risk.abuseConfidence = abuse.confidence;
    sources.push(abuse.trace);
  }

  const bl = fast
    ? { results: [], traces: [] }
    : await dnsblLookup(ip, proxy);
  sources.push(...bl.traces);

  const [origin, dns, unlocks] = await Promise.all([
    buildOrigin(lookup.profile, risk, ippure?.info),
    skipLeak
      ? Promise.resolve({
          resolverIp: null,
          resolverOrg: null,
          resolverCountry: null,
          consistent: null,
          severity: 'unknown' as const,
          detail: '查询指定 IP 时不做 DNS 泄露检测（本机并未连接到该 IP）',
        })
      : checkDnsLeak(proxy, lookup.profile, settings.localCountry),
    fast
      ? Promise.resolve({ results: [] as UnlockResult[], traces: [] as SourceTrace[] })
      : checkUnlocks(proxy, 4),
  ]);
  sources.push(...unlocks.traces);

  const base: Omit<NodeReport, 'score' | 'grade' | 'items'> = {
    node,
    ip,
    profile: lookup.profile,
    origin,
    risk,
    ippure: ippure?.info ?? null,
    blacklists: bl.results,
    dns,
    unlocks: unlocks.results,
    sources,
    measuredAt: Date.now(),
    durationMs: Date.now() - started,
  };

  const scored = scoreReport(base);
  return { ...base, ...scored };
}
