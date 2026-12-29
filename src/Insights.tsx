import { selectResearch, screenExplanation } from '../shared/selection.mjs'
import { auditBrief, type Audit } from './Scorecard'
import { sensitivity, drivers } from '../shared/factors.mjs'
import { DossierStudy } from './Evidence'
import type { earningsBridge, levels, valuationLens } from '../shared/accounting.mjs'
import { rank, universes } from '../shared/rank.mjs'
import { useEffect, useState } from 'react'
import { Sparkles, BellPlus, ArrowUpRight, ChevronDown, Activity } from 'lucide-react'
import { useApp, Button, Panel, Empty, Spark } from './ui'
import { api, pct, fmt, err, signed } from './data'
import { focusOf, focusCode, screenIntent } from '../shared/conversations.mjs'

export type Financial = {
  period: string
  notice: string
  sector: string
  stale: boolean
  bank: boolean
  roe: number | null
  roeChange: number | null
  revenue: number | null
  profit: number | null
  adjusted: number | null
  growth: number | null
  revenueGrowth: number | null
  gross: number | null
  eps: number | null
  debt: number | null
  assets: number | null
  liabilities: number | null
  cash: number | null
  operating: number | null
  investing: number | null
  financing: number | null
  capex: number | null
  free: number | null
  conversion: number | null
  cashChange: number | null
}
export type Peer = {
  from?: string
  to?: string
  metric: string
  count: number
  median: number | null
  discount: number | null
}
type Team = { team: string; start: string; end: string | null; roi: number | null; days: number | null }
type Term = {
  comparison: {
    label: string
    date: string
    roi: number
    avg: number
    edge: number
    rank: number
    size: number
  }[]
  current: Team
  prior: Team[]
  start: string
  end: string
  roi: number | null
  dd: number | null
  sharpe: number | null
  positive: number | null
  windows: number
  notes: string[]
  n: number
  full: boolean
}
type Timing = {
  financeOK?: boolean
  eligibility?: string
  state: string
  label: string
  date: string
  ma20?: number
  ma60?: number
  price?: number
  dd?: number
  bias?: number
  checks: { name: string; ok: boolean; detail: string }[]
  reasons: string[]
}
export type Dossier = {
  anchor?: import('./decisionData').PriceAnchor
  currency?: string
  bridge: ReturnType<typeof earningsBridge>
  levels: ReturnType<typeof levels>
  valuation: ReturnType<typeof valuationLens>
  checkpoints: string[]
  name: string
  symbol: string
  price: number
  reports: Financial[]
  notes: string[]
  peer?: Peer
  peerDate?: string
  quoteDate?: string
  team?: Term
  fund?: { status: string; cash: boolean; benchmark: string }
  timing: Timing
  pe: number | null
  pb: number | null
  source: string
}
type MacroPoint = {
  label: string
  unit: string
  period: string
  stale: boolean
  value: number
  delta: number
  values: number[]
}
type Sector = {
  name: string
  count: number
  roi: number
  breadth: number
  growth: number | null
  pe: number | null
}
type PulseData = { economic: MacroPoint[]; sectors: Sector[]; date: string; busy: boolean }
const money = (v: number | null) => (v == null ? '—' : fmt(v / 1e8) + ' 亿')
const unitPct = (v: number | null) => (v == null ? '—' : fmt(v) + '%')
export function valuation(peer?: Peer) {
  return peer && peer.count >= 4
    ? '同行 ' +
        peer.count +
        ' 家 · ' +
        peer.metric +
        ' 中位数 ' +
        fmt(peer.median) +
        ' · 相对偏离 ' +
        pct(peer.discount)
    : '可比样本不足 4 家或同行数据未就绪，暂不判断估值高低。'
}
function Grid({ items }: { items: [string, string][] }) {
  return (
    <div className="insGrid">
      {items.map(([label, value]) => (
        <div key={label}>
          <small>{label}</small>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}
export function SmartButton({ s }: { s: string }) {
  const { db, edit, setPage } = useApp()
  const active = db.smart.some((a) => a.symbol === s)
  return (
    <Button
      onClick={() =>
        active ? setPage('alerts') : edit({ type: 'smart', symbol: s }, '已建立观察基线，状态变化时提醒')
      }
    >
      <BellPlus />
      {active ? '管理监测' : '智能监测'}
    </Button>
  )
}
export function Insights({ s }: { s: string }) {
  const { ask, refreshKey } = useApp()
  const [d, put] = useState<Dossier>(),
    [error, fail] = useState('')
  useEffect(() => {
    let live = true
    put(undefined)
    fail('')
    api<Dossier>('research/' + s)
      .then((x) => live && put(x))
      .catch((e) => live && fail(err(e)))
    return () => {
      live = false
    }
  }, [s, refreshKey])
  if (!d)
    return (
      <div className="intel3">
        <small>{error || '正在核验行情和研究资料…'}</small>
      </div>
    )
  const f = d.reports[0],
    t = d.timing,
    m = d.team
  return (
    <div className="intel3">
      <div className="insHead">
        <h3>
          <Activity size={17} />
          {t.label}
        </h3>
        <div className="actions wrap">
          {!d.fund?.cash && <SmartButton s={s} />}
          <Button
            className="primary"
            onClick={() =>
              ask(
                '结合财务或基金团队与行情，解释建仓、补仓观察条件及失效风险。',
                JSON.stringify({ dossier: d }),
              )
            }
          >
            <Sparkles />
            AI 研判
          </Button>
        </div>
      </div>
      {t.ma20 != null && (
        <Grid
          items={[
            [d.fund ? '收益指数' : '复权收盘', fmt(t.price, 4)],
            ['20 日均线', fmt(t.ma20, 4)],
            ['60 日均线', fmt(t.ma60, 4)],
            ['距 60 日高点', pct(t.dd)],
          ]}
        />
      )}
      <p>
        {t.date} · {t.reasons.join(' ')}
      </p>
      <DossierStudy d={d} />
      {!!t.checks.length && (
        <details>
          <summary>
            查看建仓与补仓条件 <ChevronDown size={14} />
          </summary>
          {t.eligibility && <p>财务与申购要求 · {t.eligibility}</p>}
          {t.checks.map((c) => (
            <p key={c.name}>
              <strong>
                {c.name} · {c.ok ? '通过' : '未通过'}　
              </strong>
              {c.detail}
            </p>
          ))}
          <p>
            采用已收盘日线或已披露净值。补仓仅供已有持仓者复核，系统不了解实际持仓。任一风险条件优先于入场观察。
          </p>
        </details>
      )}
      {f ? (
        <>
          <div className="reportLine">
            <h3>{f.sector} · 财报分析</h3>
            <a
              href={'https://data.eastmoney.com/stockdata/' + s.slice(2) + '.html'}
              target="_blank"
              rel="noreferrer"
            >
              东方财富 <ArrowUpRight size={14} />
            </a>
          </div>
          <p>
            {f.period} 累计 · 披露 {f.notice} · 人民币　{f.stale ? '报告滞后' : ''}
          </p>
          <Grid
            items={[
              ['加权 ROE', unitPct(f.roe)],
              ['ROE 同比变化', f.roeChange == null ? '—' : signed(f.roeChange) + ' 点'],
              ['营收同比', pct(f.revenueGrowth)],
              ['归母利润同比', pct(f.growth)],
              ['营业总收入', money(f.revenue)],
              ['归母净利润', money(f.profit)],
              ['扣非归母利润', money(f.adjusted)],
              ['资产负债率', unitPct(f.debt)],
              ['经营现金流', money(f.operating)],
              ['投资现金流', money(f.investing)],
              ['筹资现金流', money(f.financing)],
              [f.bank ? '市净率 PB' : '自由现金流估算', f.bank ? fmt(d.pb) : money(f.free)],
            ]}
          />
          <p>
            PE {fmt(d.pe)} · PB {fmt(d.pb)}　{valuation(d.peer)}
            <br />
            估值报价 {d.quoteDate || '—'}
            {d.peer?.to &&
              ' · 同行 ' + (d.peer.from === d.peer.to ? d.peer.to : d.peer.from + ' 至 ' + d.peer.to)}
          </p>
          <p>{d.notes.join(' ')}</p>
          <details>
            <summary>
              多期报表与现金流明细 <ChevronDown size={14} />
            </summary>
            <Grid
              items={[
                ['总资产', money(f.assets)],
                ['总负债', money(f.liabilities)],
                ['货币资金', money(f.cash)],
                ['基本 EPS', fmt(f.eps)],
                ['毛利率', unitPct(f.gross)],
                ['长期资产购建', money(f.capex)],
                ['经营现金流同比差', money(f.cashChange)],
                ['经营现金流 / 归母', fmt(f.conversion)],
              ]}
            />
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {['报告期', '营收', '归母净利', 'ROE', '经营现金流', '自由现金流'].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.reports.map((x) => (
                    <tr key={x.period}>
                      <td>{x.period}</td>
                      <td>{money(x.revenue)}</td>
                      <td>{money(x.profit)}</td>
                      <td>{unitPct(x.roe)}</td>
                      <td>{money(x.operating)}</td>
                      <td>{money(x.free)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              各期为当年累计，宜同比核对。自由现金流估算为经营现金净额减购建长期资产支出。同行限沪深 300
              内同细分行业正估值样本，金融业比较 PB。排除自身，同行与本股报价日最多相隔 8
              天，盘中估值可能变化。
            </p>
          </details>
        </>
      ) : (
        !d.fund && <p>{d.notes.join(' ') || '财报分析目前覆盖沪深 A 股。'}</p>
      )}
      {m ? (
        <>
          <div className="reportLine">
            <h3>经理团队 · {m.current.team}</h3>
            <a
              href={'https://fundf10.eastmoney.com/jjjl_' + s.slice(1) + '.html'}
              target="_blank"
              rel="noreferrer"
            >
              天天基金 <ArrowUpRight size={14} />
            </a>
          </div>
          <p>
            本届团队自 {m.current.start} 起 · {m.current.days} 天　{m.notes.join(' ')}
          </p>
          <Grid
            items={[
              ['本届任期回报', pct(m.current.roi)],
              ['窗口最大回撤', pct(m.dd)],
              ['窗口夏普', fmt(m.sharpe)],
              ['滚动正收益占比', unitPct(m.positive)],
            ]}
          />
          <p>
            风险窗口 {m.start} 至 {m.end}，共 {m.n} 条净值。每隔 21 个观察日回看 63 期，共 {m.windows}{' '}
            个重叠窗口。团队变化会分段，业绩无法单独归因给一位经理。
          </p>
          {!!m.comparison.length && (
            <>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {['本届覆盖区间', '基金回报', '同类平均', '超额百分点', '同类排名'].map(
                        (label) => (
                          <th key={label}>{label}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {m.comparison.map((x) => (
                      <tr key={x.label}>
                        <td>{x.label}</td>
                        <td>{pct(x.roi)}</td>
                        <td>{pct(x.avg)}</td>
                        <td>{signed(x.edge)}</td>
                        <td>
                          {x.rank} / {x.size}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <small>
                截至 {m.comparison[0].date} ·
                天天基金同类口径。仅显示本届团队覆盖的完整窗口，同类平均与基金合同基准可能不同。
              </small>
            </>
          )}
          {m.prior.length > 0 && (
            <details>
              <summary>
                历任管理团队 <ChevronDown size={14} />
              </summary>
              {m.prior.map((x) => (
                <p key={x.start + x.team}>
                  {x.start} 至 {x.end || '至今'}　{x.team}　{pct(x.roi)}
                </p>
              ))}
            </details>
          )}
        </>
      ) : (
        d.fund && <p>暂无可核实的经理任期资料。</p>
      )}
    </div>
  )
}
export function cycleText(p: PulseData) {
  const x = p.economic.filter((m) => !m.stale)
  const pmi = x.find((m) => m.label.includes('PMI')),
    ppi = x.find((m) => m.label.includes('PPI'))
  return [
    ...x.map(
      (m) =>
        m.period +
        ' ' +
        m.label +
        ' ' +
        fmt(m.value, 1) +
        m.unit +
        '，较上期 ' +
        signed(m.delta, 1) +
        ' 点',
    ),
    pmi
      ? '制造业 PMI ' +
        (pmi.value >= 50 ? '处在或高于' : '低于') +
        ' 50 临界点，' +
        (pmi.delta > 0 ? '边际改善。' : pmi.delta < 0 ? '边际走弱。' : '与上期持平。')
      : '缺少近期制造业调查。',
    ppi
      ? 'PPI 同比' +
        (ppi.value > 0
          ? '为正，需区分上游提价与下游成本压力。'
          : ppi.value < 0
            ? '为负，需检验企业定价能力。'
            : '持平。')
      : '',
    '康波假说可用于讨论技术扩散。若创新带来订单增长、利润改善和现金回流，可进一步核验成长逻辑。若只有估值扩张，需警惕预期透支。不能据此锁定周期底部或交易日期。',
  ]
    .filter(Boolean)
    .join('\n')
}
export function Pulse() {
  const { ask, setPage, refreshKey } = useApp()
  const [p, put] = useState<PulseData>(),
    [error, fail] = useState('')
  useEffect(() => {
    let live = true,
      timer = 0
    const load = () =>
      api<PulseData>('pulse')
        .then((x) => {
          if (live) {
            put(x)
            if (x.busy) timer = window.setTimeout(load, 6000)
          }
        })
        .catch((e) => live && fail(err(e)))
    load()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [refreshKey])
  if (!p) return <Empty busy={!error}>{error || '读取宏观指标与行业分布…'}</Empty>
  return (
    <>
      <Panel
        title="中国宏观指标"
        actions={
          <Button
            className="primary"
            onClick={() =>
              ask(
                '用康波作为情景假说，结合实际经济数据、行业表现和财务证据，分析机会与反例。',
                JSON.stringify({ pulse: p }),
              )
            }
          >
            <Sparkles />
            AI 周期分析
          </Button>
        }
      >
        <div className="macroGrid">
          {p.economic.map((m, i) => (
            <div key={m.label}>
              <div className="line">
                <b>{m.label}</b>
                <small>
                  {m.period}
                  {m.stale ? ' · 滞后' : ''}
                </small>
              </div>
              <div className="line">
                <strong>
                  {fmt(m.value, 1)}
                  {m.unit}
                </strong>
                <Spark c={['#346eff', '#8259fb', '#d68429', '#139da4'][i]} values={m.values} />
              </div>
              <small>较上期 {signed(m.delta, 1)} 点</small>
            </div>
          ))}
        </div>
        <div className="macroText">
          {cycleText(p)
            .split('\n')
            .slice(p.economic.filter((m) => !m.stale).length)
            .join(' ')}
        </div>
        <p className="fine">
          东方财富宏观数据 · 曲线为近 12 次发布。月度数据存在时滞，不参与自动择时。{' '}
          <a
            href="https://www.stats.gov.cn/zs/tjws/tjzb/202301/t20230101_1903972.html"
            target="_blank"
            rel="noreferrer"
          >
            了解 PMI ↗
          </a>
        </p>
      </Panel>
      <Panel title="主题比较 · 沪深 300" actions={<small>{p.date || '等待数据'}</small>}>
        {p.sectors.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '研究主题',
                    '样本',
                    '近 3 月回报中位数',
                    '趋势向上占比',
                    '利润同比中位数',
                    '正 PE 中位数',
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.sectors.map((g) => (
                  <tr key={g.name}>
                    <td>
                      <button
                        className="more"
                        onClick={() => {
                          sessionStorage.setItem('openTheme', g.name)
                          sessionStorage.setItem('homescope', 'cn')
                          setPage('home')
                        }}
                      >
                        {g.name}
                        <ArrowUpRight size={14} />
                      </button>
                    </td>
                    <td>{g.count}</td>
                    <td>{pct(g.roi)}</td>
                    <td>{unitPct(g.breadth)}</td>
                    <td>{pct(g.growth)}</td>
                    <td>{fmt(g.pe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty busy={p.busy}>{p.busy ? '正在刷新成分行情…' : '可用数据不足'}</Empty>
        )}
        <p className="fine">
          按行业名称归入研究主题，可相互重叠。趋势向上指 20 日均线高于 60 日均线。点击主题进入选股。
        </p>
      </Panel>
    </>
  )
}
export function localInsight(d: Dossier) {
  const t = d.timing,
    f = d.reports[0],
    m = d.team
  return [
    d.name + ' · ' + t.label + '　' + t.date,
    t.ma20 != null
      ? 'MA20 ' + fmt(t.ma20, 4) + '　MA60 ' + fmt(t.ma60, 4) + '　距 60 日高点 ' + pct(t.dd)
      : '',
    ...t.reasons,
    ...t.checks.map((c) => c.name + ' · ' + (c.ok ? '满足' : '未满足') + '　' + c.detail),
    f
      ? f.period +
        ' ' +
        f.sector +
        '　ROE ' +
        unitPct(f.roe) +
        '，营收同比 ' +
        pct(f.revenueGrowth) +
        '，归母利润同比 ' +
        pct(f.growth) +
        '，经营现金流 ' +
        money(f.operating) +
        '。' +
        valuation(d.peer)
      : '',
    ...d.notes,
    m
      ? '团队 ' +
        m.current.team +
        '，自 ' +
        m.current.start +
        ' 任期回报 ' +
        pct(m.current.roi) +
        '，风险窗口回撤 ' +
        pct(m.dd) +
        '。' +
        m.notes.join(' ')
      : '',
    d.fund?.status,
    ...(d.checkpoints || []),
    '来源 · ' + d.source + (f ? '、东方财富财报' : '') + '。观察条件不包含账户、成本或仓位。',
  ]
    .filter(Boolean)
    .join('\n\n')
}
export async function buildContext(
  message: string,
  raw: string | undefined,
  base: string,
  previous: string,
) {
  if (raw === '') return ''
  const explicit = JSON.parse(raw || '{}')
  const last = JSON.parse(previous || '{}')
  const code = focusCode(message)
  if (explicit.lab) return JSON.stringify({ lab: explicit.lab })
  if (
    !raw &&
    !last.dossier &&
    (!code || code === 'sh510300') &&
    (last.lab || /策略验证|质量动量|策略回放|扣.*成本.*(等权|策略)|QD-QVM-01/i.test(message))
  )
    return JSON.stringify({ lab: last.lab || (await api('lab/brief')) })
  let target =
    focusOf(explicit) ||
    explicit.event?.evidence?.symbol ||
    (!raw && code) ||
    (!raw && last.dossier?.symbol)
  const cyc = /康波|宏观|经济周期|PMI|通胀|通缩|周期情景/i.test(message)
  const { scope, theme, mode, requested, timing: screening, stock, domestic } = screenIntent(message)
  const technology = theme === '科技成长'
  if (
    !raw &&
    !target &&
    !cyc &&
    !requested &&
    /财报|建仓|补仓|现金流|估值|走势|股票|ROE|分析|风险/i.test(message)
  ) {
    const pool = await api<{ rows: { name: string; symbol: string }[] }>('discover/cn')
    const matching = pool.rows.filter((r) => r.name && message.includes(r.name))
    if (matching.length === 1) target = matching[0].symbol
  }
  const listQuery =
    !raw && !target && (requested || (/榜单/.test(message) && !JSON.parse(base).candidates))
  if (target || explicit.dossier) {
    const d: Dossier = explicit.dossier || (await api<Dossier>('research/' + encodeURIComponent(target)))
    if (d.symbol !== target) throw Error('标的资料不一致，请重新选择')
    return JSON.stringify({
      dossier: { ...d, reports: d.reports.slice(0, 3) },
      entryOptions:
        explicit.entryOptions ??
        (target === last.dossier?.symbol && !explicit.event ? last.entryOptions : undefined),
      customHurdle:
        explicit.customHurdle ??
        (target === last.dossier?.symbol && !explicit.event ? last.customHurdle : undefined),
      point:
        explicit.point ?? (target === last.dossier?.symbol && !explicit.event ? last.point : undefined),
      tracking: explicit.tracking || (target === last.dossier?.symbol ? last.tracking : undefined),
      event: explicit.event || (target === last.dossier?.symbol ? last.event : undefined),
      grades: explicit.grades,
      selected: explicit.metrics,
      from: explicit.from,
      factors: explicit.factors,
      weights: explicit.weights,
      pulse: cyc
        ? await api<PulseData>('pulse')
            .then((p) => ({ ...p, economic: p.economic.map(({ values, ...m }) => m) }))
            .catch(() => undefined)
        : undefined,
    })
  }
  const tape = cyc || technology || explicit.pulse
  const pulse = tape
    ? explicit.pulse || (await api<PulseData>('pulse').catch(() => undefined))
    : undefined
  const minimal = pulse
    ? { ...pulse, economic: pulse.economic.map(({ values, ...m }: MacroPoint) => m) }
    : undefined
  if (listQuery) {
    type ScreenRow = {
      near?: { close: number; ma20: number; ma60: number; drawdown60: number }
      quoteDate?: string
      peer?: Peer
      purchase?: string
      reason?: string
      financeOK?: boolean
      name: string
      symbol: string
      fin?: Financial
      pe: number | null
      pb: number | null
      date: string
      action: string
      grades: number[]
      roi: number
      sharpe: number
      dd: number
      score: number
    }
    const data = await api<{
      rows: ScreenRow[]
      audit?: Audit
      total: number
      updated: number
      busy: boolean
      error?: string
    }>('discover/' + scope)
    const title = universes[scope as keyof typeof universes]
    const all: ScreenRow[] = rank(data.rows, 12, mode, stock, domestic)
    const book = sensitivity(all, scope)
    if (!data.updated || data.total === 0 || all.length < data.total * 0.7)
      throw Error(
        data.busy
          ? '正在扫描' + title + '。待本轮数据完整后点击重试。'
          : '当前有效样本不足，请检查榜单覆盖率。',
      )
    if (domestic && all.filter((r) => r.fin && !r.fin.stale).length < data.total * 0.7)
      throw Error('可核实财报的股票不足七成，本轮暂不比较。')
    const {
      picks,
      screen,
    }: { picks: ScreenRow[]; screen: ReturnType<typeof selectResearch>['screen'] } = selectResearch(
      all,
      { theme, domestic, stock, timing: screening },
      message,
    )
    if (!picks.length)
      throw Error(
        '在' +
          title +
          (theme ? ' · ' + theme : '') +
          '内暂无符合条件的标的。' +
          screenExplanation(screen),
      )
    return JSON.stringify({
      scope: title + (theme ? ' · ' + theme : '') + (screening ? ' · 择时观察' : ''),
      period: '近1年',
      order: mode + '模型' + (domestic ? ' · 行业轮选' : ''),
      screen,
      completed: !data.busy && !data.error,
      available: picks.length,
      universe: stock
        ? domestic
          ? '沪深 300 当期成分，限有效财报'
          : '固定港股或美股样本，未核对财报'
        : '天天基金同类近一年榜前 240 条去重后取前 60 只，存在预筛偏差，需单独核实申购和经理',
      pulse: minimal,
      rankTest: auditBrief(data.audit, mode),
      candidates: picks.slice(0, 6).map((row) => {
        const { name, symbol, fin, action, pe, pb, roi, sharpe, dd, score, date } = row
        const info = book.get(symbol)
        return {
          name,
          symbol,
          action,
          reason: row.reason,
          near: row.near,
          purchase: row.purchase,
          quoteDate: row.quoteDate,
          peer: row.peer,
          pe,
          pb,
          roi,
          sharpe,
          dd,
          score,
          date,
          sector: fin?.sector,
          report: fin?.period,
          roe: fin?.roe,
          profitYoY: fin?.growth,
          revenueYoY: fin?.revenueGrowth,
          adjustedCNY: fin?.adjusted,
          operatingCashCNY: fin?.operating,
          freeCashCNY: fin?.free,
          drivers: drivers(row, mode, scope),
          stability: { ranks: info?.ranks, top: info?.top, total: book.size },
        }
      }),
    })
  }
  if (!raw && cyc) {
    if (!minimal?.economic?.length) throw Error('宏观数据暂不可用，请稍后再试')
    return JSON.stringify({ pulse: minimal })
  }
  if (raw) return JSON.stringify({ ...explicit, pulse: minimal })
  if (!last.dossier && /这只|这个股|该股|这支|这家|这款|这一个|什么时候.*[建补加]仓/.test(message))
    throw Error('请先选择要研究的股票或基金，再发送问题。')
  if (
    previous &&
    !/榜单|自选/.test(message) &&
    (last.dossier || last.candidates || last.pulse || last.event)
  )
    return previous
  return base
}
