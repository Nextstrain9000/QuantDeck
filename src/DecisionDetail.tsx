import { useState } from 'react'
import { Download, Sparkles } from 'lucide-react'
import { priceRequirements, observationCap } from '../shared/expectations.mjs'
import { Button, useApp } from './ui'
import { fmt, csv } from './data'
import type { Lens, Style, StrategyCheck, Proposal, CapInput } from './decisionData'
import { ProofStats, percent, spread } from './EntryPlan'
import type { Dossier } from './research/types'

const money = (n: number | null) => (n == null ? '—' : fmt(n / 1e8) + ' 亿')
export function ValuationStudy({
  d,
  lens,
  apply,
}: {
  d: Dossier
  lens: Lens
  apply?: (v: Proposal) => void
}) {
  const [growth, adjust] = useState(0),
    [buffer, cushion] = useState(10),
    [exit, method] = useState<'low' | 'median'>('low')
  const [duration, choose] = useState(3),
    [rate, change] = useState(8)
  const { ask } = useApp()
  if ('error' in lens) return <p>{lens.error}</p>
  const result = priceRequirements(lens, duration, rate / 100)
  if (!result) return null
  const core = result.central,
    noun = lens.bank ? '净资产' : '年归母利润'
  const history = lens.historical
  const conditions: CapInput = {
    years: duration,
    hurdle: rate / 100,
    growth: growth / 100,
    buffer: buffer / 100,
    exit,
  }
  const cap = observationCap(lens, conditions)
  const actionable = cap && apply && cap.date === d.timing.date
  const comparison = lens.bank ? '期末净资产' : '滚动扣非'
  return (
    <div className="decisionBody">
      <div className="proofTop">
        <strong>这份回报需要怎样的业绩？</strong>
        <span>
          {lens.date} 收盘 {lens.price} 元
        </span>
      </div>
      <div className="proofSwitch">
        {[1, 3, 5].map((y) => (
          <button key={y} aria-pressed={duration === y} onClick={() => choose(y)}>
            {y} 年
          </button>
        ))}
      </div>
      <label className="proofRange">
        价格年化回报
        <input
          type="range"
          min={0}
          max={30}
          step={1}
          value={rate}
          onChange={(e) => change(+e.target.value)}
        />
        <b>{rate}%</b>
      </label>
      <p>
        假设 {duration} 年后{lens.bank ? '市净率' : '市盈率'}为 {fmt(core.multiple)} 倍，需要{noun}达到{' '}
        <b>{money(core.needed)}元</b>。
        {lens.turnaround
          ? '盈利基础不稳，先核对扭亏规模。'
          : core.growth != null
            ? '对应年化变化 ' + percent(core.growth) + '。'
            : ''}
      </p>
      <ProofStats
        items={[
          [comparison, money(lens.bank && lens.multiple ? lens.cap / lens.multiple : lens.recurring)],
          [
            lens.bank ? '当前市净率' : '滚动经营现金流',
            lens.bank ? fmt(lens.multiple) + ' 倍' : money(lens.cash),
          ],
          [
            lens.bank ? '市净率分位' : '与扣非差额',
            lens.bank
              ? lens.percentile == null
                ? '—'
                : fmt(lens.percentile * 100, 1) + '%'
              : money(core.gap),
          ],
        ]}
      />
      <div className="proofTable">
        <table>
          <thead>
            <tr>
              <th>期末情景</th>
              <th>{lens.metric} 倍</th>
              <th>所需{noun}</th>
              <th>{lens.turnaround ? '与扣非差额' : '年化变化'}</th>
            </tr>
          </thead>
          <tbody>
            {[...result.cases, result.fixed, result.compression].map(
              (row, i) =>
                row && (
                  <tr key={i} className={i === 1 ? 'marked' : ''}>
                    <td>
                      {i >= 3
                        ? i === 3
                          ? '当前倍数'
                          : '倍数降三成'
                        : (history
                            ? ['下四分位', '历史中位', '上四分位']
                            : ['低倍数假设', '中间假设', '高倍数假设'])[i]}
                    </td>
                    <td>{fmt(row.multiple)}</td>
                    <td>{money(row.needed)}</td>
                    <td>{lens.turnaround ? money(row.gap) : percent(row.growth)}</td>
                  </tr>
                ),
            )}
          </tbody>
        </table>
      </div>
      {history ? (
        <small>
          采用 {lens.first} 至 {lens.last} 已结束月份，{lens.sample} 个月中 {lens.positive}{' '}
          个正倍数。当前 {lens.metric} 为 {fmt(lens.multiple)} 倍
          {lens.percentile == null ? '' : '，处在第 ' + fmt(lens.percentile * 100, 1) + ' 百分位'}。
        </small>
      ) : (
        <small>示例倍数可比较压力大小。亏损或正倍数样本不足时，不推算历史分位。</small>
      )}
      {!lens.bank && (
        <p>
          近四季自由现金流 {money(lens.free)}元。
          {core.recurringGrowth != null
            ? '若最终完全由经常性盈利支撑，扣非利润需要年化变化 ' + percent(core.recurringGrowth) + '。'
            : ''}
          {!lens.turnaround && lens.typicalGrowth != null
            ? '可比三年扣非年化中位数 ' +
              percent(lens.typicalGrowth) +
              '（' +
              lens.growthCount +
              ' 组，可能重叠）。'
            : ''}
        </p>
      )}
      <small>
        东方财富 · 财报期 {lens.period}
        。市值按假设年化复利增长后除以期末倍数。股本固定，不含分红、费用和稀释。只估算兑现要求，不预测业绩或股价。
      </small>
      {cap && (
        <details className="proofMore valuationCap">
          <summary>按业绩假设计算观察上限</summary>
          <p>
            当前按{cap.source} {money(cap.base)}元推算。以下三项由你设定，默认零增长、历史下四分位和 10%
            余量。它们会影响上限，不改变公司的实际盈利。
          </p>
          <label className="proofRange">
            {lens.bank ? '净资产' : '利润'}年化变化
            <input
              type="range"
              min={-20}
              max={30}
              step={1}
              value={growth}
              onChange={(e) => adjust(+e.target.value)}
            />
            <b>{growth}%</b>
          </label>
          <label className="proofRange">
            预留余量
            <input
              type="range"
              min={0}
              max={40}
              step={1}
              value={buffer}
              onChange={(e) => cushion(+e.target.value)}
            />
            <b>{buffer}%</b>
          </label>
          <div className="proofSwitch">
            <button aria-pressed={exit === 'low'} onClick={() => method('low')}>
              下四分位
            </button>
            <button aria-pressed={exit === 'median'} onClick={() => method('median')}>
              中位数
            </button>
          </div>
          <ProofStats
            items={[
              ['观察上限', fmt(cap.limit) + ' 元'],
              ['相对收盘', fmt(cap.change) + '%'],
              ['倍数再降三成', fmt(cap.stressed) + ' 元'],
            ]}
          />
          <small>
            按 {duration} 年后的假设{noun} {money(cap.future)}元乘 {fmt(cap.multiple)}{' '}
            倍，除以股本并按年化 {rate}% 折现，再扣除 {buffer}%
            余量。不计分红和费用，触价仍须核实趋势、报告与风险。
          </small>
          {actionable ? (
            <div>
              <Button onClick={() => apply?.({ cap, conditions })}>带入定点追踪</Button>
            </div>
          ) : (
            <small>
              {cap.date !== d.timing.date
                ? '估值日期尚未对齐，请等待更新。'
                : '可在标的详情中带入追踪。'}
            </small>
          )}
        </details>
      )}
      <div>
        <Button
          onClick={() =>
            ask(
              '按我设置的 ' +
                duration +
                ' 年、价格年化 ' +
                rate +
                '% 情景，分析需要的业绩与最容易失效的假设。',
              JSON.stringify({ target: d.symbol, name: d.name, customHurdle: conditions }),
            )
          }
        >
          <Sparkles />
          分析这个假设
        </Button>
      </div>
    </div>
  )
}

function RelativePath({ rows }: { rows: { fund: number; benchmark: number }[] }) {
  const path = (component: 'fund' | 'benchmark') => {
    let value = 1
    return [1, ...rows.map((r) => (value *= 1 + r[component]))]
  }
  const f = path('fund'),
    b = path('benchmark')
  const low = Math.min(...f, ...b),
    high = Math.max(...f, ...b)
  const scale = (x: number) => 110 - (100 * (x - low)) / (high - low || 1)
  const points = (a: number[]) =>
    a.map((v, j) => (j * 496) / (a.length - 1) + 2 + ',' + scale(v)).join(' ')
  return (
    <svg
      viewBox="0 0 500 120"
      style={{ width: '100%', minHeight: 80 }}
      role="img"
      aria-label="基金和风格参照的累计表现曲线"
    >
      <path d={'M2 ' + scale(1) + 'H498'} stroke="var(--grayline)" strokeDasharray="3 3" />
      {[
        [b, 'var(--grayline)'],
        [f, 'var(--blue)'],
      ].map(([a, ink]) => (
        <polyline
          key={String(ink)}
          points={points(a as number[])}
          fill="none"
          stroke={String(ink)}
          strokeWidth="1.9"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}
export function ManagerStudy({ d, style }: { d: Dossier; style: Style }) {
  const [current, choose] = useState(!('error' in style) && style.within)
  if ('error' in style) return <p>{style.error}</p>
  const stats = current && style.team ? style.team : style.all
  const track = style.series.slice(-stats.n)
  const statement =
    stats.n < 24 || stats.fit == null || stats.fit < 0.5
      ? '检验期或风格解释力不足'
      : stats.ci && stats.ci[0] > 0
        ? '在当前参照下有正向剩余'
        : stats.ci && stats.ci[1] < 0
          ? '样本内表现落后于参照'
          : '尚不能确认稳定超额'
  const save = () =>
    csv(d.symbol + '-风格检验-' + stats.to, [
      [
        '开始',
        '截止',
        '训练截止',
        '基金收益%',
        '参照收益%',
        '相差百分点',
        ...style.styleNames.map((n) => n + ' 权重%'),
      ],
      ...track.map((r) => [
        r.from,
        r.date,
        r.trainThrough,
        r.fund * 100,
        r.benchmark * 100,
        r.residual * 100,
        ...r.weights.map((v) => v * 100),
      ]),
    ])
  return (
    <div className="decisionBody">
      <div className="proofTop">
        <b>{statement}</b>
        <span>{stats.n} 个检验月</span>
      </div>
      <div className="proofSwitch">
        <button aria-pressed={!current} onClick={() => choose(false)}>
          基金整体
        </button>
        <button disabled={!style.team} aria-pressed={current} onClick={() => choose(true)}>
          现任团队{style.team ? ' · ' + style.team.n + ' 月' : ''}
        </button>
      </div>
      <small>
        {current ? '训练和检验均在团队任期内。' : '整体业绩不能归功于现任经理。'}
        {style.team?.n && style.team.n < 24
          ? '现任团队检验不足 24 个月。'
          : !style.team
            ? '任期或连续净值不足以独立判断。'
            : ''}
      </small>
      <ProofStats
        items={[
          ['累计回报', percent(stats.fund)],
          ['风格参照', percent(stats.benchmark)],
          ['月均差值', stats.mean == null ? '—' : fmt(stats.mean * 100) + ' 点'],
        ]}
      />
      <RelativePath rows={track} />
      <small>
        蓝色为基金，灰色为风格参照，起点归一。{stats.from} 至 {stats.to}。
      </small>
      <p>
        平均每月相差 {spread(stats.mean)}。
        {stats.ci
          ? '按 3 个月为一组重采样，95% 区间为 ' +
            fmt(stats.ci[0] * 100) +
            ' 至 ' +
            spread(stats.ci[1]) +
            '。'
          : '可比较的月份不足以估计区间。'}
        {stats.negativeMonths > 0
          ? '参照下跌的 ' + stats.negativeMonths + ' 个月平均相差 ' + spread(stats.downEdge) + '。'
          : ''}
      </p>
      <ProofStats
        items={[
          ['风格解释度', stats.fit == null ? '—' : fmt(stats.fit * 100, 1) + '%'],
          ['年化跟踪误差', stats.tracking == null ? '—' : fmt(stats.tracking * 100, 1) + '%'],
          ['月末最大回撤', percent(stats.fundDD)],
        ]}
      />
      <b>最近一期用什么作对照？</b>
      {style.styleNames.map((n, i) => (
        <div className="styleWeight" key={n}>
          <span>{n}</span>
          <div>
            <span style={{ width: 100 * style.last.weights[i] + '%' }} />
          </div>
          <b>{fmt(100 * style.last.weights[i], 1)}%</b>
        </div>
      ))}
      <small>
        {style.last.from} 至 {style.last.to} 训练，空出一个月，检验至 {style.last.applied}。
        {style.caveat}解释度按 1 减去月度差值与基金回报的方差比计算，负数说明参照不合适。
      </small>
      <button className="more" onClick={save}>
        <Download size={14} />
        导出逐月收益和权重
      </button>
    </div>
  )
}
export function StrategyNote({ s }: { s: StrategyCheck }) {
  return (
    <div className="pinNote">
      <div>
        <b>
          {s.rule} · {s.asOf}
          {s.stale ? ' · 已滞后' : ''}
        </b>
        <p>
          {s.member ? s.status + '。' : ''}
          {s.preview?.rank ? '该期排名 ' + s.preview.rank + '。' : ''}
          {s.guidance}
        </p>
        {s.selectedMonths > 0 && (
          <small>
            已结束期间入选过 {s.selectedMonths} 次，同期个股毛回报减去等权净回报，中位差{' '}
            {fmt(s.medianRelativePct)} 个百分点。费用口径有别。
          </small>
        )}
      </div>
    </div>
  )
}
