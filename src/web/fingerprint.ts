export interface Fingerprint {
  timezone: string;
  languages: string[];
  screen: string;
  dpr: number;
  platform: string;
  hardwareConcurrency: number;
  deviceMemory: number | null;
  canvas: string | null;
  webglVendor: string | null;
  webglRenderer: string | null;
  fonts: string[];
  webRtc: string[];
  doNotTrack: string | null;
}

function hash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function canvasSignature(): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.textBaseline = 'top';
    ctx.font = '14px "Arial"';
    ctx.fillStyle = '#f60';
    ctx.fillRect(0, 0, 120, 20);
    ctx.fillStyle = '#069';
    ctx.fillText('IP purity 纯净度 🧪', 2, 2);
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
    ctx.fillText('fingerprint', 4, 18);
    const gradient = ctx.createLinearGradient(0, 0, 240, 0);
    gradient.addColorStop(0, '#f00');
    gradient.addColorStop(1, '#00f');
    ctx.fillStyle = gradient;
    ctx.fillRect(120, 30, 100, 20);
    return hash(canvas.toDataURL());
  } catch {
    return null;
  }
}

function webglInfo(): { vendor: string | null; renderer: string | null } {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') ??
      canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return { vendor: null, renderer: null };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      vendor: ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : gl.getParameter(gl.VENDOR),
      renderer: ext
        ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
        : gl.getParameter(gl.RENDERER),
    };
  } catch {
    return { vendor: null, renderer: null };
  }
}

function detectFonts(): string[] {
  const candidates = [
    'Arial',
    'Calibri',
    'Cambria',
    'Consolas',
    'Courier New',
    'Georgia',
    'Helvetica Neue',
    'Microsoft YaHei',
    'PingFang SC',
    'Segoe UI',
    'SimSun',
    'Tahoma',
    'Times New Roman',
    'Verdana',
  ];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const measure = (font: string) => {
    ctx.font = `16px ${font}, monospace`;
    return ctx.measureText('mmmmmmmmmmlli').width;
  };
  const base = measure('monospace');
  return candidates.filter((font) => measure(font) !== base);
}

async function webRtcIps(): Promise<string[]> {
  return new Promise((resolve) => {
    const ips = new Set<string>();
    let pc: RTCPeerConnection | null = null;
    const done = () => {
      try {
        pc?.close();
      } catch {
        /* ignore */
      }
      resolve([...ips]);
    };
    try {
      pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
      });
      pc.createDataChannel('probe');
      pc.onicecandidate = (event) => {
        if (!event.candidate) {
          done();
          return;
        }
        const found = /(?:\d{1,3}\.){3}\d{1,3}/.exec(event.candidate.candidate);
        if (found) ips.add(found[0]);
      };
      void pc.createOffer().then((offer) => pc!.setLocalDescription(offer));
      setTimeout(done, 2500);
    } catch {
      done();
    }
  });
}

export async function collectFingerprint(): Promise<Fingerprint> {
  const webgl = webglInfo();
  return {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    languages: navigator.languages.slice(0, 5),
    screen: `${screen.width}x${screen.height}@${screen.colorDepth}`,
    dpr: window.devicePixelRatio,
    platform: navigator.platform,
    hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    canvas: canvasSignature(),
    webglVendor: webgl.vendor,
    webglRenderer: webgl.renderer,
    fonts: detectFonts(),
    webRtc: await webRtcIps(),
    doNotTrack: navigator.doNotTrack,
  };
}
