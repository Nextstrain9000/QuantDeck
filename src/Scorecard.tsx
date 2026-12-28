import { useState } from 'react'
import { ChartNoAxesCombined, ChevronDown, Download, Sparkles } from 'lucide-react'
import { stylesFor, worstPeriod, worstText } from '../shared/factors.mjs'
import { Button, useApp } from './ui'
import { fmt, pct, signed, csv } from './data'
type Period = {
  n: number
  paired: number
  topN: number
  topPaired: number
  ic: number | null
  top: number | null
  bottom: number | null
  mean: number | null
  edge: number | null
  spread: number | null
}
type Slice = {
  n: number
  meanIC: number | null
  positive: number
  edgeN: number
  beat: number
  edge: number | null
  worst: number | null
}
type Sample = Period & { date: string; start: string; end: string }
type StabilityStats = {
  worstOffset?: number
  worstPeriod?: ReturnType<typeof worstPeriod>
  medianEdge?: number | null
  schedules: number
  range: number[] | null
  edgeRange: number[] | null
  medianIC: number | null
  positive: number
  verdict: string
}
type Style = {
  robustness?: StabilityStats
  shifts?: (Slice & { offset: number })[]
  all: Slice
  early: Slice
  recent: Slice
  note: string
  rows: Sample[]
}
export type Audit = {
  history?: {
    sources?: Record<string, number>
    from: string
    to: string
    size: number
    skipped: number
    factors: (Slice & { name: string })[]
    styles: Record<string, Style>
  }
  snapshot: {
    started: string
    warning?: string
    day?: string
    count?: number
    observed?: number
    cohorts: { day: string; start: string; end: string; byMode: Record<string, Period> }[]
  }
}
export type Stability = {
  ranks: Record<string, number>
  scores: Record<string, number>
  top: number
  total: number
}
type Name = { name: string; symbol: string; action?: string }
const pp = (n?: number | null) => (n == null ? '—' : signed(n) + ' 个百分点')
export function auditBrief(audit: Audit | undefined, mode: string) {
  const item = audit?.history?.styles[mode]
  const snap = audit?.snapshot
  const last = snap?.cohorts.at(-1)
  return {
    limits:
      '风格名次在同一完整候选池中重排，top 是不同权重下进入前 20% 的次数。分项 points 表示较中性 50 分的加减分。高分和择时分开。',
    priceOnly: item
      ? {
          mode,
          from: audit?.history?.from,
          to: audit?.history?.to,
          ...item.all,
          defaultWorst: worstPeriod(item.rows),
          earlierIC: item.early.meanIC,
          recentIC: item.recent.meanIC,
          note: item.note,
          offsets: item.robustness,
          method:
            '现有成分，过去 63 个间隔的五个价格指标，次日收盘起算 20 日。meanIC 是逐期排名相关的均值，edge 是前 20% 对同期全样本平均收益差的中位数，单位为百分点。defaultWorst 只含最早起点。offsets 中的 worstPeriod 是全部有效起点的最差时期，优先列出此反例。不同起点间存在重合。非完整模型，有幸存偏差。',
        }
      : null,
    forward: last
      ? {
          ...last.byMode[mode],
          day: last.day,
          start: last.start,
          end: last.end,
          method: '实时留存的近一年评分，不含页面筛选与行业轮选。一次记录不支持外推。',
        }
      : null,
  }
}
export function Scorecard({
  rows,
  audit,
  book,
  scope,
  mode,
  context,
}: {
  rows: Name[]
  audit?: Audit
  book: Map<string, Stability>
  scope: string
  mode: string
  context: string
}) {
  const { inspect, ask } = useApp()
  const [active, set] = useState(false)
  const styles = stylesFor(scope)
  const history = audit?.history,
    test = history?.styles[mode]
  const snap = audit?.snapshot
  const shifts = test?.robustness
  const last = snap?.cohorts.at(-1)
  const latest = last?.byMode[mode]
  if (!rows.length) return null
  const headline = test?.all.n
    ? test.all.n + ' 期价格检验 · ' + (shifts?.verdict || test.note)
    : styles.length + ' 种评分方式'
  const table = (items: Sample[]) => (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              '记录日期',
              '起算收盘',
              '截止收盘',
              '有效数 / 原样本',
              '排名相关',
              '前组',
              '全样本',
              '前组超额',
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items
            .slice()
            .reverse()
            .map((x) => (
              <tr key={x.date}>
                <td>{x.date}</td>
                <td>{x.start}</td>
                <td>{x.end}</td>
                <td>
                  {x.paired} / {x.n}
                </td>
                <td>{fmt(x.ic, 3)}</td>
                <td>{pct(x.top)}</td>
                <td>{pct(x.mean)}</td>
                <td>{pp(x.edge)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  )
  return (
    <section className="panel scoreCard">
      <button className="scoreOpen" aria-expanded={active} onClick={() => set(!active)}>
        <ChartNoAxesCombined size={18} />
        <b>评分检验</b>
        <span>{headline}</span>
        <ChevronDown size={16} />
      </button>
      {active && (
        <div className="scoreContent">
          <div className="scoreTitle">
            <h3>更换评分方式后，排名还能保持吗？</h3>
            <Button
              onClick={() =>
                ask(
                  '复核当前候选的排名稳定性，列出高分最依赖的因素、反例和下一项核验条件。区分历史价格检验和实际跟踪。有价格检验时，优先报告所有可用起点中的最差区间与差值，注明起点变化。',
                  context,
                )
              }
            >
              <Sparkles />
              AI 复核榜单
            </Button>
          </div>
          <p className="fine">
            对当前前五名，用全部 {book.size}{' '}
            个有效标的重排名次。数字越小越靠前，分数相同时取平均名次。行业轮选和页面筛选不会改动原始名次。
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>标的</th>
                  {styles.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                  <th>进入前 20%</th>
                  <th>当前观察</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 5).map((r) => {
                  const info = book.get(r.symbol)
                  if (!info) return null
                  return (
                    <tr key={r.symbol}>
                      <td>
                        <button className="more" onClick={() => inspect(r.symbol)}>
                          {r.name}
                        </button>
                      </td>
                      {styles.map((s) => (
                        <td key={s}>
                          <span className={info.ranks[s] <= book.size * 0.2 ? 'rankGood' : ''}>
                            {info.ranks[s]}
                          </span>
                        </td>
                      ))}
                      <td>
                        {info.top} / {styles.length} 次
                      </td>
                      <td>{r.action || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <h3>实际跟踪 · 近一年{mode}评分</h3>
          {snap ? (
            <>
              <p>
                {snap.warning ||
                  (snap.day
                    ? '保存于 ' +
                      snap.day +
                      ' · ' +
                      snap.count +
                      ' 个标的 · 已观察 ' +
                      snap.observed +
                      ' / 20 个间隔'
                    : '有效覆盖不足，等待下一批数据')}
                。{latest ? '最近一期前组超额 ' + pp(latest.edge) + '。' : '还没有到期结果。'}
              </p>
              <p className="fine">
                每期在榜单扫描完成后固定分数，按建立日之后首个共同收盘或净值起算，满 20
                个观察间隔再记录。未重新扫描时，进度会停留在上次更新。包含当时可得的评分因子，不含页面筛选和行业轮选。
              </p>
              {!!snap.cohorts.length &&
                table(
                  snap.cohorts.map((x) => ({
                    date: x.day,
                    start: x.start,
                    end: x.end,
                    ...x.byMode[mode],
                  })),
                )}
            </>
          ) : (
            <p className="fine">请完成一次新扫描，开始记录当时可见的完整分数。</p>
          )}
          {test && history && test.rows.length > 0 ? (
            <>
              <div className="scoreTitle">
                <h3>历史价格检验 · {mode}权重</h3>
                <Button
                  onClick={() =>
                    csv(mode + '-价格排名检验-' + history.to, [
                      [
                        '信号日',
                        '起算日',
                        '截止日',
                        '样本数',
                        '有效数',
                        '前组原数',
                        '前组有效数',
                        'Spearman IC',
                        '前组平均(%)',
                        '后组平均(%)',
                        '全样本平均(%)',
                        '前组超额(百分点)',
                        '前后组差(百分点)',
                      ],
                      ...test.rows.map((x) => [
                        x.date,
                        x.start,
                        x.end,
                        x.n,
                        x.paired,
                        x.topN,
                        x.topPaired,
                        x.ic,
                        x.top,
                        x.bottom,
                        x.mean,
                        x.edge,
                        x.spread,
                      ]),
                    ])
                  }
                >
                  <Download />
                  导出检验
                </Button>
              </div>
              <p className="fine">
                {history.from} 至 {history.to} · 使用现有股票池，过去 63
                个间隔只计算五项价格指标，按当前风格的价格权重重排，次日收盘起算 20
                日。未使用今天的财报、估值或行业分类回填历史。存在幸存偏差，未扣费用。
              </p>
              <div className="periodCards">
                <div>
                  排名相关均值<strong>{fmt(test.all.meanIC, 3)}</strong>
                  <small>
                    {test.all.positive} / {test.all.n} 期为正
                  </small>
                </div>
                <div>
                  前组超额中位数<strong>{pp(test.all.edge)}</strong>
                  <small>
                    {test.all.beat} / {test.all.edgeN} 期领先
                  </small>
                </div>
                <div>
                  前后分段相关均值
                  <strong>
                    {fmt(test.early.meanIC, 3)} → {fmt(test.recent.meanIC, 3)}
                  </strong>
                  <small>{test.note}</small>
                </div>
              </div>
              {test.all.edgeN > 0 && <p>最早起点 · {worstText(worstPeriod(test.rows))}</p>}
              {shifts?.range && (
                <div className="shiftAudit">
                  <b>改变检验起点 · {shifts.verdict}</b>
                  <p>
                    从最早可用日依次错开 0 至 20 个观察日。有 {shifts.positive} / {shifts.schedules}{' '}
                    种起点的平均排名相关为正，中位数 {fmt(shifts.medianIC, 3)}，范围{' '}
                    {fmt(shifts.range[0], 3)} 至 {fmt(shifts.range[1], 3)}。
                    {shifts.edgeRange
                      ? '前组超额中位数范围 ' +
                        pp(shifts.edgeRange[0]) +
                        ' 至 ' +
                        pp(shifts.edgeRange[1]) +
                        '。'
                      : ''}
                  </p>
                  {shifts.worstPeriod && (
                    <p>
                      <strong>所有有效起点中的最差一期</strong> · 起点偏移 {shifts.worstOffset}{' '}
                      个观察日。{worstText(shifts.worstPeriod)}
                    </p>
                  )}
                  <div className="offsetGraph" aria-label="各起点平均排名相关">
                    {test.shifts?.map((v) => (
                      <div key={v.offset} title={'偏移 ' + v.offset + ' · ' + fmt(v.meanIC, 4)}>
                        <i
                          style={{
                            [v.meanIC! < 0 ? 'top' : 'bottom']: '50%',
                            background: v.meanIC! < 0 ? 'var(--grayline)' : 'var(--blue)',
                            height:
                              (Math.abs(v.meanIC!) / Math.max(0.001, ...shifts.range!.map(Math.abs))) *
                                48 +
                              '%',
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <small>
                    上方三项与逐期明细采用最早起点。各起点之间的样本有重合，不能累加成独立期数。
                    {history.sources
                      ? '日线来源 · ' +
                        Object.entries(history.sources)
                          .map(([s, n]) => s + ' ' + n + ' 只')
                          .join('，')
                      : ''}
                  </small>
                </div>
              )}
              <div className="factorValues">
                {history.factors.map((x) => (
                  <span key={x.name}>
                    {x.name}
                    <b>{fmt(x.meanIC, 3)}</b>
                  </span>
                ))}
              </div>
              <p className="fine">
                排名相关指同一期分数与未来收益的 Spearman
                相关系数，上方五项为单因子的均值。前组为原评分前
                20%，超额为其平均收益减同期全样本平均收益。先定组后查结果，有效比例低于 70%
                留空。前后段按约 2∶1 切分，跳过 {history.skipped} 期。不能据此判断完整评分有效。
              </p>
              <details>
                <summary>逐期查看 · {test.rows.length} 期</summary>
                {table(test.rows)}
              </details>
            </>
          ) : (
            <p className="fine">
              {scope === 'cn' || scope === 'us' || scope === 'hk'
                ? '历史价格检验需要新扫描与足够的对齐数据。'
                : '基金池按近期业绩预筛，使用这个名单回测过去会高估效果，仅从当前开始跟踪。'}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
