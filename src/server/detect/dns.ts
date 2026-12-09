import { fetchJson } from '../http.ts';
import type { DnsLeak, IpProfile } from '../types.ts';

interface EdnsResponse {
  dns?: { ip?: string; geo?: string };
}

interface IpWho {
  success?: boolean;
  country_code?: string;
  connection?: { asn?: number; org?: string };
}

async function resolverOnce(proxy: string | null): Promise<{ ip: string; org: string } | null> {
  try {
    const edns = await fetchJson<EdnsResponse>('https://edns.ip-api.com/json', {
      proxy,
      timeoutMs: 10_000,
    });
    const ip = edns.dns?.ip ?? null;
    if (!ip) return null;
    return { ip, org: edns.dns?.geo ?? '' };
  } catch {
    return null;
  }
}

export async function checkDnsLeak(
  proxy: string | null,
  egress: IpProfile | null,
  home: string | null,
): Promise<DnsLeak> {
  // 取两次，避免单次解析抖动（CDN 任播会返回不同解析器）
  const attempts = await Promise.all([resolverOnce(proxy), resolverOnce(proxy)]);
  const first = attempts.find(Boolean) ?? null;

  if (!first) {
    return {
      resolverIp: null,
      resolverOrg: null,
      resolverCountry: null,
      consistent: null,
      severity: 'unknown',
      detail: '无法获取 DNS 解析器信息',
    };
  }

  let resolverCountry: string | null = null;
  let resolverOrg = first.org;
  try {
    const info = await fetchJson<IpWho>(`https://ipwho.is/${first.ip}`, {
      proxy,
      timeoutMs: 8_000,
    });
    if (info.success !== false) {
      resolverCountry = info.country_code ?? null;
      resolverOrg = info.connection?.org ?? resolverOrg;
    }
  } catch {
    /* keep partial data */
  }

  const egressCountry = egress?.countryCode ?? null;
  const homeCountry = home?.toUpperCase() ?? null;

  if (!resolverCountry || !egressCountry) {
    return {
      resolverIp: first.ip,
      resolverOrg,
      resolverCountry,
      consistent: null,
      severity: 'unknown',
      detail: '解析器或出口国家未知，无法判定',
    };
  }

  // 真泄露：流量走境外节点，解析却回到本机所在国家
  if (homeCountry && resolverCountry === homeCountry && egressCountry !== homeCountry) {
    return {
      resolverIp: first.ip,
      resolverOrg,
      resolverCountry,
      consistent: false,
      severity: 'leak',
      detail: `解析器回到本机所在国 ${resolverCountry}，而出口在 ${egressCountry}，存在 DNS 泄露`,
    };
  }

  if (resolverCountry === egressCountry) {
    return {
      resolverIp: first.ip,
      resolverOrg,
      resolverCountry,
      consistent: true,
      severity: 'ok',
      detail: `解析器 ${resolverCountry} 与出口 ${egressCountry} 一致`,
    };
  }

  return {
    resolverIp: first.ip,
    resolverOrg,
    resolverCountry,
    consistent: false,
    severity: 'warn',
    detail: `解析器在 ${resolverCountry}，节点在 ${egressCountry}；不是本地泄露，但可能影响地区解锁`,
  };
}
