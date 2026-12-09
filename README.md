# IP 纯净度检测

本地运行的 IP 纯净度 / 泄露 / 解锁检测工具，面向 Clash Verge 用户。
单次检测当前出口，或批量检测订阅内全部节点并排序，找出最干净的那条线路。

## 快速开始

需要 Node.js >= 22.18（原生 TypeScript 类型擦除 + `node:sqlite`）。

```powershell
git clone https://github.com/lvdao222/ip-purity.git
cd ip-purity
npm install
npm run dev
```

打开 <http://127.0.0.1:5173>（开发模式，带热更新）。

生产模式：

```powershell
npm run build
npm start
```

打开 <http://127.0.0.1:7788>。

## 它检测什么

| 维度 | 权重 | 数据来源 |
| --- | --- | --- |
| IP 属性（住宅/移动/企业/机房） | 20 | IPPure `isResidential` + ip-api.com + ASN 关键字 |
| IP 来源（原生/广播） | 15 | IPPure `isBroadcast`，缺失时回退 RDAP 注册国 vs 地理国 |
| 风险标记（代理/VPN/欺诈分） | 25 | IPPure `fraudScore`、ip-api.com、proxycheck.io、scamalytics |
| 黑名单 | 15 | SpamCop、UCEPROTECT、s5h、DroneBL、Barracuda（DoH） |
| 地理一致性 | 10 | ipwho.is / ip-api.com / api.ip.sb 三方交叉比对 |
| 泄露检测 | 15 | edns.ip-api.com 解析器出口 vs 代理出口 |

总分 100，评级 A/B/C/D/F。泄露命中直接压到 35 分以下，不会出现「高分但真实 IP 已暴露」。
页面同时显示风险系数（100 − 纯净度）和风险等级，与 IPPure 的呈现方式对齐。

**IP 来源怎么判**：优先用 IPPure 的 `isBroadcast`；拿不到时再查 RDAP 的 IP 段注册国，
和地理定位国比较。一致是原生 IP，不一致是广播 IP（例如注册在 DE、实际落地在 JP）。
ARIN 记录没有国家字段时，会退回解析 whois vCard 里的地址。

### 评分口径

- **IPPure 系数**：调用 IPPure 公开 API `https://my.ippure.com/v1/info` 的
  `fraudScore`，并用 `isResidential` / `isBroadcast` 修正 IP 属性与原生/广播判定。
  该接口挂在 Cloudflare 后面，机房出口可能被要求人机验证；失败时自动回退
  ASN + RDAP，并在报告的「数据源异常」里标注。
- **人机流量比**：IPPure 用的是自家流量观测数据，没有公开接口，编不出来。
- **Cloudflare 系数**：Cloudflare 不公开 IP 风险分。`cf-mitigated: challenge`
  只能说明该站点是否拦截这个出口，不是 IP 评分，硬做会误导。

人机流量比和 Cloudflare 系数如果需要，得接 IPPure 的商业数据或 Cloudflare Radar
之类付费数据源。

另外单独列出：

- 解锁检测：Netflix、Disney+、YouTube Premium、ChatGPT、Claude、Gemini，判「可用 / 封锁 / 未知」
- 浏览器指纹：Canvas、WebGL、时区、语言、屏幕、字体、WebRTC，全部本地计算，只和 IP 做矛盾比对

批量表还会带上 **Clash 延迟**：10 分钟内测过的节点直接复用 Clash Verge `/proxies` 里的结果，
过期或没测过的节点则由 mihomo 的 `/proxies/{name}/delay` 实时补测（和 Clash Verge 界面上
点延迟测试走的是同一套逻辑、同一个 `generate_204` 目标）。这项只代表线路连通性和响应速度，
不参与纯净度评分；显示「超时」说明 5 秒内没连上测试目标。

## 批量检测怎么做到不干扰当前代理

这是本项目的核心机制，也是踩坑最多的地方。

1. 从运行中的 `clash-verge.yaml` 里原样截取 `proxies:` 文本块，不做 YAML 解析往返
2. 生成精简配置：关闭 TUN、独立端口、单个 `select` 组、`MATCH,PROBE`
3. 每个 worker 起一个独立 mihomo 进程（sidecar），各占一组端口
4. 逐个切换节点，通过该 sidecar 的代理端口发检测请求并记录
5. 全部结束杀掉进程、删除临时目录

所以你的主 Clash 完全不受影响，`profiles.yaml` 也不会被写入。

### 两个必须知道的坑

**YAML 科学计数法**：`short-id: 3206e665` 在 YAML 1.2 里是浮点数，JS 解析后溢出成 `Infinity`，再序列化变成 `.inf`，mihomo 直接报 `invalid REALITY short ID`。Go 的 yaml 库不会这样。所以代理配置必须原样搬运文本，不能先解析再序列化。

**TUN 抢路由**：Clash Verge 的 TUN 默认路由 metric 是 0，sidecar 发出的 UDP/QUIC（hysteria2 专线）会被自己的 TUN 接回去，表现为握手超时。修法是给 sidecar 加 `interface-name`，绑定物理网卡（自动探测，跳过 Tunnel/Wintun/Hyper-V）。

## 配置

首次启动自动读取 `%APPDATA%\io.github.clash-verge-rev.clash-verge-rev\config.yaml`
里的 `external-controller`、`secret`、`mixed-port`，无需手填。

设置页可覆盖：

- External Controller / Secret / 本地代理地址
- 本机所在国（用于 DNS 泄露判定，默认 `CN`）
- mihomo 可执行文件路径（默认自动在 `Program Files\Clash Verge` 下查找）
- `proxycheck.io`、`AbuseIPDB` 的 API Key（可选，不填也能用）
- 并行 sidecar 数量、请求超时

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/clash/status` | 连接状态与分组 |
| POST | `/api/clash/select` | 即时切换节点（重启 Verge 会回退） |
| POST | `/api/detect/current` | 检测当前出口 |
| POST | `/api/detect/ip` | 查询任意 IP |
| GET | `/api/batch/stream` | SSE 批量检测，推送 progress / report / done |
| GET | `/api/history` | 历史记录 |
| GET | `/api/history/latest` | 最近一次批量结果 |
| POST | `/api/history/prune` | 清理全部失败的记录 |

## 目录结构

```
src/
  server/
    clash/        自动发现、API 客户端、sidecar 管理、网卡探测
    detect/       IP 画像、风险、黑名单、DNS、解锁、评分、批量调度
    db.ts         node:sqlite 持久化
    index.ts      Fastify 路由
  web/
    views/        单次检测、批量、指纹、历史、设置
    components/   评分环、报告卡片
    fingerprint.ts 浏览器指纹采集
data/             settings.json 与 purity.db（git 忽略）
.runtime/         sidecar 临时目录（git 忽略）
```

## 已知限制

- IPPure 公开 API 挂在 Cloudflare 后面，机房或高风险出口可能被要求人机验证；
  这时 IPPure 系数与 `isResidential` / `isBroadcast` 为空，自动回退 ASN + RDAP
- IPPure 的人机流量比是 ASN 级、来自 Cloudflare 大数据，不在公开 API 里
- 解锁检测是无凭据启发式，Gemini 经常触发人机验证，只能判「未知」
- 免费数据源有限流，重复检测靠 SQLite 历史兜底
- 4 个 sidecar 约占 200–300MB 内存，批量结束后释放
- 只支持 Windows（依赖 `Get-NetRoute` 探测物理网卡）

## 脚本

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 同时起后端和 Vite 开发服务器 |
| `npm run build` | 构建前端到 `dist/` |
| `npm start` | 生产模式，单端口 7788 |
| `npm run typecheck` | 类型检查 |
| `npm test` | 持久化写入测试（在临时目录跑，不碰真实配置） |

`scripts/dev-up.ps1` 用于后台启动生产服务，`scripts/cleanup-probes.ps1`
清理临时 sidecar 目录和调试遗留文件。

## License

MIT
