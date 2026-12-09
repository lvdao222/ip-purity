import { request } from 'undici';

const cache = new Map<string, string | null>();
let regionNames: Map<string, string> | null = null;

function countryNameMap(): Map<string, string> {
  if (regionNames) return regionNames;
  const map = new Map<string, string>();
  try {
    const display = new Intl.DisplayNames(['en'], { type: 'region' });
    for (let a = 65; a <= 90; a += 1) {
      for (let b = 65; b <= 90; b += 1) {
        const code = String.fromCharCode(a) + String.fromCharCode(b);
        try {
          const name = display.of(code);
          if (name && name !== code) map.set(normalize(name), code);
        } catch {
          /* invalid code */
        }
      }
    }
  } catch {
    /* ignore */
  }
  regionNames = map;
  return map;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

interface VCardEntry extends Array<unknown> {
  0: string;
  1: Record<string, unknown>;
  2: string;
  3: unknown;
}

function fromVcard(entities: unknown): string | null {
  if (!Array.isArray(entities)) return null;
  const names = countryNameMap();
  for (const entity of entities) {
    const vcard = (entity as { vcardArray?: unknown[] })?.vcardArray;
    if (!Array.isArray(vcard) || !Array.isArray(vcard[1])) continue;
    for (const field of vcard[1] as VCardEntry[]) {
      if (!Array.isArray(field) || field[0] !== 'adr') continue;
      const values = Array.isArray(field[3]) ? (field[3] as string[]) : [];
      const label = typeof field[1]?.label === 'string' ? field[1].label : '';
      const lines = [...values, ...label.split(/\r?\n/)].filter(Boolean);
      for (const line of lines) {
        const code = names.get(normalize(line));
        if (code) return code;
      }
    }
  }
  return null;
}

async function rdapGet(url: string, depth = 0): Promise<unknown | null> {
  if (depth > 4) return null;
  const res = await request(url, {
    headers: { accept: 'application/rdap+json', 'user-agent': 'ip-purity/0.1' },
    headersTimeout: 12_000,
    bodyTimeout: 12_000,
  });

  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    await res.body.dump();
    return rdapGet(new URL(String(res.headers.location), url).toString(), depth + 1);
  }
  if (res.statusCode !== 200) {
    await res.body.dump();
    return null;
  }
  const text = await res.body.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * IP 注册国（RIR 分配的国家），用于区分原生 IP 与广播 IP。
 * 先看 RDAP 顶层 country，再退回 vCard 地址里的国家名。
 */
export async function registrationCountry(ip: string): Promise<string | null> {
  if (cache.has(ip)) return cache.get(ip) ?? null;

  let result: string | null = null;
  try {
    const data = (await rdapGet(`https://rdap.org/ip/${ip}`)) as {
      country?: string;
      entities?: unknown;
    } | null;

    if (data) {
      if (typeof data.country === 'string' && /^[A-Za-z]{2}$/.test(data.country)) {
        result = data.country.toUpperCase();
      }
      result ??= fromVcard(data.entities);
    }
  } catch {
    result = null;
  }

  cache.set(ip, result);
  return result;
}
