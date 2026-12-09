export interface SourceTrace {
  source: string;
  ok: boolean;
  ms: number;
  error?: string;
}

export interface IpProfile {
  ip: string;
  country: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  asn: number | null;
  asnOrg: string | null;
  isp: string | null;
  timezone: string | null;
  latitude: number | null;
  longitude: number | null;
  countrySources: { source: string; countryCode: string | null }[];
}

export interface RiskFlags {
  proxy: boolean | null;
  hosting: boolean | null;
  mobile: boolean | null;
  vpn: boolean | null;
  tor: boolean | null;
  fraudScore: number | null;
  fraudSource: 'ippure' | 'scamalytics' | null;
  abuseConfidence: number | null;
  scamalytics: number | null;
}

export interface IppureInfo {
  ip: string;
  asn: number | null;
  asOrganization: string | null;
  country: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  timezone: string | null;
  fraudScore: number | null;
  isResidential: boolean | null;
  isBroadcast: boolean | null;
}

export type IpSource = 'native' | 'broadcast' | 'unknown';
export type IpAttribute = 'datacenter' | 'residential' | 'mobile' | 'business' | 'unknown';

export interface IpOrigin {
  registrationCountry: string | null;
  source: IpSource;
  attribute: IpAttribute;
  detail: string;
}

export interface BlacklistResult {
  name: string;
  listed: boolean | null;
  detail?: string;
}

export interface DnsLeak {
  resolverIp: string | null;
  resolverOrg: string | null;
  resolverCountry: string | null;
  consistent: boolean | null;
  severity: 'ok' | 'warn' | 'leak' | 'unknown';
  detail: string;
}

export interface UnlockResult {
  service: string;
  status: 'ok' | 'blocked' | 'unknown';
  detail: string;
}

export interface ScoreItem {
  key: string;
  label: string;
  score: number;
  weight: number;
  verdict: 'good' | 'warn' | 'bad' | 'unknown';
  detail: string;
}

export interface NodeReport {
  node: string;
  ip: string;
  profile: IpProfile | null;
  origin: IpOrigin;
  risk: RiskFlags;
  ippure?: IppureInfo | null;
  blacklists: BlacklistResult[];
  dns: DnsLeak;
  unlocks: UnlockResult[];
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  items: ScoreItem[];
  sources: SourceTrace[];
  measuredAt: number;
  durationMs: number;
  clashDelay?: number | null;
  error?: string;
}

export interface BatchProgress {
  total: number;
  done: number;
  running: string[];
  failed: number;
  startedAt: number;
  finishedAt?: number;
}

export interface ClashStatus {
  connected: boolean;
  base?: string;
  version?: string;
  reason?: string;
  groups?: { name: string; type: string; now: string | null; count: number }[];
}

export interface SettingsPayload {
  settings: {
    controller: string | null;
    secret: string | null;
    mihomoPath: string | null;
    proxy: string;
    localCountry: string;
    keys: { proxycheck: string; ipinfo: string; ipqs: string; abuseipdb: string };
    batch: { workers: number; concurrency: number; timeoutMs: number };
  };
  discovered: { controller: string; source: string; mixedPort: number } | null;
  mihomo: string | null;
  configFile: string | null;
}
