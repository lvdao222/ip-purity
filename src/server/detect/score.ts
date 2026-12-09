import type { DnsLeak, IpOrigin, IpProfile, NodeReport, RiskFlags, ScoreItem } from '../types.ts';

export const WEIGHTS = {
  attribute: 20,
  origin: 15,
  flags: 25,
  blacklist: 15,
  geo: 10,
  leak: 15,
} as const;

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function verdictOf(score: number): 'good' | 'warn' | 'bad' {
  if (score >= 80) return 'good';
  if (score >= 50) return 'warn';
  return 'bad';
}

function attributeScore(origin: IpOrigin): ScoreItem {
  const map = {
    residential: { score: 100, detail: '住宅 IP，纯净度最高' },
    mobile: { score: 92, detail: '移动网络 IP' },
    business: { score: 78, detail: '企业/商业 IP' },
    datacenter: { score: 45, detail: '机房 / 数据中心 IP' },
    unknown: { score: 65, detail: 'IP 属性未知，按中性计' },
  } as const;
  const picked = map[origin.attribute];
  return {
    key: 'attribute',
    label: 'IP 属性',
    score: picked.score,
    weight: WEIGHTS.attribute,
    verdict: verdictOf(picked.score),
    detail: picked.detail,
  };
}

function originScore(origin: IpOrigin): ScoreItem {
  const score =
    origin.source === 'native' ? 100 : origin.source === 'broadcast' ? 55 : 65;
  return {
    key: 'origin',
    label: 'IP 来源',
    score,
    weight: WEIGHTS.origin,
    verdict: verdictOf(score),
    detail: origin.detail,
  };
}

function flagScore(risk: RiskFlags): ScoreItem {
  let score = 100;
  const notes: string[] = [];
  if (risk.proxy === true) {
    score -= 40;
    notes.push('被标记为代理');
  }
  if (risk.vpn === true) {
    score -= 25;
    notes.push('被标记为 VPN');
  }
  if (risk.tor === true) {
    score -= 60;
    notes.push('Tor 出口');
  }
  if (typeof risk.fraudScore === 'number') {
    score = Math.min(score, 100 - risk.fraudScore);
    notes.push(
      `${risk.fraudSource === 'ippure' ? 'IPPure 系数' : '欺诈分'} ${risk.fraudScore}`,
    );
  }
  if (typeof risk.abuseConfidence === 'number' && risk.abuseConfidence > 0) {
    score -= risk.abuseConfidence * 0.5;
    notes.push(`AbuseIPDB ${risk.abuseConfidence}%`);
  }
  const final = clamp(score);
  return {
    key: 'flags',
    label: '风险标记',
    score: final,
    weight: WEIGHTS.flags,
    verdict: verdictOf(final),
    detail: notes.length ? notes.join('，') : '未命中代理或滥用标记',
  };
}

function blacklistScore(list: NodeReport['blacklists']): ScoreItem {
  const checked = list.filter((b) => b.listed !== null);
  const hits = checked.filter((b) => b.listed === true);
  if (!checked.length) {
    return {
      key: 'blacklist',
      label: '黑名单',
      score: 70,
      weight: WEIGHTS.blacklist,
      verdict: 'unknown' as never,
      detail: '黑名单查询不可用，按中性分计',
    };
  }
  const score = clamp(100 - (hits.length / checked.length) * 100);
  return {
    key: 'blacklist',
    label: '黑名单',
    score,
    weight: WEIGHTS.blacklist,
    verdict: verdictOf(score),
    detail: hits.length
      ? `命中 ${hits.map((h) => h.name).join('、')}`
      : `${checked.length} 个 DNSBL 均未命中`,
  };
}

function geoScore(profile: IpProfile | null): ScoreItem {
  const known = (profile?.countrySources ?? []).filter((s) => s.countryCode);
  if (known.length < 2) {
    return {
      key: 'geo',
      label: '地理一致性',
      score: 65,
      weight: WEIGHTS.geo,
      verdict: 'unknown' as never,
      detail: '可用数据源不足，无法交叉比对',
    };
  }

  const counts = new Map<string, number>();
  for (const item of known) {
    counts.set(item.countryCode!, (counts.get(item.countryCode!) ?? 0) + 1);
  }
  const [winner, votes] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const agree = votes === known.length;
  const score = agree ? 100 : votes / known.length >= 0.66 ? 65 : 35;

  return {
    key: 'geo',
    label: '地理一致性',
    score,
    weight: WEIGHTS.geo,
    verdict: verdictOf(score),
    detail: agree
      ? `${known.length} 个数据源一致判定为 ${winner}`
      : `数据源分歧：${known.map((s) => `${s.source}=${s.countryCode}`).join('，')}`,
  };
}

function leakScore(dns: DnsLeak): ScoreItem {
  if (dns.severity === 'ok') {
    return {
      key: 'leak',
      label: '泄露检测',
      score: 100,
      weight: WEIGHTS.leak,
      verdict: 'good',
      detail: dns.detail,
    };
  }
  if (dns.severity === 'leak') {
    return {
      key: 'leak',
      label: '泄露检测',
      score: 10,
      weight: WEIGHTS.leak,
      verdict: 'bad',
      detail: dns.detail,
    };
  }
  if (dns.severity === 'warn') {
    return {
      key: 'leak',
      label: '泄露检测',
      score: 72,
      weight: WEIGHTS.leak,
      verdict: 'warn',
      detail: dns.detail,
    };
  }
  return {
    key: 'leak',
    label: '泄露检测',
    score: 65,
    weight: WEIGHTS.leak,
    verdict: 'unknown' as never,
    detail: dns.detail,
  };
}

export function scoreReport(
  report: Omit<NodeReport, 'score' | 'grade' | 'items'>,
): { score: number; grade: NodeReport['grade']; items: ScoreItem[] } {
  const items = [
    attributeScore(report.origin),
    originScore(report.origin),
    flagScore(report.risk),
    blacklistScore(report.blacklists),
    geoScore(report.profile),
    leakScore(report.dns),
  ];

  const total = items.reduce((sum, item) => sum + (item.score * item.weight) / 100, 0);
  const leaked = report.dns.severity === 'leak';
  const score = leaked ? Math.min(35, clamp(total)) : clamp(total);

  const grade: NodeReport['grade'] =
    score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 35 ? 'D' : 'F';

  return { score, grade, items };
}
