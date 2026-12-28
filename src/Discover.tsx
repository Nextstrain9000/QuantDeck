import { useOverlap, PositionCompare } from './Positions'
import { Scorecard, auditBrief, type Audit, type Stability } from './Scorecard'
import { sensitivity, drivers } from '../shared/factors.mjs'
import { useState, useMemo, useEffect, useRef } from 'react'
import {
  BellPlus,
  BellRing,
  RefreshCw,
  Star,
  GitCompareArrows,
  Download,
  SlidersHorizontal,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChartNoAxesCombined,
  TrendingUp,
  ShieldCheck,
  Info,
  ArrowRight,
  Sparkles,
  X,
  Plus,
} from 'lucide-react'
import {
  passes,
  ruleName,
  isStock,
  universes,
  rank,
  weights,
  factors,
  modes,
  windowBars,
} from '../shared/rank.mjs'
import { purchaseClass, diversify, themes } from '../shared/insight.mjs'
import type { Financial, Peer } from './Insights'
import { stats } from '../shared/engine.mjs'
import { ticker } from '../shared/symbol.mjs'
import { api, pct, fmt, color, stamp, err, csv, changeSeries, type Bar } from './data'
import { useApp, Button, Icon, Tabs, Empty, Panel, Field, Spark, Curve } from './ui'

type Period = {
  start: string
  roi: number
  sharpe: number
  sortino: number | null
  vol: number
  dd: number
}
type Candidate = {
  fin?: Financial | null
  action?: string
  near?: { close: number; ma20: number; ma60: number; drawdown60: number }
  purchase?: string
  reason?: string
  source?: string
  name: string
  symbol: string
  pe: number | null
  pb: number | null
  price: number
  date: string
  quoteDate: string | null
  trend: number
  points: number[]
  periods: Record<number, Period>
}
type Row = Candidate &
  Period & { grades: number[]; score: number; roe: number | null; growth: number | null; peer?: Peer }
type Batch = {
  audit?: Audit
  indexDate?: string
  rows: Candidate[]
  done: number
  total: number
  updated: number
  busy: boolean
  error: string
}
const blank: Batch = { rows: [], done: 0, total: 0, updated: 0, busy: true, error: '' }
const labels: Record<string, string> = universes
const lengths: Record<string, number> = { 近3月: 3, 近6月: 6, 近1年: 12 }
const columns = {
  score: '综合分',
  roi: '区间回报',
  sharpe: '夏普比率',
  sortino: '索提诺',
  dd: '最大回撤',
  vol: '年化波动',
  pe: '市盈率',
  trend: '近期趋势',
  roe: 'ROE',
  growth: '利润同比',
}
type Sort = keyof typeof columns
const criteria = {
  roe: 'ROE 下限 (%)',
  growth: '利润增长下限 (%)',
  pe: '市盈率上限',
  sharpe: '夏普下限',
  roi: '回报下限 (%)',
  dd: '回撤上限 (%)',
}
const cleared = {
  roe: '',
  growth: '',
  positive: false,
  open: false,
  action: '',
  sector: '',
  theme: '',
  pe: '',
  sharpe: '',
  roi: '',
  dd: '',
}
const palette = ['#356bfd', '#8658f9', '#eb922c', '#159aba']
const peText = (v: number | null) => (v == null ? '—' : v < 0 ? '亏损' : fmt(v))
const briefRow = (r: Row) => ({
  name: r.name,
  symbol: r.symbol,
  date: r.date,
  quoteDate: r.quoteDate,
  start: r.start,
  score: r.score,
  roi: r.roi,
  pe: r.pe,
  sharpe: r.sharpe,
  dd: r.dd,
  sortino: r.sortino,
  vol: r.vol,
  ma20vs60: r.trend,
  action: r.action,
  purchase: r.purchase,
  reason: r.reason,
  near: r.near,
  sector: r.fin?.sector,
  report: r.fin?.period,
  roe: r.roe,
  profitYoY: r.growth,
  revenueYoY: r.fin?.revenueGrowth,
  operatingCashCNY: r.fin?.operating,
  freeCashCNY: r.fin?.free,
  pb: r.pb,
  peer: r.peer,
})
export function Discover() {
  const { page, setBrief, refreshKey, inspect, toast, db, edit, setPage } = useApp()
  const stocks = page === 'home'
  const [scope, pick] = useState(() => sessionStorage.getItem(page + 'scope') || (stocks ? 'cn' : 'gp'))
  const [period, range] = useState(() => sessionStorage.getItem(page + 'period') || '近1年')
  const [mode, style] = useState(() => sessionStorage.getItem(page + 'mode') || '综合')
  const [batch, receive] = useState<Batch>(blank),
    [manual, rescan] = useState(0)
  const [filters, set] = useState(() => ({
      ...cleared,
      theme: scope === 'cn' ? sessionStorage.getItem('openTheme') || '' : '',
    })),
    [show, expand] = useState(false)
  const [sort, order] = useState<Sort>('score'),
    [asc, reverse] = useState(false)
  const [current, flip] = useState(0),
    [detail, reveal] = useState(''),
    [method, explain] = useState(false)
  useEffect(() => {
    if (scope === 'cn') sessionStorage.removeItem('openTheme')
  }, [scope])
  const lastManual = useRef(0)
  const anchor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true,
      timer = 0
    receive(blank)
    setBrief('')
    const poll = async (fresh = false) => {
      try {
        const b = await api<Batch>('discover/' + scope + (fresh ? '?refresh=1' : ''))
        if (!live) return
        receive(b)
        if (fresh && !b.busy && !b.error) toast('本轮扫描开始后 15 分钟内使用已有结果')
        timer = window.setTimeout(() => poll(), b.busy ? 1550 : 300000)
      } catch (e) {
        if (live) receive({ ...blank, busy: false, error: err(e) })
      }
    }
    poll(manual > 0 && lastManual.current !== manual)
    lastManual.current = manual
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [scope, refreshKey, manual, setBrief, toast])
  useEffect(() => {
    sessionStorage.setItem(page + 'scope', scope)
    sessionStorage.setItem(page + 'period', period)
    sessionStorage.setItem(page + 'mode', mode)
  }, [scope, mode, page, period])
  const cn = scope === 'cn'
  const [diverse, spread] = useState(true)
  const spreadOn = cn && diverse && sort === 'score' && !asc && !filters.sector
  const sectors = [
    ...new Set(batch.rows.map((r) => r.fin?.sector).filter((v): v is string => !!v)),
  ].sort((a, b) => a.localeCompare(b, 'zh'))
  const w = weights(mode, stocks, cn)
  const ranked = useMemo<Row[]>(
    () => rank(batch.rows, lengths[period], mode, stocks, cn),
    [batch.rows, period, mode, stocks, cn],
  )
  const limits = useMemo(
    () => ({
      action: filters.action,
      diverse: spreadOn,
      sector: filters.sector,
      theme: filters.theme,
      positive: filters.positive,
      open: !stocks && filters.open,
      growth: filters.growth ? Number(filters.growth) : null,
      roe: filters.roe ? Number(filters.roe) : null,
      pe: stocks && filters.pe ? Number(filters.pe) : null,
      sharpe: filters.sharpe ? Number(filters.sharpe) : null,
      dd: filters.dd ? Number(filters.dd) : null,
      roi: filters.roi ? Number(filters.roi) : null,
    }),
    [filters, stocks, spreadOn],
  )
  const rule = { type: 'subscribe', scope, mode, months: lengths[period], filters: limits }
  const subscribed = db.subscriptions.some((r) => r.title === ruleName(rule))
  const filtered = useMemo(() => ranked.filter((r) => passes(r, limits)), [ranked, limits])
  const ordered = useMemo(
    () =>
      diversify(
        [...filtered].sort((a, b) => {
          const A = a[sort],
            B = b[sort],
            aMissing = A == null || (sort === 'pe' && A <= 0),
            bMissing = B == null || (sort === 'pe' && B <= 0)
          if (aMissing || bMissing) return Number(aMissing) - Number(bMissing)
          return (asc ? 1 : -1) * (A - B)
        }),
        spreadOn,
      ) as Row[],
    [filtered, sort, asc, spreadOn],
  )
  const totalPages = Math.max(1, Math.ceil(ordered.length / 20))
  const index = Math.min(totalPages - 1, current)
  const list = ordered.slice(index * 20, index * 20 + 20)
  const effective = Object.values(filters).filter(Boolean).length
  const model = cn ? [...modes] : stocks ? modes.slice(0, 4) : ['综合', '趋势', '稳健']
  const source =
    scope === 'cn'
      ? '中证指数成分' + (batch.indexDate ? ' ' + batch.indexDate : '') + ' · 腾讯财经报价'
      : stocks
        ? '固定 40 只样本 · 腾讯财经报价'
        : '天天基金同类近一年榜前 240 条，按简称合并份额后取前 60 只'
  const book = useMemo<Map<string, Stability>>(() => sensitivity(ranked, scope), [ranked, scope])
  const context = useMemo(
    () =>
      ordered.length
        ? JSON.stringify({
            scope: labels[scope],
            period,
            order: spreadOn
              ? mode + '模型，按行业轮流展示'
              : mode + '模型，按' + columns[sort] + (asc ? '升序' : '降序'),
            filters: limits,
            universe: source,
            completed: !batch.busy,
            available: ordered.length,
            unit: '收益、波动、回撤和趋势为百分点，综合分为样本内百分位加权',
            rankTest: auditBrief(batch.audit, mode),
            candidates: ordered
              .slice(0, 6)
              .map((r) => ({
                ...briefRow(r),
                adjustedCNY: r.fin?.adjusted,
                stale: r.fin?.stale,
                drivers: drivers(r, mode, scope),
                stability: {
                  ranks: book.get(r.symbol)?.ranks,
                  top: book.get(r.symbol)?.top,
                  total: book.size,
                },
              })),
          })
        : '',
    [ordered, scope, period, mode, sort, asc, batch.busy, source, limits, spreadOn, batch.audit, book],
  )
  useEffect(() => setBrief(context), [context, setBrief])
  useEffect(() => {
    flip(0)
    reveal('')
  }, [sort, asc, period, scope, mode, filters, diverse])
  function sorting(k: Sort) {
    if (spreadOn && k === 'score') {
      spread(false)
      reverse(false)
    } else if (k === sort) reverse(!asc)
    else {
      order(k)
      reverse(['pe', 'vol'].includes(k))
    }
  }
  function clear() {
    set(cleared)
    order('score')
    reverse(false)
  }
  function turn(i: number) {
    flip(i)
    anchor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const heads: Sort[] = cn
    ? ['score', 'roi', 'pe', 'roe', 'growth', 'sharpe', 'dd']
    : stocks
      ? ['score', 'roi', 'pe', 'sharpe', 'dd', 'trend']
      : ['score', 'roi', 'sharpe', 'sortino', 'dd', 'vol']
  const top = [
    {
      row: filtered[0],
      label: mode + '评分领先',
      val: (r: Row) => fmt(r.score, 1),
      icon: ChartNoAxesCombined,
    },
    {
      row: [...filtered].sort((a, b) => b.roi - a.roi)[0],
      label: period + '回报最高',
      val: (r: Row) => pct(r.roi),
      icon: TrendingUp,
    },
    {
      row: [...filtered].sort((a, b) => b.sharpe - a.sharpe)[0],
      label: '夏普比率最高',
      val: (r: Row) => fmt(r.sharpe),
      icon: ShieldCheck,
    },
  ]
  const asOf = ranked.map((r) => r.date).sort()
  function download() {
    csv(labels[scope] + '-' + period + '-' + mode, [
      [
        '代码',
        '名称',
        '起始日期',
        '结束日期',
        '模型',
        '综合分',
        '区间回报 (%)',
        'PE',
        'PB',
        '夏普比率',
        '索提诺比率',
        '最大回撤 (%)',
        '年化波动 (%)',
        'MA20 比 MA60 (%)',
        '行业',
        '财报期',
        'ROE (%)',
        '利润同比 (%)',
        '营收同比 (%)',
        '经营现金流 (元)',
        '自由现金流估算 (元)',
        '同行中位数',
        '同行估值指标',
        '观察状态',
        '判断依据',
        '申赎状态',
        '报价日',
        '同行报价起',
        '同行报价止',
        '当前距 60 日高点 (%)',
        'MA20',
        'MA60',
      ],
      ...ordered.map((r) => [
        r.symbol,
        r.name,
        r.start,
        r.date,
        mode,
        r.score,
        r.roi,
        r.pe,
        r.pb,
        r.sharpe,
        r.sortino,
        r.dd,
        r.vol,
        r.trend,
        r.fin?.sector,
        r.fin?.period,
        r.roe,
        r.growth,
        r.fin?.revenueGrowth,
        r.fin?.operating,
        r.fin?.free,
        r.peer?.median,
        r.peer?.metric,
        r.action,
        r.reason,
        r.purchase,
        r.quoteDate,
        r.peer?.from,
        r.peer?.to,
        r.near?.drawdown60,
        r.near?.ma20,
        r.near?.ma60,
      ]),
    ])
  }
  return (
    <>
      <div className="panel scopeBar">
        <div className="poolTabs">
          {Object.entries(labels)
            .filter(([k]) => isStock(k) === stocks)
            .map(([k, v]) => (
              <button
                key={k}
                className={scope === k ? 'active' : ''}
                onClick={() => {
                  if (k !== 'cn' && ['成长', '质量'].includes(mode)) style('综合')
                  pick(k)
                  rescan(0)
                  clear()
                }}
              >
                {v}
              </button>
            ))}
        </div>
        <div className="actions">
          <Tabs options={Object.keys(lengths)} value={period} onChange={range} />
          <Icon label="刷新候选数据" onClick={() => rescan((m) => m + 1)} disabled={batch.busy}>
            <RefreshCw className={batch.busy ? 'spin' : ''} />
          </Icon>
        </div>
      </div>
      {batch.error && <div className="notice error">{batch.error}</div>}
      {batch.busy && (
        <div className="scanning">
          <span>
            {batch.updated ? '正在更新，暂用上次完整结果' : '正在扫描，排名会随进度变化'}　{batch.done} /{' '}
            {batch.total || '…'}
          </span>
          <progress max={batch.total || 1} value={batch.done} />
        </div>
      )}
      {!!filtered.length && (
        <div className="winners">
          {top.map(({ row: r, label, val, icon: Mark }, i) => (
            <button key={label} className="panel winner" onClick={() => inspect(r.symbol)}>
              <div className="leadLabel">
                <span style={{ color: palette[i], background: palette[i] + '15' }}>
                  <Mark />
                </span>
                {label}
                <ArrowRight />
              </div>
              <div className="leadBody">
                <div>
                  <div className="leadName" title={r.name}>
                    {r.name}
                  </div>
                  <small>
                    {ticker(r.symbol)} · {r.date.slice(5)}
                  </small>
                </div>
                <span title="最近 65 个观察日">
                  <Spark values={r.points} c={palette[i]} />
                </span>
              </div>
              <div className="leadFoot">
                <strong className={i === 1 ? color(r.roi) : ''}>
                  {val(r)}
                  {i === 0 && <small> 分</small>}
                </strong>
                <small>
                  {i === 1
                    ? '夏普 ' + fmt(r.sharpe)
                    : i === 0
                      ? '回报 ' + pct(r.roi)
                      : '回撤 ' + pct(r.dd)}
                </small>
              </div>
            </button>
          ))}
        </div>
      )}
      <Scorecard
        rows={ordered}
        audit={batch.audit}
        scope={scope}
        mode={mode}
        book={book}
        context={context}
      />
      <div ref={anchor} className="panel board">
        <header className="rankHeader">
          <div className="actions">
            <h2>候选榜单</h2>
            <span className="count">{ordered.length}</span>
            <Icon label="评分说明" onClick={() => explain(!method)}>
              <Info />
            </Icon>
            <button
              className="more"
              title="按当前模型及筛选条件监测评分前五，名单出现新成员时提醒"
              onClick={() =>
                subscribed ? setPage('alerts') : edit(rule, '已订阅评分前五，可在「智能提醒」中管理')
              }
            >
              {subscribed ? <BellRing size={14} /> : <BellPlus size={14} />}
              {subscribed ? '已订阅' : '订阅前五'}
            </button>
          </div>
          <div className="actions wrap">
            <Tabs
              options={model}
              value={mode}
              onChange={(m) => {
                style(m)
                order('score')
                reverse(false)
              }}
            />
            <Button className={show ? 'selected' : ''} onClick={() => expand(!show)}>
              <SlidersHorizontal />
              筛选{effective ? ' · ' + effective : ''}
            </Button>
            <Icon label="导出榜单 CSV" disabled={!ordered.length} onClick={download}>
              <Download />
            </Icon>
          </div>
        </header>
        {cn && (
          <div className="sectors3">
            <div className="themeTabs">
              {['全部行业', ...Object.keys(themes)].map((t, i) => (
                <button
                  key={t}
                  className={filters.theme === (i ? t : '') && !filters.sector ? 'picked' : ''}
                  onClick={() => set({ ...filters, theme: i ? t : '', sector: '' })}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="actions">
              <select
                aria-label="细分行业"
                value={filters.sector}
                onChange={(e) => set({ ...filters, sector: e.target.value, theme: '' })}
              >
                <option value="">细分行业</option>
                {sectors.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <button
                className={'spreadToggle ' + (spreadOn ? 'picked' : '')}
                disabled={!!filters.sector}
                aria-pressed={spreadOn}
                onClick={() => {
                  spread(!spreadOn)
                  order('score')
                  reverse(false)
                }}
                title="按分数从每个行业各取一只，逐轮展示"
              >
                行业分散 {spreadOn ? '✓' : '○'}
              </button>
            </div>
          </div>
        )}
        {show && (
          <div className="rankFilters">
            <Field title="观察状态">
              <select
                value={filters.action}
                onChange={(e) => set({ ...filters, action: e.target.value })}
              >
                <option value="">不限</option>
                {['建仓观察', '补仓观察', '风险复核', '继续观察'].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </Field>
            {!stocks && (
              <label className="cash3">
                <input
                  type="checkbox"
                  checked={filters.open}
                  onChange={(e) => set({ ...filters, open: e.target.checked })}
                />
                可申购（含限额）
              </label>
            )}
            {cn && (
              <label className="cash3">
                <input
                  type="checkbox"
                  checked={filters.positive}
                  onChange={(e) => set({ ...filters, positive: e.target.checked })}
                />
                自由现金流为正
              </label>
            )}
            {(Object.keys(criteria) as (keyof typeof criteria)[])
              .filter((k) => (k !== 'pe' || stocks) && (cn || !['growth', 'roe'].includes(k)))
              .map((k) => (
                <Field key={k} title={criteria[k]}>
                  <input
                    type="number"
                    step="any"
                    min={k === 'dd' || k === 'pe' ? 0 : undefined}
                    value={filters[k]}
                    onChange={(e) => set({ ...filters, [k]: e.target.value })}
                    placeholder="不限"
                  />
                </Field>
              ))}
            <Button onClick={clear}>清空</Button>
          </div>
        )}
        <div className="rankMeta">
          <span>{source}</span>
          <span>
            {asOf.length
              ? '截至 ' + (asOf[0] === asOf.at(-1) ? asOf[0] : asOf[0] + ' 至 ' + asOf.at(-1))
              : ''}{' '}
            · 有效 {ranked.length}/{batch.total || '—'}
            {cn && ' · 财报 ' + ranked.filter((r) => r.fin && !r.fin.stale).length}
          </span>
          <button onClick={() => explain(!method)}>
            {method ? '收起说明' : '如何评分'}
            <ChevronDown size={13} />
          </button>
        </div>
        {cn &&
          !batch.busy &&
          batch.updated > 0 &&
          ranked.filter((r) => r.fin && !r.fin.stale).length < batch.total * 0.7 && (
            <div className="notice">
              本轮财报覆盖率低于 70%，缺失项取中性分。订阅和收盘简报暂缓更新。
            </div>
          )}
        {method && (
          <div className="method">
            <b>{mode}模型 · 满分 100，分数不代表预期收益率</b>
            <div className="weights">
              {factors.map((label, i) =>
                w[i] ? (
                  <span key={label}>
                    {label} {w[i]}%
                  </span>
                ) : null,
              )}
            </div>
            <p>
              按同一范围和期间的有效样本计算百分位，乘以权重求和。趋势为 20 日均价相对 60
              日均价的差幅。回撤幅度和波动越小得分越高。
              {cn
                ? '同行中比较正市盈率，金融行业用市净率，至少需要 4 个样本。同行不足或缺失给 50 分，非正估值记 0。按相同报告期比较累计加权 ROE、营收和归母利润同比。普通企业现金分考虑经营现金流覆盖与自由现金流，金融行业取中性 50 分。行业分散按各行业第一名、第二名依次展示，不修改分数。主题可交叉。'
                : stocks
                  ? '正市盈率越低估值分越高，亏损或缺失的估值项记零分。跨行业估值不可直接类比，低估值模型容易集中于银行等行业。'
                  : '基金样本经近一年回报预选，存在筛选偏差，无法代表全市场。实际申购状态请查看基金详情。'}{' '}
              无风险利率假设为年化 2%。缺少完整区间或夏普不可用时不计入。表头可排序，点分数查看分项。
              {batch.updated ? '上次扫描 ' + stamp(batch.updated) : ''}
            </p>
          </div>
        )}
        {!ordered.length ? (
          <Empty busy={batch.busy}>
            {batch.busy
              ? '获取日线并计算风险指标…'
              : effective
                ? '没有符合条件的标的'
                : '暂无符合条件的数据'}
            {effective > 0 && <Button onClick={clear}>重置条件</Button>}
          </Empty>
        ) : (
          <>
            <div className="scroll">
              <table className="rankTable">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{stocks ? '股票' : '基金'} / 代码</th>
                    {heads.map((k) => (
                      <th key={k}>
                        <button className={sort === k ? 'on' : ''} onClick={() => sorting(k)}>
                          {columns[k]}
                          {sort === k ? spreadOn ? ' ↻' : asc ? '↑' : '↓' : <ArrowUpDown size={12} />}
                        </button>
                      </th>
                    ))}
                    <th>近 65 日</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r, i) => (
                    <RankRow
                      key={r.symbol}
                      r={r}
                      n={index * 20 + i + 1}
                      heads={heads}
                      w={w}
                      active={detail === r.symbol}
                      toggle={() => reveal(detail === r.symbol ? '' : r.symbol)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <small>点击名称查看详情 · 点击评分展开依据</small>
              <div className="actions">
                <Icon label="上一页" disabled={!index} onClick={() => turn(index - 1)}>
                  <ChevronLeft />
                </Icon>
                {index + 1} / {totalPages}
                <Icon label="下一页" disabled={index + 1 >= totalPages} onClick={() => turn(index + 1)}>
                  <ChevronRight />
                </Icon>
              </div>
            </div>
          </>
        )}
      </div>
      <div className="rankNote">
        榜单依据历史数据，仅作候选筛查。迷你图展示最近 65 个观察日，表格中红涨绿跌。
        {stocks
          ? '报价与估值来自腾讯财经，日线来自腾讯财经或 Yahoo Finance。复权口径可能不同。'
          : '基金榜仅按净值趋势观察，申购状态、限额和经理评价请在详情核实。'}
      </div>
    </>
  )
}
function RankRow({
  r,
  n,
  heads,
  w,
  active,
  toggle,
}: {
  r: Row
  n: number
  heads: Sort[]
  w: number[]
  active: boolean
  toggle: () => void
}) {
  const { inspect, compare, toggleCompare, db, edit, ask } = useApp()
  const watched = db.watch.includes(r.symbol),
    chosen = compare.includes(r.symbol)
  const trend = (r.points.at(-1) ?? 0) - r.points[0]
  return (
    <>
      <tr>
        <td>
          <span className={'pos pos' + n}>{n}</span>
        </td>
        <td>
          <button className="link nameCell" title={r.name} onClick={() => inspect(r.symbol)}>
            <strong>{r.name}</strong>
            <small>
              {ticker(r.symbol)}
              {r.fin?.sector ? ' · ' + r.fin.sector : ''}
              {r.purchase && <span title={r.purchase}> · {purchaseClass(r.purchase)}</span>}
            </small>
          </button>
        </td>
        {heads.map((k) => (
          <td key={k} className={['roi', 'trend', 'dd'].includes(k) ? color(r[k] ?? 0) : ''}>
            {k === 'score' ? (
              <button className="score" aria-expanded={active} onClick={toggle}>
                {fmt(r.score, 1)}
                <ChevronDown size={12} />
              </button>
            ) : k === 'pe' ? (
              peText(r.pe)
            ) : ['roe', 'growth'].includes(k) ? (
              r[k] == null ? (
                '—'
              ) : (
                fmt(r[k], 1) + '%'
              )
            ) : ['roi', 'dd', 'trend'].includes(k) ? (
              pct(r[k])
            ) : k === 'vol' ? (
              fmt(r.vol) + '%'
            ) : (
              fmt(r[k])
            )}
          </td>
        ))}
        <td>
          <Spark values={r.points} c={trend >= 0 ? 'var(--up)' : 'var(--down)'} />
          <small className="signal3" title={r.reason}>
            {r.action}
          </small>
        </td>
        <td>
          <div className="actions">
            <Icon
              label={chosen ? '从对比中移除' : '加入对比'}
              className={chosen ? 'selected' : ''}
              onClick={() => toggleCompare(r.symbol)}
            >
              <GitCompareArrows />
            </Icon>
            <Icon
              label={watched ? '移除自选' : '加入自选'}
              onClick={() =>
                edit(
                  { type: 'watch', symbol: r.symbol, add: !watched },
                  watched ? '已移除' : '已加入自选',
                )
              }
            >
              <Star fill={watched ? '#ffb345' : 'none'} color={watched ? '#ffb345' : undefined} />
            </Icon>
          </div>
        </td>
      </tr>
      {active && (
        <tr>
          <td colSpan={heads.length + 4} className="factorCell">
            <div className="breakdown">
              <div className="line">
                <strong>{r.name} · 评分构成</strong>
                <button
                  className="more"
                  onClick={() =>
                    ask(
                      '解读这项候选的优势、潜在偏差和风险。',
                      JSON.stringify({
                        name: r.name,
                        metrics: briefRow(r),
                        factors,
                        grades: r.grades,
                        weights: w,
                      }),
                    )
                  }
                >
                  <Sparkles />
                  分析候选
                </button>
              </div>
              <div className="contrib">
                {r.grades.map((g, i) =>
                  w[i] ? (
                    <div key={i}>
                      <small>{factors[i]}</small>
                      <b>
                        {fmt((g * w[i]) / 100, 2)} / {w[i]}
                      </b>
                      <div>
                        <span style={{ width: g + '%' }} />
                      </div>
                    </div>
                  ) : null,
                )}
              </div>
              <small>
                {r.action && <b>{r.action}　</b>}
                {r.fin && (
                  <>
                    财报 {r.fin.period} · {r.fin.sector} · 同行有效 {r.peer?.count} 家 · {r.peer?.metric}{' '}
                    中位数 {r.peer && r.peer.count >= 4 ? fmt(r.peer.median) : '样本不足'} · 偏离{' '}
                    {pct(r.peer?.discount)}
                    <br />
                  </>
                )}
                {r.source || (r.symbol.startsWith('f') ? '天天基金' : '腾讯财经')} · {r.start} 至{' '}
                {r.date}　·　年化波动 {fmt(r.vol)}%　·　索提诺 {fmt(r.sortino)}　·　最大回撤 {pct(r.dd)}
                {r.quoteDate ? '　·　估值日 ' + r.quoteDate : ''}
              </small>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
export function Compare() {
  const { compare, toggleCompare, db, series, q, load, open, inspect, ask, setPage } = useApp()
  const [period, range] = useState('近1年'),
    [left, first] = useState(''),
    [right, second] = useState('')
  useEffect(() => {
    compare.forEach((s) => load(s, true))
  }, [compare, load])
  const overlap = useOverlap(compare)
  const loaded = compare.filter((s) => series[s]?.length)
  const entries = loaded.map((s) => ({ s, name: q[s]?.name || ticker(s), bars: series[s] }))
  const a = entries.find((e) => e.s === left) || entries[0]
  const b = entries.find((e) => e.s === right && e !== a) || entries.find((e) => e !== a)
  const common = entries.length
    ? entries[0].bars.filter((d) => entries.every((e) => e.bars.some((b) => b.date === d.date)))
    : []
  const dates: string[] = windowBars(common, lengths[period]).map((b: Bar) => b.date)
  const annual = entries.length && entries.every((e) => q[e.s]?.cash) ? 365 : 252
  const summary = entries.map((e) => {
    const lookup = new Map(e.bars.map((b) => [b.date, b.price]))
    const values = dates.map((d) => lookup.get(d)!)
    const { drawdowns, ...m } = stats(values, 0.02, annual)
    return { symbol: e.s, name: e.name, pe: q[e.s]?.pe, ...m, values }
  })
  const match = (s: string) => changeSeries(summary.find((r) => r.symbol === s)?.values || [])
  const ok = dates.length > 1 && loaded.length === compare.length
  return (
    <>
      <Panel
        title={'标的对比 · ' + compare.length + ' / 4'}
        actions={
          <Button onClick={() => open({ type: 'search' })}>
            <Plus />
            搜索标的
          </Button>
        }
      >
        <div className="inside actions wrap">
          {compare.map((s) => (
            <Button key={s} onClick={() => toggleCompare(s)}>
              {q[s]?.name || ticker(s)}
              <X size={14} />
            </Button>
          ))}
          {!compare.length && <p>从榜单点击对比图标，或从下方自选中挑选。无需输入投资金额。</p>}
        </div>
        {compare.length < 4 && (
          <div className="inside actions wrap">
            <small>从自选添加</small>
            {db.watch
              .filter((s) => !compare.includes(s))
              .slice(0, 8)
              .map((s) => (
                <button className="textBtn" key={s} onClick={() => toggleCompare(s)}>
                  ＋ {q[s]?.name || ticker(s)}
                </button>
              ))}
            <button className="more" onClick={() => setPage('home')}>
              股票优选 <ArrowRight />
            </button>
          </div>
        )}
      </Panel>
      <PositionCompare result={overlap} />
      {compare.length > 0 && (
        <Panel
          title="共同区间表现"
          actions={<Tabs options={Object.keys(lengths)} value={period} onChange={range} />}
        >
          {ok ? (
            <>
              <div className="inside actions wrap">
                <small>蓝线</small>
                <select
                  className="pickLine"
                  aria-label="蓝线"
                  value={a.s}
                  onChange={(e) => first(e.target.value)}
                >
                  {entries.map((e) => (
                    <option key={e.s} value={e.s}>
                      {e.name}
                    </option>
                  ))}
                </select>
                {b && (
                  <>
                    <small>虚线</small>
                    <select
                      className="pickLine"
                      aria-label="虚线"
                      value={b.s}
                      onChange={(e) => second(e.target.value)}
                    >
                      {entries
                        .filter((e) => e !== a)
                        .map((e) => (
                          <option key={e.s} value={e.s}>
                            {e.name}
                          </option>
                        ))}
                    </select>
                  </>
                )}
              </div>
              <Curve
                xs={match(a.s)}
                base={b ? match(b.s) : []}
                dates={dates}
                labels={[a.name, b?.name || '']}
              />
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {['标的', '区间回报', '市盈率', '夏普比率', '索提诺', '最大回撤', '年化波动'].map(
                        (t) => (
                          <th key={t}>{t}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.map((r) => (
                      <tr key={r.symbol}>
                        <td>
                          <button className="link" onClick={() => inspect(r.symbol)}>
                            {r.name}
                          </button>
                        </td>
                        <td className={color(r.roi)}>{pct(r.roi)}</td>
                        <td>{peText(r.pe ?? null)}</td>
                        <td>{fmt(r.sharpe)}</td>
                        <td>{fmt(r.sortino)}</td>
                        <td className="down">{pct(r.dd)}</td>
                        <td>{fmt(r.vol)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="inside actions wrap">
                <small>
                  {dates[0]} 至 {dates.at(-1)} · 仅使用共同日期，按 {annual}{' '}
                  日年化，未计汇率变化。不同市场收盘时刻可能不同。
                </small>
                <Button
                  onClick={() =>
                    ask(
                      '比较这些标的的历史回报和风险，指出适用范围。',
                      JSON.stringify({
                        scope: '标的对比',
                        disclosedOverlap: overlap.data?.map((v) => ({
                          ...v,
                          mutual: v.mutual.slice(0, 5),
                        })),
                        overlapNote: overlap.data?.length
                          ? '同一报告期披露重仓的交集下限，重合是每只股票较小权重之和。仅列举前五只，不能推断最新持仓。'
                          : undefined,
                        period,
                        order: '选择顺序',
                        from: dates[0],
                        to: dates.at(-1),
                        candidates: summary.map(({ values, ...row }) => row),
                      }),
                    )
                  }
                >
                  <Sparkles />
                  AI 对比
                </Button>
              </div>
            </>
          ) : (
            <Empty busy={compare.some((s) => !series[s])}>
              {compare.some((s) => !series[s])
                ? '正在对齐交易日期…'
                : '共同数据不足。请缩短区间或移除缺少日线的标的。'}
            </Empty>
          )}
        </Panel>
      )}
    </>
  )
}
