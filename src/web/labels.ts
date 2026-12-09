import type { IpAttribute, IpSource } from './types.ts';

export const ATTRIBUTE_LABEL: Record<IpAttribute, string> = {
  datacenter: '机房 IP',
  residential: '住宅 IP',
  mobile: '移动 IP',
  business: '企业 IP',
  unknown: '未知',
};

export const SOURCE_LABEL: Record<IpSource, string> = {
  native: '原生 IP',
  broadcast: '广播 IP',
  unknown: '未知',
};

export function riskLevel(score: number): { label: string; color: string } {
  if (score >= 81) return { label: '极度风险', color: '#ff4d5e' };
  if (score >= 61) return { label: '中度风险', color: '#ff8a3d' };
  if (score >= 41) return { label: '轻度风险', color: '#f5b544' };
  if (score >= 21) return { label: '较低风险', color: '#7ec96a' };
  return { label: '低风险', color: '#35d07f' };
}
