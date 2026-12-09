import type { IpAttribute, IpOrigin, IpProfile, IppureInfo, RiskFlags } from '../types.ts';
import { registrationCountry } from './rdap.ts';

const DATACENTER_HINTS = [
  'amazon',
  'aws',
  'google',
  'microsoft',
  'azure',
  'oracle',
  'alibaba',
  'aliyun',
  'tencent',
  'cloud',
  'server',
  'hosting',
  'datacenter',
  'vps',
  'colo',
  'digitalocean',
  'vultr',
  'linode',
  'hetzner',
  'ovh',
  'gcore',
  'leaseweb',
  'fdcservers',
  'contabo',
  'akamai',
  'fastly',
  'cdn',
  'm247',
  'psychz',
  'choopa',
  'quadranet',
];

const RESIDENTIAL_HINTS = [
  'telecom',
  'broadband',
  'communications',
  'unicom',
  'chinamobile',
  'chinanet',
  'wireless',
  'hinet',
  'chunghwa',
  'comcast',
  'verizon',
  'vodafone',
  'kddi',
  'softbank',
  'telstra',
  'singtel',
  'starhub',
  'optus',
  'deutschetelekom',
];

function normalizeOrg(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function attributeOf(
  profile: IpProfile | null,
  risk: RiskFlags,
  ippure?: IppureInfo | null,
): IpAttribute {
  const org = normalizeOrg(`${profile?.asnOrg ?? ''} ${profile?.isp ?? ''}`);

  if (risk.mobile === true) return 'mobile';
  if (ippure?.isResidential === true) return 'residential';
  if (risk.hosting === true) return 'datacenter';
  if (DATACENTER_HINTS.some((hint) => org.includes(hint))) return 'datacenter';
  if (ippure?.isResidential === false) {
    return risk.hosting === false ? 'business' : 'datacenter';
  }
  if (RESIDENTIAL_HINTS.some((hint) => org.includes(hint))) return 'residential';
  if (risk.hosting === false) return 'business';
  return 'unknown';
}

export async function buildOrigin(
  profile: IpProfile | null,
  risk: RiskFlags,
  ippure?: IppureInfo | null,
): Promise<IpOrigin> {
  const attribute = attributeOf(profile, risk, ippure);
  const judgedByIppure = typeof ippure?.isBroadcast === 'boolean';
  const registration =
    !judgedByIppure && profile ? await registrationCountry(profile.ip) : null;
  const geo = profile?.countryCode ?? ippure?.countryCode ?? null;

  let source: IpOrigin['source'] = 'unknown';
  let detail = '注册国未知，无法判定原生/广播';

  if (judgedByIppure) {
    source = ippure!.isBroadcast ? 'broadcast' : 'native';
    detail = ippure!.isBroadcast
      ? `IPPure 判定为广播 IP${geo ? `，落地 ${geo}` : ''}`
      : `IPPure 判定为原生 IP${geo ? `，落地 ${geo}` : ''}`;
  } else if (registration && geo) {
    if (registration === geo) {
      source = 'native';
      detail = `注册国 ${registration} 与落地国 ${geo} 一致，原生 IP`;
    } else {
      source = 'broadcast';
      detail = `注册国 ${registration}，落地 ${geo}，属于广播 IP`;
    }
  }

  return { registrationCountry: registration, source, attribute, detail };
}

export const ATTRIBUTE_LABEL: Record<IpAttribute, string> = {
  datacenter: '机房 IP',
  residential: '住宅 IP',
  mobile: '移动 IP',
  business: '企业 IP',
  unknown: '未知',
};

export const SOURCE_LABEL: Record<IpOrigin['source'], string> = {
  native: '原生 IP',
  broadcast: '广播 IP',
  unknown: '未知',
};
