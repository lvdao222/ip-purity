import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { SettingsPayload } from '../types.ts';

export function Settings() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.settings().then(setData).catch((err) => setError(String(err)));
  }, []);

  if (error) return <div className="panel error">{error}</div>;
  if (!data) return <div className="panel empty">加载中…</div>;

  const { settings } = data;

  const patch = (fn: (draft: SettingsPayload['settings']) => void) => {
    setData((prev) => {
      if (!prev) return prev;
      const draft = structuredClone(prev.settings);
      fn(draft);
      return { ...prev, settings: draft };
    });
    setSaved(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.saveSettings(settings);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h2>连接</h2>
          <span>{data.discovered ? '已自动发现 Clash 配置' : '未发现 Clash 配置'}</span>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>External Controller</label>
            <input
              className="input"
              placeholder={data.discovered?.controller ?? '127.0.0.1:9097'}
              value={settings.controller ?? ''}
              onChange={(e) => patch((d) => (d.controller = e.target.value || null))}
            />
            <span className="hint">留空则使用自动发现的值</span>
          </div>
          <div className="field">
            <label>Secret</label>
            <input
              className="input"
              type="password"
              placeholder="留空则使用自动发现的值"
              value={settings.secret ?? ''}
              onChange={(e) => patch((d) => (d.secret = e.target.value || null))}
            />
          </div>
          <div className="field">
            <label>本地代理地址</label>
            <input
              className="input"
              value={settings.proxy}
              onChange={(e) => patch((d) => (d.proxy = e.target.value))}
            />
          </div>
          <div className="field">
            <label>本机所在国（ISO 代码）</label>
            <input
              className="input"
              maxLength={2}
              placeholder="CN"
              value={settings.localCountry}
              onChange={(e) => patch((d) => (d.localCountry = e.target.value.toUpperCase()))}
            />
            <span className="hint">用于判定 DNS 是否绕回本地，例如 CN / US / JP</span>
          </div>
          <div className="field">
            <label>mihomo 可执行文件</label>
            <input
              className="input"
              placeholder={data.mihomo ?? '未找到'}
              value={settings.mihomoPath ?? ''}
              onChange={(e) => patch((d) => (d.mihomoPath = e.target.value || null))}
            />
          </div>
        </div>
        <div className="dim mono" style={{ fontSize: 11 }}>
          配置来源：{data.discovered?.source ?? '—'}
          <br />
          运行配置：{data.configFile ?? '—'}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>可选 API Key</h2>
          <span>不填也能用，填了更准</span>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>proxycheck.io</label>
            <input
              className="input"
              value={settings.keys.proxycheck}
              onChange={(e) => patch((d) => (d.keys.proxycheck = e.target.value))}
            />
            <span className="hint">免费额度 100 次/天</span>
          </div>
          <div className="field">
            <label>AbuseIPDB</label>
            <input
              className="input"
              value={settings.keys.abuseipdb}
              onChange={(e) => patch((d) => (d.keys.abuseipdb = e.target.value))}
            />
            <span className="hint">启用 AbuseIPDB 滥用置信度</span>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>批量参数</h2>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>并行 sidecar 数量</label>
            <input
              className="input"
              type="number"
              min={1}
              max={6}
              value={settings.batch.workers}
              onChange={(e) => patch((d) => (d.batch.workers = Number(e.target.value) || 1))}
            />
            <span className="hint">每个 sidecar 约占用 60–80MB 内存</span>
          </div>
          <div className="field">
            <label>单节点请求超时 (ms)</label>
            <input
              className="input"
              type="number"
              min={5000}
              max={60000}
              step={1000}
              value={settings.batch.timeoutMs}
              onChange={(e) => patch((d) => (d.batch.timeoutMs = Number(e.target.value) || 15000))}
            />
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>指标口径</h2>
          <span>只做能复现的数据</span>
        </div>
        <div className="dim" style={{ fontSize: 12, lineHeight: 1.9 }}>
          <div>
            <b>IP 属性</b> 依据 ASN 与 ip-api 的 hosting / mobile 标记分为住宅、移动、企业、机房。
          </div>
          <div>
            <b>IP 来源</b> 用 RDAP 注册国和地理落地国比对，一致为原生，不一致为广播。
          </div>
          <div>
            <b>Clash 延迟</b> 复用 Clash Verge 10 分钟内的结果，过期或缺失时调用 mihomo 的
            delay 接口实时补测（同一个 generate_204 目标）。
          </div>
          <div>
            <b>IPPure 系数</b> 直接调用 IPPure 公开 API 的 fraudScore；
            isResidential / isBroadcast 同时用于修正 IP 属性与原生/广播判定。
          </div>
          <div style={{ marginTop: 8, color: 'var(--warn, #f5b544)' }}>
            IPPure 接口带 Cloudflare 防护，机房出口可能被要求人机验证；失败时回退 ASN + RDAP
            并在「数据源异常」标注。人机流量比是 ASN 级 Cloudflare 大数据，没有公开 API；
            Cloudflare 系数也只对当前浏览器实时有效，这两项不编造。
            <a
              href="https://ippure.com/cloudflare"
              target="_blank"
              rel="noreferrer"
              style={{ display: 'block', marginTop: 6 }}
            >
              在 IPPure 查看当前出口的 Cloudflare 系数 ↗
            </a>
          </div>
        </div>
      </div>

      <div className="row">
        <button className="btn primary" onClick={save} disabled={saving}>
          {saving ? <span className="spinner" /> : null} 保存设置
        </button>
        {saved && <span className="muted">已保存</span>}
      </div>
    </>
  );
}
