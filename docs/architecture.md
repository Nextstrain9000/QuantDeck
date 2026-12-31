# 研究流程与工程边界

一条研究结论要能回答四个问题。它使用哪个时点的哪些资料？哪条规则产生了它？哪些条件会使它失效？等结果成熟后，如何复查当时的判断？QuantDeck 在同一仓库内分离计算、资料取得、展示和外部服务。无需交易账户。

## 参考实现与取舍

| 参考项目 | 具体参考点 | 在 QuantDeck 的实现 |
| --- | --- | --- |
| [Qlib 工作流](https://github.com/microsoft/qlib/blob/main/qlib/workflow/record_temp.py)与[实验记录](https://qlib.readthedocs.io/en/latest/component/recorder.html) | 信号、分析和后续记录之间存在明确依赖 | 原始对象、输入清单、信号、对照、核验和发布各有独立产物。按研究编号回放 |
| [Qlib 时点数据](https://github.com/microsoft/qlib/blob/main/docs/advanced/PIT.rst) | 报表所属期间和市场当时可得时间必须区分 | 当期资料核对公告日，历史检验使用前一交易日估值，不以今日财报补过去 |
| [LEAN 框架流程](https://github.com/QuantConnect/Lean/blob/master/Algorithm/QCAlgorithm.Framework.cs)与[信号生命周期](https://www.quantconnect.com/docs/v2/writing-algorithms/algorithm-framework/insight-manager) | 候选产生后还要经过风险约束，并有生效和过期时间 | 定点追踪锁定条件，风险复核可阻断触发。流程止于证据、提醒与到期评价，不含下单 |
| [Freqtrade 的前视偏差检查](https://www.freqtrade.io/en/stable/lookahead-analysis/)及[实现](https://github.com/freqtrade/freqtrade/blob/develop/freqtrade/optimize/analysis/lookahead.py) | 在移除后续资料后重新运行，比较实际指标和信号 | 逐个截止日裁掉未来资料重算截面，再按时间逐日判定首次触发。不同则拒绝发布 |
| [Alphalens 的前向回报](https://github.com/quantopian/alphalens/blob/master/alphalens/utils.py) | 形成信号和评价未来回报应使用不同时间范围 | 历史对照与实际登记分开保存，未到期的检验不计零 |

以上项目提供方法参考。本仓库的期限、评分、交易限制近似和通过条件由各项协议定义。

## 一次研究的生命周期

```mermaid
flowchart TD
  A[登记问题与规则] --> B[取得历史成分与市场资料]
  B --> C[保存原始对象和版本清单]
  C --> D[按当时可得资料生成信号]
  D --> E[同一时段计算成本和各组对照]
  E --> F{截断复算与逐日核对一致}
  F -->|否| G[保留上次完整研究并报告错误]
  F -->|是| H[写入结果与核验记录]
  H --> I{策略达到预设检验条件}
  I -->|否| J[公开失败原因并暂停策略信号]
  I -->|是| K[进入进一步复核]
  H --> L[用户主动锁定当期预览]
  L --> M[后续更新按期核算]
```

**两个独立判据。** 数据与计算能重现，说明此次结果可以检查。是否有足够证据支持该策略，由另外的预设条件决定。结果未通过仍需展示，程序错误则不能用新结果替换上一份研究。

### 计算和依赖

| 位置 | 职责与不变量 |
| --- | --- |
| [shared/lab](../shared/lab) | 截面、组合、成本、统计与等待对照。只用参数给出的输入，不依赖网络、React、桌面或工作区 |
| [server/lab](../server/lab) | 采集、还原当期成分、整理面板、归档和复算。更新在单独线程运行，取消时保留已下载对象 |
| [shared/research](../shared/research) | 共享观察身份和问题上下文。代码、时点、均线、报告版本、团队和申购状态等变化需重新核对 |
| [server/study.mjs](../server/study.mjs) 与 [server/filings.mjs](../server/filings.mjs) | 收集单只证券证据，原件和衍生数据分开。报告无法取得、金额冲突、报告过晚分别处理 |
| [shared/entry-window.mjs](../shared/entry-window.mjs)、[shared/pin.mjs](../shared/pin.mjs)、[server/pins.mjs](../server/pins.mjs) | 推算下一观察可行范围，跟踪条件、到期和复盘。服务层负责读写与通知 |
| [src/research](../src/research) | 将完整证据整理给页面、导出和 AI。先核验同一观察，最后才压缩外发资料 |
| [src](../src) 和 [desktop](../desktop) | React 页面和桌面外壳。页面通过接口与服务交互，系统密钥与桌面通知留在受限通道 |

[依赖测试](../tests/architecture.test.mjs)解析导入、重新导出和动态导入。浏览器代码不可直接引用服务端模块。研究准备层不可引入页面组件。服务端不可依赖 React 或 Electron。单只证券的[交接测试](../tests/research-handoff.test.mjs)覆盖报告截断、同日数据更正、追问和情景参数。模型仅可解读资料，无法改写选股权重、核验结果或触发规则。

### 归档与复算

1. [历史成分](../server/lab/universe.mjs)从基表和[调整记录](../server/lab/ledger.json)恢复。交易日、换股、分红、估值和价格需通过各自检查。[原始资料](../server/lab/archive.mjs)按内容摘要保存，清单引用本次实际使用的对象。
2. [截断检查](../server/lab/cutoff.mjs)对每个截止日删除后续成分变化、价格与分红，只保留所需的历史估值。比较质量统计、候选与权重、逐股记录和趋势。另从当期有效历史逐日向前，比较两种条件的首次触发日期。刻意改变因子、权重或清单的测试应失败。
3. [核验记录](../server/lab/verification.mjs)绑定输入版本、样本数、逐期摘要和结果指纹。生成时间及无关的基金风格更新错误不进入股票结果指纹。[保存流程](../server/lab/engine.mjs)重新读取已写结果，完成核对后才原子更新 `latest.json`。缺少对应记录的旧研究不能标成已复算。
4. [前瞻登记](../server/lab/forward.mjs)独立保留当时可见的完整预览、对照与条件，结算按新数据进行。摘要可以发现意外改动，无法证明外部时间或阻止有写权限的人重写整套记录。

截断重算能发现程序使用后续观察的部分问题。如果供应商把后知信息覆盖到旧值里，两次计算都可能读到同一错误。还需保留真实采集日、核查原始披露、记录修订并持续累积新观察。

## 复核步骤

**只用公开仓库。** 需符合 [package.json](../package.json) 的 Node.js 环境。`npm run check` 包含单元测试、离线对照表校验、类型检查和生产构建。另可生成可读的逐月文件。

```sh
npm ci
npm run check
node scripts/export-lab.mjs --out data/monthly-check
```

**有本地归档。** 以下按源码服务默认路径。可把 `data/lab-v1` 换成解压后包含 `runs` 与 `objects` 的目录。仅运行回放和截断检查不需要联网。全新设备可运行 `npm run lab` 重新采集，新的行情或修订会产生另一个编号。指定旧编号需要当次原始资料。

```sh
node scripts/lab.mjs --dir data/lab-v1 --replay 7c24aade568ae94b8d5974896b7751c618f19eab6415baa66ee1acbe694c6345 --audit data/replay.json
npm run verify:cutoff -- --dir data/lab-v1 --run 7c24aade568ae94b8d5974896b7751c618f19eab6415baa66ee1acbe694c6345 --check docs/validation/previous-cutoff.json
```

两份内置研究的[换榜复算](protocol-changes-01.md#独立重算)不需要原始行情。以上旧批次用 `previous-cutoff.json`，新批次 `1646451abe206246cccc9805a337f9264fdac1a7015b9521b5fa56cde229cd39` 使用 `cutoff.json`。

检验自己的新批次时去掉 `--run` 与 `--check`，用 `--out data/my-cutoff.json` 存到新文件。不要将自己的最新结果直接覆盖公开基线。

**独立实现。** Python 3.10 以上，建议单独虚拟环境。前两条核对上一步导出的同一版本。基金示例的输入准备会联网，需要新的输出目录。已有对应输入时可以直接运行最后一条命令。

```sh
python3 -m pip install numpy scipy
python3 scripts/verify-lab.py data/lab-v1 data/replay.json
node scripts/style-inputs.mjs --out data/style-check
python3 scripts/verify-style.py data/style-check
```

## 修改规则与交付

- 提出假设时先写下可证伪的问题、数据可用日期、样本范围、比较基准、费用、主要窗口和失败条件。提交协议后再计算。看到结果后追加的分析须标记为探索性。改规则另起编号，保留旧结果。
- 将行为变动和接口、测试、数据版本同步。修错时先补能重现错误的样例，至少验证正常、缺失、同日更正和人为制造差异四类输入中相关的情况。无关页面改动不应改变研究指纹。
- 合并前运行 `npm run check`，涉及行情适配时加 `npm run smoke`。研究版本变动需在可追溯归档上回放、截断复算并核对独立结果。重新生成公开文件只使用参考批次。
- 发布时从干净副本安装验证，按平台打包，重新解压检查实际应用。记录真实设备、模拟尺寸和未测范围。只发布源码、派生结果、应用和摘要，排除本机原始归档、用户数据和连接配置。

[当前进度](progress.md) · [结果](strategy.md) · [核验记录](verification.md) · [接口](reference.md)
