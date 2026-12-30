import type { Proposal } from './decisionData'
import { ManagerStudy, ValuationStudy, StrategyNote } from './DecisionDetail'
import { EntryPlan } from './EntryPlan'
import { PositionStudy } from './Positions'
import { conflict, proofLabel } from '../shared/proof.mjs'
import { noteText } from '../shared/notebook.mjs'
import { useState, useEffect, useRef } from 'react'
import {
  Calculator,
  Maximize2,
  X,
  ArrowUpRight,
  ChevronDown,
  FileCheck2,
  FileSearch,
  Download,
  ChartNoAxesCombined,
  Scale,
  Waypoints,
} from 'lucide-react'
import { fmt, pct, csv, color } from './data'
import type { Dossier } from './research/types'
import { readStudy, type Study, type Review } from './studyData'
import { testMove, nextScenarios } from '../shared/accounting.mjs'

const money = (v: number | null) =>
  v == null ? '—' : Math.abs(v) >= 1e8 ? fmt(v / 1e8) + ' 亿' : fmt(v / 1e4) + ' 万'
function points(v: number | null) {
  return v == null ? '—' : fmt(v) + ' 个百分点'
}
export function DossierStudy({ d }: { d: Dossier }) {
  const [proposal, apply] = useState<Proposal>()
  const anchor = useRef<HTMLDivElement>(null)
  const [study, set] = useState<Study>(),
    [failed, fail] = useState(false),
    [retry, reload] = useState(0)
  useEffect(() => {
    let active = true
    fail(false)
    readStudy(d)
      .then((s) => active && set(s))
      .catch(() => active && fail(true))
    return () => {
      active = false
    }
  }, [d, retry])
  if (failed)
    return (
      <button className="more" onClick={() => reload(retry + 1)}>
        未完成交叉核验，点击重试
      </button>
    )
  if (!study || study.symbol !== d.symbol || study.date !== d.timing.date)
    return <small>核对历史样本与原始资料…</small>
  return (
    <>
      <div ref={anchor} hidden={!d.anchor && !study.conditions}>
        <EntryPlan key={d.symbol + JSON.stringify(proposal)} d={d} study={study} proposal={proposal} />
      </div>
      <Evidence
        d={d}
        study={study}
        apply={(v) => {
          apply(v)
          requestAnimationFrame(() => anchor.current?.scrollIntoView({ block: 'center' }))
        }}
      />
    </>
  )
}
function KeyFigures({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <div className="studyFigures">
      {items.map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <b>{v}</b>
        </div>
      ))}
    </div>
  )
}
function Accounting({ d, study }: { d: Dossier; study: Study }) {
  const f = d.reports[0],
    b = d.bridge,
    doc = study.filing,
    check = doc?.check
  const m = d.team
  if (!b || !f)
    return m ? (
      <div className="qualNote">
        <strong>本届团队 · {m.current.team}</strong>
        <p>
          {m.start} 至 {m.end}，共 {m.n} 条净值。团队起始日为 {m.current.start}。
        </p>
        <KeyFigures
          items={[
            ['任期累计回报', pct(m.current.roi)],
            ['净值窗口夏普', fmt(m.sharpe)],
            ['净值窗口回撤', pct(m.dd)],
          ]}
        />
        {m.comparison.map((p) => (
          <p key={p.label}>
            {p.label}同类超额 {points(p.edge)}，排名 {p.rank} / {p.size}，截至 {p.date}。
          </p>
        ))}
        <p>合同业绩基准 · {d.fund?.benchmark || '未提供'}。回报与风险窗口的起始日可能不同。</p>
      </div>
    ) : null
  return (
    <div className="qualNote">
      <strong>利润与现金流 · {f.period}</strong>
      <div className="studyGrid">
        <b>口径</b>
        <b>本年累计</b>
        <b>单季</b>
        <b>滚动四季</b>
        {(['revenue', 'profit', 'adjusted', 'operating', 'free'] as const)
          .filter((k) => !f.bank || !['operating', 'free'].includes(k))
          .map((k) => (
            <div key={k}>
              <span>
                {
                  {
                    revenue: '营业收入',
                    profit: '归母净利',
                    adjusted: '扣非净利',
                    operating: '经营现金',
                    free: '自由现金*',
                  }[k]
                }
              </span>
              {[f[k], b.quarterly[k], b.ttm[k]].map((n, i) => (
                <span key={i} className={n != null && n < 0 ? 'down' : ''}>
                  {money(n)}
                </span>
              ))}
            </div>
          ))}
      </div>
      <small>
        单位为人民币元。单季按同年相邻累计数相减。滚动四季按上年全年加本期累计减上年同期计算。缺少可比数据时留空。
        {!f.bank ? ' *经营活动现金流净额减购建长期资产支出。' : ''}
      </small>
      {b.nextReport &&
        b.nextReport.adjustedQuarterForPositiveTTM != null &&
        !conflict(study) &&
        !f.stale && (
          <div className="breakeven">
            <strong>下一份报表 · {b.nextReport.period}</strong>
            <p>
              若无追溯调整，下一季度扣非净利润需高于 {money(b.nextReport.adjustedQuarterForPositiveTTM)}{' '}
              元，届时滚动四季扣非才能为正。
              {b.nextReport.priorYearQuarter != null
                ? '上年同季实际为 ' + money(b.nextReport.priorYearQuarter) + ' 元。'
                : ''}
            </p>
            <small>
              按已知三个季度之和反推，负数表示仍有缓冲。用于核对盈利恢复的难度，不预测下季利润。
            </small>
          </div>
        )}
      {b.nonRecurring != null && (
        <p>
          本期归母与扣非差额 {money(b.nonRecurring)} 元
          {b.nonRecurringShare != null ? '，占归母利润 ' + fmt(b.nonRecurringShare) + '%' : ''}。
        </p>
      )}
      {check?.debtRestructuring != null && (
        <p>
          公告第 {check.totalPage} 页单列债务重组损益 {money(check.debtRestructuring)}{' '}
          元，该项目与税后归母差额的口径不同。
        </p>
      )}
      {study.archive && (
        <details className="periodList">
          <summary>
            查看 {study.archive.series.length} 年同季财报 <ChevronDown size={14} />
          </summary>
          <p>
            在 {study.archive.profitPeriods} 个有数据的同期里，扣非盈利 {study.archive.profitable} 次。
            {study.archive.fcfPeriods
              ? '自由现金流为正 ' +
                study.archive.positiveFCF +
                ' 次（共 ' +
                study.archive.fcfPeriods +
                ' 期）。'
              : ''}
            此前同期 ROE 中位数{' '}
            {study.archive.typicalROE != null ? fmt(study.archive.typicalROE) + '%' : '未知'}。
          </p>
          <div className="windowScroll">
            <table>
              <thead>
                <tr>
                  <th>累计至</th>
                  <th>收入</th>
                  <th>归母</th>
                  <th>扣非</th>
                  <th>自由现金</th>
                  <th>ROE</th>
                </tr>
              </thead>
              <tbody>
                {study.archive.series.map((r) => (
                  <tr key={r.period}>
                    <td>{r.period}</td>
                    <td>{money(r.revenue)}</td>
                    <td>{money(r.profit)}</td>
                    <td>{money(r.adjusted)}</td>
                    <td>{money(r.free)}</td>
                    <td>{r.roe != null ? fmt(r.roe) + '%' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            来源为东方财富当前可见版本，可能含历史修订值。只用于回顾同一报告期，未回填到历史信号。
          </small>
        </details>
      )}
      {study.proof && <ProfitCheck proof={study.proof} />}
      {doc ? (
        <div className="docCard">
          <a href={doc.url + '#page=' + (check?.profitPage || 1)} target="_blank" rel="noreferrer">
            <FileCheck2 size={15} />
            {doc.title} · 巨潮资讯 <ArrowUpRight size={13} />
          </a>
          {check?.discrepancies?.length ? (
            check.discrepancies.map((item) => (
              <p key={item.field}>
                第 {check.profitPage} 页{item.field === 'profit' ? '归母' : '扣非'}净利润为{' '}
                {fmt(item.filing)} 元，与接口相差 {fmt(item.filing - item.feed)}{' '}
                元。表中沿用接口数据，请核对原文。
              </p>
            ))
          ) : (
            <small>
              {check
                ? '第 ' +
                  check.profitPage +
                  ' 页归母、扣非两项累计数与接口一致' +
                  (check.totalPage
                    ? '，第 ' + check.totalPage + ' 页非经常性损益合计与差额一致。'
                    : '。')
                : '已匹配公告，未能自动核对两项利润。'}
            </small>
          )}
        </div>
      ) : (
        <p>本次未取得匹配的公告原文。财报数据来自东方财富，披露日 {f.notice}。</p>
      )}
    </div>
  )
}
function useScenarios() {
  return {
    days: useState(20),
    cost: useState(0),
    kind: useState<'windows' | 'entry' | 'add'>('windows'),
    move: useState(0),
    growth: useState(0),
  }
}
type Scenarios = ReturnType<typeof useScenarios>
function HistoryStudy({
  review: r,
  symbol,
  state,
}: {
  review: Review
  symbol: string
  state: Scenarios
}) {
  const {
    days: [days, period],
    cost: [cost, adjust],
    kind: [kind, match],
  } = state
  const names = { windows: '相似走势', entry: '建仓形态', add: '补仓形态' }
  const title =
    kind === 'windows'
      ? r.label
      : kind === 'entry'
        ? '中期趋势向上，重新站上 20 日线，距高点回撤不足 4%'
        : '中期趋势向上，回撤 4% 至不足 12%，重回 20 日线且高于前一日及 3 日前'
  const w = r[kind].find((w) => w.h === days)!
  const a = w.all
  const rows = w.events
  const net = a.median == null ? null : a.median - cost / 100
  const exportWindows = () =>
    csv(symbol + '-' + names[kind] + '-' + days + '日', [
      [
        '标的',
        '价格来源',
        '匹配条件',
        '日期',
        '起算收盘日',
        '起算值',
        '结束收盘日',
        '结束值',
        '观察数',
        '回报%',
        '最大回撤%',
        '参考资产',
        '参考回报%',
        '超额百分点',
        '假设单次总成本基点',
        '扣费后%',
        '是否跨长缺口',
      ],
      ...rows.map((e) => [
        symbol,
        r.source,
        title,
        e.date,
        e.start,
        e.openClose,
        e.end,
        e.endClose,
        days,
        e.roi,
        e.dd,
        r.reference || '',
        e.benchmark,
        e.benchmark == null ? null : e.roi - e.benchmark,
        cost,
        e.roi - cost / 100,
        e.interrupted ? '是' : '否',
      ]),
    ])
  return (
    <>
      <div className="shapeChoice">
        {(['windows', 'entry', 'add'] as const).map((k) => (
          <button key={k} aria-pressed={k === kind} onClick={() => match(k)}>
            {names[k]}
          </button>
        ))}
      </div>
      <div className="periodRow">
        <strong>后续表现</strong>
        <div className="periodBtns">
          {r.windows.map((item) => (
            <button key={item.h} aria-pressed={days === item.h} onClick={() => period(item.h)}>
              {item.h} 日
            </button>
          ))}
        </div>
      </div>
      <p>{title}</p>
      <small>
        {r.source} · {r.first} 至 {r.last} · {r.n} 个观察日
      </small>
      <KeyFigures
        items={[
          ['不重叠样本', a.n + ' 组'],
          ['收益中位数', pct(a.median)],
          ['同期超额中位数', points(a.excess)],
        ]}
      />
      {a.n ? (
        <>
          <div className="sampleBars" aria-label="历史窗口收益分布">
            {rows.map((e) => (
              <span key={e.date} title={e.date + '　' + pct(e.roi)}>
                <i
                  className={e.roi >= 0 ? 'gain' : 'loss'}
                  style={{
                    height:
                      Math.max(
                        1,
                        (46 * Math.abs(e.roi)) / Math.max(1, ...rows.map((row) => Math.abs(row.roi))),
                      ) + '%',
                  }}
                />
              </span>
            ))}
          </div>
          <p>
            从早到晚每柱一组。{a.wins} 组收益为正（{fmt(a.positive, 1)}%），中间一半落在 {pct(a.p25)} 至{' '}
            {pct(a.p75)}，最差一组收益 {pct(a.worst)}。持有期间最深回撤 {pct(a.maxDrawdown)}。
          </p>
          <div className="splitStudy">
            <span>
              前段 {w.early.n} 组 · {pct(w.early.median)}
            </span>
            <span>
              后段 {w.later.n} 组 · {pct(w.later.median)}
            </span>
          </div>
          <p>
            以 {r.split} 为分界，{w.status}。同标的不筛选形态的 {w.base.n} 组收益中位数为{' '}
            {pct(w.base.median)}。
          </p>
          {a.paired > 0 && r.reference ? (
            <p>
              与 {r.reference} 同日起止的 {a.paired} 组中，{fmt(a.beat, 1)}% 跑赢。参考资产来自{' '}
              {r.benchmarkSource}，仅作市场对照。
            </p>
          ) : (
            <p>未取得适配的同期参照，无法计算相对表现。</p>
          )}
          <label className="slideRow">
            <span>单次总成本假设</span>
            <input
              type="range"
              min={0}
              max={200}
              step={5}
              value={cost}
              onChange={(e) => adjust(+e.target.value)}
            />
            <b>{fmt(cost / 100, 2)}%</b>
          </label>
          <small>按回报减固定百分点估算，调整后收益中位数为 {pct(net)}。其余统计均为成本前。</small>
          <details className="periodList">
            <summary>
              查看 {a.n} 个窗口 <ChevronDown size={14} />
            </summary>
            <button className="more" onClick={exportWindows}>
              <Download size={13} />
              导出全部 CSV
            </button>
            <div className="windowScroll">
              <table>
                <thead>
                  <tr>
                    <th>匹配日</th>
                    <th>次日收盘</th>
                    <th>结束日</th>
                    <th>收益</th>
                    <th>参照</th>
                    <th>回撤</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows].reverse().map((e) => (
                    <tr key={e.date}>
                      <td>
                        {e.date}
                        {e.interrupted ? ' *' : ''}
                      </td>
                      <td>{e.start}</td>
                      <td>{e.end}</td>
                      <td className={color(e.roi)}>{pct(e.roi)}</td>
                      <td>{pct(e.benchmark)}</td>
                      <td>{pct(e.dd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p>尚无满足上述形态且完整覆盖后续区间的独立窗口。</p>
      )}
      <small>
        只匹配当时已有的均线、趋势与回撤，次日收盘起算 {days}{' '}
        个观察日，按时间保留不重叠窗口。前后两段均未用于调参。历史财报、停牌期间可成交性及当时申赎限制未纳入。
        {a.interruptions ? '* 有 ' + a.interruptions + ' 组跨越 21 天以上行情缺口。' : ''}
        这项统计无法预测未来收益。
      </small>
      {r.risk && (
        <div className="qualNote">
          <strong>相对风险 · {r.reference}</strong>
          <p>
            {r.risk.start} 至 {r.risk.end} 的 {r.risk.n} 个共同区间，标的 {pct(r.risk.asset)}，参照{' '}
            {pct(r.risk.benchmark)}，相差 {points(r.risk.excess)}。
          </p>
          <KeyFigures
            items={[
              ['贝塔', fmt(r.risk.beta)],
              ['年化跟踪误差', fmt(r.risk.trackingError) + '%'],
              ['信息比率', fmt(r.risk.ir)],
            ]}
          />
          <p>
            参照下跌的 {r.risk.downDays} 个区间，平均相对收益为 {points(r.risk.downExcess)}
            。最大回撤分别为 {pct(r.risk.maxDD)} 和 {pct(r.risk.benchmarkDD)}。
          </p>
          {r.teamRisk && (
            <p>
              仅取本届团队覆盖的最近 {r.teamRisk.n} 个共同区间（{r.teamRisk.start} 起），相对收益{' '}
              {points(r.teamRisk.excess)}，不等于合同基准超额。
            </p>
          )}
        </div>
      )}
    </>
  )
}
function Scenario({ d, state, disputed }: { d: Dossier; state: Scenarios; disputed: boolean }) {
  const {
    move: [move, priceMove],
    growth: [growth, shift],
  } = state
  const levels = d.levels
  const v = d.valuation
  if (!levels) return <p>当前没有适用的均线情景。</p>
  const scenarios = nextScenarios(levels, d.timing.financeOK, disputed)
  const result = testMove(levels, move, d.timing.financeOK && !disputed)!
  return (
    <>
      <strong>下个观察日</strong>
      <p>
        假设其他资料不变，仅调整{d.fund ? '收益指数' : '复权收盘价'}
        。此处展示规则如何变化，实际行情仍须重新核对。
      </p>
      <label className="slideRow">
        <span>假设变动</span>
        <input
          type="range"
          min={-15}
          max={15}
          value={move}
          step="0.1"
          onChange={(e) => priceMove(+e.target.value)}
        />
        <b>{pct(move)}</b>
      </label>
      <KeyFigures
        items={[
          [d.fund ? '收益指数' : '假设收盘', fmt(result.value, 4)],
          ['新 20 日均线', fmt(result.line, 4)],
          ['均线趋势', result.trend ? '通过' : '未通过'],
        ]}
      />
      <div className="moveResult">
        <strong>{disputed ? '先核对公告差异' : result.result}</strong>
        <button className="more" onClick={() => priceMove(0)}>
          还原变动
        </button>
      </div>
      <p>
        下次收盘超过 {fmt(levels.next20.value, 4)} 才高于滚动 20 日均线，回撤达到 15% 的边界约为{' '}
        {fmt(levels.risk.value, 4)}。
      </p>
      {scenarios && <p className="breakeven">{scenarios.description}</p>}
      {v && !disputed && (
        <div className="qualNote">
          <strong>估值压力测试</strong>
          {v.hurdle != null && v.peer != null && v.multiple != null ? (
            <>
              <p>
                当前 {v.metric} 为 {fmt(v.multiple)} 倍，同行 {v.count} 家的中位数为 {fmt(v.peer)}{' '}
                倍。若估值回到该水平，维持现价对应的{v.basis}变动为 {pct(v.hurdle)}。
              </p>
              <label className="slideRow">
                <span>{v.basis}变动</span>
                <input
                  type="range"
                  min={-50}
                  max={100}
                  value={growth}
                  onChange={(e) => shift(+e.target.value)}
                />
                <b>{pct(growth)}</b>
              </label>
              <p>
                该假设对应的价格变动为 {pct((((1 + growth / 100) * v.peer) / v.multiple - 1) * 100)}
                。这只是倍数与每股指标相乘的敏感性分析，未计分红、稀释及税费。
              </p>
            </>
          ) : (
            <p>{v.note}</p>
          )}
        </div>
      )}
      <small>
        采用当日可见调整口径。边界为近似值，不含停牌、涨跌停、除权、流动性或个人持仓成本。基金收益指数并非实际申购净值。
      </small>
    </>
  )
}
export function Evidence({
  d,
  study,
  answer,
  apply,
}: {
  d: Dossier
  study: Study
  answer?: string
  apply?: (v: Proposal) => void
}) {
  const expanded = useRef<HTMLDialogElement>(null)
  const [full, toggle] = useState(false)
  useEffect(() => {
    const el = expanded.current
    if (!el) return
    if (full) el.showModal()
    return () => {
      if (el.open) el.close()
    }
  }, [full])
  function saveText() {
    const url = URL.createObjectURL(
      new Blob(['\ufeff' + noteText(d, study, answer)], { type: 'text/plain;charset=utf-8' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = d.symbol + '-' + study.date + '-研究记录.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const scenarios = useScenarios()
  const [tab, select] = useState('依据')
  const { review, outline: o } = study
  const proof = review?.windows[1]?.all
  const tabs = [
    ['依据', Scale],
    ...(study.lens
      ? ([['回报门槛', Calculator]] as const)
      : study.style
        ? ([['风格检验', Calculator]] as const)
        : []),
    ['历史验证', ChartNoAxesCombined],
    ['情景推演', Waypoints],
    ['原始资料', FileSearch],
  ] as const
  const content = (
    <div className="caseBody">
      <div className="caseTabs">
        {tabs.map(([title, Icon]) => (
          <button aria-pressed={title === tab} key={title} onClick={() => select(title)}>
            <Icon size={14} />
            {title}
          </button>
        ))}
      </div>
      <div className="noteActions">
        {!full && (
          <button className="more" onClick={() => toggle(true)}>
            <Maximize2 size={13} />
            专注阅读
          </button>
        )}
        <button className="more" onClick={saveText}>
          <Download size={13} />
          导出研究记录
        </button>
      </div>
      {tab === '回报门槛' && study.lens && (
        <ValuationStudy
          d={d}
          lens={study.lens}
          apply={
            apply
              ? (v) => {
                  toggle(false)
                  apply(v)
                }
              : undefined
          }
        />
      )}
      {tab === '风格检验' && study.style && <ManagerStudy d={d} style={study.style} />}
      {tab === '依据' && (
        <>
          {study.strategy && <StrategyNote s={study.strategy} />}
          {(
            [
              ['支持证据', o.supporting],
              ['反对证据', o.opposing],
              ['接下来核对', o.next],
              ['解读边界', o.caveats],
            ] as const
          ).map(([label, list]) =>
            list.length ? (
              <div key={label} className="argument">
                <strong>{label}</strong>
                <ul>
                  {list.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
        </>
      )}
      {tab === '历史验证' &&
        (review ? (
          <HistoryStudy review={review} symbol={d.symbol} state={scenarios} />
        ) : (
          <p>{d.fund?.cash ? '货币基金不套用股票趋势条件。' : '历史样本或对齐数据不足，暂无法验证。'}</p>
        ))}
      {tab === '情景推演' && <Scenario d={d} state={scenarios} disputed={conflict(study)} />}
      {tab === '原始资料' && (
        <>
          <p>
            {d.name} · {d.symbol}　{d.source} · {d.timing.date}
          </p>
          {d.timing.ma20 != null && (
            <p>
              本期{d.fund ? '收益指数' : '复权收盘'} {d.timing.price}，20 日线 {d.timing.ma20}，60 日线{' '}
              {d.timing.ma60}，距 60 日高点 {pct(d.timing.dd)}。
            </p>
          )}
          <Accounting d={d} study={study} />
          {study.positions ? (
            <PositionStudy p={study.positions} />
          ) : d.fund && !d.fund.cash ? (
            <small>未取得能核实的重仓股名单，不能判断集中度。</small>
          ) : null}
          {d.fund && (
            <a
              href={'https://fund.eastmoney.com/' + d.symbol.slice(1) + '.html'}
              target="_blank"
              rel="noreferrer"
            >
              天天基金档案 <ArrowUpRight size={13} />
            </a>
          )}
        </>
      )}
      {study.partial && <small>本次未能加载完整历史核验。请稍后重试。</small>}
    </div>
  )
  return (
    <details className="caseBook">
      <summary>
        <div>
          <b>{o.headline}</b>
          <small>
            {study.date} · {study.lens ? '回报门槛 · ' : study.style ? '风格检验 · ' : ''}
            {proof?.n
              ? '相似行情 ' + proof.n + ' 组 · 20 日中位数 ' + pct(proof.median)
              : '可查看判断依据与后续核验条件'}
          </small>
        </div>
        <span>
          研究卡 <ChevronDown size={14} />
        </span>
      </summary>
      {!full && content}
      {full && (
        <dialog
          ref={expanded}
          className="readEvidence"
          onCancel={() => toggle(false)}
          onClick={(e) => {
            if (e.target === expanded.current) toggle(false)
          }}
          aria-label="研究资料专注阅读"
        >
          <div>
            <header>
              <b>
                {d.name} · {d.symbol}
              </b>
              <button type="button" aria-label="关闭专注阅读" onClick={() => toggle(false)}>
                <X size={18} />
              </button>
            </header>
            {content}
          </div>
        </dialog>
      )}
    </details>
  )
}

function ProfitCheck({ proof }: { proof: NonNullable<Study['proof']> }) {
  return (
    <details
      className="periodList sourceProof"
      open={proof.state === 'disputed' || proof.state === 'later'}
    >
      <summary>
        <span>{proofLabel(proof)}</span>
        <ChevronDown size={14} />
      </summary>
      <small>
        {proof.rows.length === 1 ? '本年全年即近四季。' : '本期累计＋上年全年−上年同期。'}
        仅核验归母与扣非净利润，金额单位为元。
      </small>
      {proof.rows.map((r) => (
        <div className="sourcePart" key={r.period}>
          <div>
            <strong>
              {r.sign > 0 ? '＋' : '−'} {r.label} · {r.period}
            </strong>
            {r.url && (
              <a href={r.url + (r.page ? '#page=' + r.page : '')} target="_blank" rel="noreferrer">
                {r.page ? '第 ' + r.page + ' 页' : '公告原文'} <ArrowUpRight size={12} />
              </a>
            )}
          </div>
          {r.profit != null && (
            <div>
              <span>归母 {fmt(r.profit)}</span>
              <span>扣非 {fmt(r.adjusted)}</span>
            </div>
          )}
          <small>
            {r.date ? r.date + ' 披露 · ' : ''}
            {r.state === 'verified'
              ? '两项一致'
              : r.state === 'disputed'
                ? '数字有差异'
                : r.state === 'later'
                  ? '晚于行情观察日'
                  : '未核对，缺项不计作零'}
          </small>
          {r.differences.map((v) => (
            <small className="up" key={v.field}>
              接口{v.field === 'profit' ? '归母' : '扣非'} {fmt(v.feed)}，请检查修订口径。
            </small>
          ))}
        </div>
      ))}
      {proof.totals && (
        <div className="sourcePart sourceTotal">
          <strong>按公告复算</strong>
          <div>
            <span>归母 {fmt(proof.totals.profit)}</span>
            <span>扣非 {fmt(proof.totals.adjusted)}</span>
          </div>
        </div>
      )}
      <small>按原公告口径计算。历史数据若有追溯调整，请确认是否仍可比。</small>
    </details>
  )
}
