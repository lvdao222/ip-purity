import { useEffect, useState } from 'react';
import { collectFingerprint, type Fingerprint as Fp } from '../fingerprint.ts';
import type { NodeReport } from '../types.ts';

interface Props {
  report: NodeReport | null;
  onReport: (report: NodeReport | null) => void;
}

export function Fingerprint({ report, onReport }: Props) {
  const [fp, setFp] = useState<Fp | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    collectFingerprint()
      .then(setFp)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (report) return;
    fetch('/api/history/latest')
      .then((res) => res.json())
      .then((data: { reports?: NodeReport[] }) => {
        const withIp = data.reports?.find((r) => r.profile && !r.error);
        if (withIp) onReport(withIp);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  if (error) return <div className="panel error">{error}</div>;
  if (!fp) {
    return (
      <div className="panel">
        <div className="empty">
          <span className="spinner" /> 正在采集本地指纹
        </div>
      </div>
    );
  }

  const nodeTz = report?.profile?.timezone ?? null;
  const tzMismatch = nodeTz !== null && nodeTz !== fp.timezone;

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h2>指纹与 IP 一致性</h2>
          <span>全部在本地计算，不上传</span>
        </div>
        <div className={`notice ${tzMismatch ? 'warn' : ''}`}>
          {report
            ? tzMismatch
              ? `浏览器时区 ${fp.timezone} 与节点时区 ${nodeTz} 不一致，属于常见但可被识别的矛盾`
              : `浏览器时区 ${fp.timezone} 与节点时区 ${nodeTz ?? '未知'} 一致`
            : '先在「单次检测」跑一次，才能和出口 IP 做一致性比对'}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>基础特征</h2>
        </div>
        <div className="fp-grid">
          <Item label="时区" value={fp.timezone} />
          <Item label="语言" value={fp.languages.join(', ')} />
          <Item label="屏幕" value={fp.screen} />
          <Item label="DPR" value={String(fp.dpr)} />
          <Item label="平台" value={fp.platform} />
          <Item label="CPU 线程" value={String(fp.hardwareConcurrency)} />
          <Item label="内存" value={fp.deviceMemory ? `${fp.deviceMemory} GB` : '未暴露'} />
          <Item label="Do Not Track" value={fp.doNotTrack ?? '未设置'} />
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h2>图形指纹</h2>
          </div>
          <div className="fp-grid">
            <Item label="Canvas" value={fp.canvas ?? '不可用'} />
            <Item label="WebGL 厂商" value={fp.webglVendor ?? '不可用'} />
            <Item label="WebGL 渲染器" value={fp.webglRenderer ?? '不可用'} />
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">
            <h2>WebRTC 与字体</h2>
          </div>
          <div className="fp-grid">
            <Item
              label="WebRTC 地址"
              value={fp.webRtc.length ? fp.webRtc.join(', ') : '未泄露公网地址'}
            />
            <Item label="探测到字体" value={`${fp.fonts.length} 个`} />
          </div>
          <div className="chips" style={{ marginTop: 10 }}>
            {fp.fonts.map((font) => (
              <span className="chip" key={font}>
                {font}
              </span>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="fp-item">
      <label>{label}</label>
      <div>{value}</div>
    </div>
  );
}
