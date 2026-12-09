import { Gauge } from './Gauge.tsx';
import type { NodeReport } from '../types.ts';
import { ATTRIBUTE_LABEL, SOURCE_LABEL, riskLevel } from '../labels.ts';

const VERDICT_COLOR: Record<string, string> = {
  good: '#35d07f',
  warn: '#f5b544',
  bad: '#ff5d6c',
  unknown: '#7b8aa3',
};

function flag(value: boolean | null): string {
  if (value === true) return '是';
  if (value === false) return '否';
  return '未知';
}

function UnlockChip({ status, service, detail }: { status: string; service: string; detail: string }) {
  const tone = status === 'ok' ? 'good' : status === 'blocked' ? 'bad' : 'unknown';
  const label = status === 'ok' ? '可用' : status === 'blocked' ? '封锁' : '未知';
  return (
    <span className={`chip ${tone}`} title={detail}>
      <i />
      {service} · {label}
    </span>
  );
}

export function Report({
  report,
  onSelect,
  onPersist,
}: {
  report: NodeReport;
  onSelect?: () => void;
  onPersist?: () => void;
}) {
  const { profile, risk, dns, unlocks, blacklists, items, sources } = report;
  const origin = report.origin ?? {
    registrationCountry: null,
    source: 'unknown' as const,
    attribute: 'unknown' as const,
    detail: '—',
  };
  const failed = sources.filter((s) => !s.ok);
  const riskBadge = riskLevel(100 - report.score);

  return (
    <div className="fade-in">
      <div className="panel">
        <div className="hero">
          <Gauge
            score={report.score}
            grade={report.grade}
            riskLabel={riskBadge.label}
            riskColor={riskBadge.color}
          />
          <div>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{report.node}</div>
                <div className="mono muted">{report.ip || '—'}</div>
              </div>
              <div className="row">
                {onSelect && (
                  <button className="btn small" onClick={onSelect}>
                    切换到该节点
                  </button>
                )}
                {onPersist && (
                  <button className="btn small ghost" onClick={onPersist}>
                    持久化
                  </button>
                )}
                <span className="dim" style={{ fontSize: 12 }}>
                  {report.durationMs} ms
                </span>
              </div>
            </div>

            <div className="meta-grid">
              <div className="meta">
                <label>位置</label>
                <div>
                  {profile
                    ? `${profile.countryCode ?? '?'} · ${profile.city ?? profile.region ?? '未知'}`
                    : '—'}
                </div>
              </div>
              <div className="meta">
                <label>ASN</label>
                <div>{profile?.asn ? `AS${profile.asn}` : '—'}</div>
              </div>
              <div className="meta">
                <label>运营商</label>
                <div>{profile?.asnOrg ?? profile?.isp ?? '—'}</div>
              </div>
              <div className="meta">
                <label>时区</label>
                <div>{profile?.timezone ?? '—'}</div>
              </div>
              <div className="meta">
                <label>代理 / VPN</label>
                <div>
                  {flag(risk.proxy)} / {flag(risk.vpn)}
                </div>
              </div>
              <div className="meta">
                <label className="plain">
                  {risk.fraudSource === 'ippure' ? 'IPPure 系数' : '风险分'}
                </label>
                <div
                  title={
                    risk.fraudSource === 'ippure'
                      ? 'IPPure 官方 API 返回的 fraudScore（0–100）'
                      : risk.fraudSource === 'scamalytics'
                        ? 'Scamalytics 欺诈分'
                        : '暂无可用风险分数据源'
                  }
                >
                  {risk.fraudScore ?? '—'}
                </div>
              </div>
              <div className="meta">
                <label>IP 属性</label>
                <div>{ATTRIBUTE_LABEL[origin.attribute]}</div>
              </div>
              <div className="meta">
                <label>IP 来源</label>
                <div>{SOURCE_LABEL[origin.source]}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>评分明细</h2>
          <span>加权总分，泄露命中会直接降级</span>
        </div>
        <div className="items">
          {items.map((item) => (
            <div className="item" key={item.key}>
              <div className="item-label">
                {item.label}
                <small>权重 {item.weight}%</small>
              </div>
              <div className="bar">
                <i
                  style={{
                    width: `${item.score}%`,
                    background: VERDICT_COLOR[item.verdict] ?? VERDICT_COLOR.unknown,
                  }}
                />
              </div>
              <div className="item-score">{item.score}</div>
              <div className="item-detail">{item.detail}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h2>解锁检测</h2>
            <span>无凭据启发式判定</span>
          </div>
          {unlocks.length ? (
            <div className="chips">
              {unlocks.map((u) => (
                <UnlockChip key={u.service} status={u.status} service={u.service} detail={u.detail} />
              ))}
            </div>
          ) : (
            <div className="dim">快速模式未执行</div>
          )}
          {unlocks.length > 0 && (
            <div className="dim" style={{ marginTop: 12, fontSize: 12 }}>
              {unlocks.map((u) => `${u.service}: ${u.detail}`).join(' · ')}
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-head">
            <h2>泄露与黑名单</h2>
            <span>出口一致性</span>
          </div>
          <div
            className={`notice ${dns.severity === 'leak' || dns.severity === 'warn' ? 'warn' : ''}`}
            style={{ marginBottom: 12 }}
          >
            {dns.detail}
            {dns.resolverIp && (
              <div className="dim mono" style={{ marginTop: 4 }}>
                解析器 {dns.resolverIp} {dns.resolverOrg ? `· ${dns.resolverOrg}` : ''}
              </div>
            )}
          </div>
          {blacklists.length ? (
            <div className="chips">
              {blacklists.map((b) => (
                <span
                  key={b.name}
                  className={`chip ${b.listed === true ? 'bad' : b.listed === false ? 'good' : 'unknown'}`}
                >
                  <i />
                  {b.name}
                </span>
              ))}
            </div>
          ) : (
            <div className="dim">快速模式未执行</div>
          )}
        </div>
      </div>

      {failed.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h2>数据源异常</h2>
            <span>{failed.length} 项</span>
          </div>
          <div className="dim mono" style={{ fontSize: 12 }}>
            {failed.map((s) => `${s.source}: ${s.error ?? 'failed'}`).join('\n')}
          </div>
        </div>
      )}
    </div>
  );
}
