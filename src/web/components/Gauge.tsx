const COLORS = {
  A: '#35d07f',
  B: '#7ec96a',
  C: '#f5b544',
  D: '#f08a4b',
  F: '#ff5d6c',
} as const;

export function Gauge({
  score,
  grade,
  riskLabel,
  riskColor,
}: {
  score: number;
  grade: keyof typeof COLORS;
  riskLabel?: string;
  riskColor?: string;
}) {
  const radius = 82;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * circumference;
  const color = COLORS[grade];

  return (
    <div className="gauge-block">
      <div className="gauge">
        <svg viewBox="0 0 200 200" width="200" height="200">
        <circle cx="100" cy="100" r={radius} fill="none" stroke="#1b2434" strokeWidth="12" />
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
          style={{ transition: 'stroke-dasharray 0.7s ease, stroke 0.3s' }}
        />
        </svg>
        <div className="gauge-value">
          <strong style={{ color }}>{score}</strong>
          <small>纯净度</small>
          <div>
            <span className="grade" style={{ background: `${color}22`, color }}>
              {grade} 级
            </span>
          </div>
        </div>
      </div>
      {riskLabel && (
        <div className="gauge-risk" style={{ color: riskColor }}>
          综合风险 {100 - score} · {riskLabel}
        </div>
      )}
    </div>
  );
}
