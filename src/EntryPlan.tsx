import { useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleDashed,
  CircleAlert,
  Crosshair,
  Download,
  Sparkles,
} from 'lucide-react'
import { capExplanation } from '../shared/expectations.mjs'
import { entryDecision, supported } from '../shared/entry-window.mjs'
import { plans } from '../shared/waiting.mjs'
import { pinState, pinWindows } from '../shared/pin.mjs'
import { Button, useApp } from './ui'
import type { Study } from './studyData'
import type { Dossier } from './Insights'
import type { PinView, EvidenceRule, Paired, Proposal } from './decisionData'
import { pct, signed, csv } from './data'
import './decision.css'

export const percent = (x: number | null) => (x == null ? '—' : pct(Math.abs(x) < 0.00005 ? 0 : x * 100))
export const spread = (x: number | null) =>
  x == null ? '—' : signed(Math.abs(x) < 0.00005 ? 0 : x * 100) + ' 个百分点'
export function ProofStats({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <div className="proofStats">
      {items.map(([label, value]) => (
        <div key={label}>
          <small>{label}</small>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}
function comparisons(data: Paired, key: EvidenceRule, symbol: string) {
  csv(symbol + '-等待对照-' + data.asOf, [
    [
      '信号日',
      '共同截止日',
      '直接观察起点',
      '直接毛收益%',
      '固定等五次%',
      '等到确认后起点',
      '多等次数',
      '等待毛收益%',
      '相差百分点',
      '直接最大回撤%',
      '等待最大回撤%',
      '存在长中断',
    ],
    ...data.samples.map((r) => [
      r.date,
      r.end,
      r.now.start,
      100 * r.now.gain,
      100 * r.fixed.gain,
      r[key].start || '未触发',
      r[key].delay,
      100 * r[key].gain,
      100 * (r[key].gain - r.now.gain),
      100 * r.now.dd,
      100 * r[key].dd,
      r.gap ? '是' : '否',
    ]),
  ])
}
function PairStudy({ data, mode, symbol }: { data: Paired; mode: EvidenceRule; symbol: string }) {
  const a = data[mode]
  if (!a.n) return <p>没有找到可完整对照的相似窗口，无法估计等待的得失。</p>
  const best = [...data.samples].sort((x, y) => x[mode].gain - x.now.gain - (y[mode].gain - y.now.gain))
  return (
    <div className="pairStudy">
      <div className="proofTop">
        <b>等确认有帮助吗？</b>
        <span>{a.label}</span>
      </div>
      <p>
        {data.match}。找到 {a.n} 组相似行情，其中 {a.hits} 组等到信号。未触发时错过 {a.missed}{' '}
        次上涨，避开 {a.avoided} 次下跌。
      </p>
      <ProofStats
        items={[
          ['直接观察', percent(a.now)],
          ['等五次', percent(a.fixed)],
          [plans[mode], percent(a.wait)],
        ]}
      />
      <p>
        与下一次直接观察相比，等待平均相差 <b>{spread(a.mean)}</b>。
        {a.ci
          ? '95% 区间为 ' + signed(a.ci[0] * 100) + ' 至 ' + spread(a.ci[1]) + '。'
          : '可用组数太少，暂不估计区间。'}
      </p>
      <details className="proofMore">
        <summary>
          看反例与检验方法 <ChevronDown size={13} />
        </summary>
        <p>
          差距最不利于等待的一组从 {best[0].date} 到 {best[0].end}，直接观察 {percent(best[0].now.gain)}
          ，{best[0][mode].start ? '等待至 ' + best[0][mode].start : '未触发'}，回报{' '}
          {percent(best[0][mode].gain)}。
        </p>
        <p>
          前段 {a.first.n} 组相差 {spread(a.first.mean)}，{data.split} 起后段 {a.later.n} 组相差{' '}
          {spread(a.later.mean)}。最深回撤分别为直接观察 {percent(a.nowDD)}、等待 {percent(a.waitDD)}。
        </p>
        <small>
          {data.id} · {data.from} 至 {data.asOf}。同标的窗口互不重叠。最多等 {data.window}{' '}
          次，信号出现后从下一次收盘或净值算起，统一在直接观察后第 {data.horizon}{' '}
          次结算。未触发计零。仅比较历史价格毛收益，不含上限、财报、申购、成本与成交限制。
          {a.interruptions > 0 ? '有 ' + a.interruptions + ' 组长时间中断。' : ''}
        </small>
        <button className="more" onClick={() => comparisons(data, mode, symbol)}>
          <Download size={14} />
          导出每一组对照
        </button>
      </details>
    </div>
  )
}
function Gates({ view }: { view: PinView }) {
  const labels: [string, boolean][] = [
    ['风险核对', !view.issues.length],
    ['中期趋势', view.trend],
    [view.rule, view.shape],
  ]
  if (view.limit != null) labels.push(['价格上限', view.atLimit])
  return (
    <div className="pinGates">
      {labels.map(([label, passed]) => (
        <span key={label} className={passed ? 'yes' : ''} title={passed ? '满足' : '待满足'}>
          {passed ? <Check /> : <CircleDashed />}
          {label}
        </span>
      ))}
    </div>
  )
}
export function EntryPlan({ d, study, proposal }: { d: Dossier; study: Study; proposal?: Proposal }) {
  const { db, edit, setPage, ask } = useApp()
  const existing = db.pins?.find((x) => x.symbol === d.symbol && !x.archived)
  const [mode, setMode] = useState<EvidenceRule>(existing?.mode || 'entry')
  const [duration, setDuration] = useState(existing?.window || 10)
  const [raw, change] = useState(
    proposal ? String(proposal.cap.limit) : existing?.limit == null ? '' : String(existing.limit),
  )
  const [expand, toggle] = useState(!!proposal),
    [busy, setBusy] = useState(false)
  const root = useRef<HTMLElement>(null)
  if (!supported(d)) return null
  const input = raw.trim()
  const limit = input ? Number(input) : null
  const invalid =
    !!input && (!/^\d{1,9}(?:\.\d{1,4})?$/.test(input) || !(Number(input) > 0 && Number(input) <= 1e8))
  const view = entryDecision(d, study, { mode, limit: invalid ? null : limit }) as PinView
  const w = view.window,
    waiting = study.review?.waiting
  const source = proposal && proposal.cap.limit === limit ? proposal : undefined
  const same =
    existing &&
    (!source ||
      (existing.scenario?.limit === source.cap.limit && existing.scenario?.date === source.cap.date)) &&
    existing.mode === mode &&
    existing.limit === limit &&
    existing.window === duration &&
    !['expired', 'invalid', 'suspended'].includes(existing.status)
  const submit = async () => {
    if (busy || invalid) return
    if (same) {
      setPage('alerts')
      return
    }
    setBusy(true)
    try {
      const ok = await edit(
        {
          type: 'pin',
          symbol: d.symbol,
          date: view.date,
          mode,
          window: duration,
          limit,
          assumptions: source?.conditions,
          renew: existing?.id,
        },
        '已锁定条件，新数据出现后复核',
      )
      if (ok) {
        toggle(false)
        root.current?.scrollIntoView({ block: 'center' })
      }
    } finally {
      setBusy(false)
    }
  }
  const priceLabel = d.fund ? '单位净值上限' : '收盘价上限'
  const askEntry = () =>
    ask(
      '研究这只' +
        (d.fund ? '基金' : '股票') +
        '何时适合重新评估入场。按「' +
        view.rule +
        '」核对当前阻碍、下一观察条件、失效条件和等待的历史代价。',
      JSON.stringify({
        target: d.symbol,
        name: d.name,
        entryOptions: { mode, limit, assumptions: source?.conditions },
      }),
    )
  const waitCheck = study.strategy?.waiting
  return (
    <section className="entryPlan" ref={root} aria-label="定点追踪">
      <div className="proofTop">
        <h3>
          <Crosshair size={16} />
          入场观察
        </h3>
        <button className="more pinLink" aria-expanded={expand} onClick={() => toggle(!expand)}>
          {expand ? '收起' : existing ? '查看追踪' : '定点追踪'}
          <ChevronDown size={14} />
        </button>
      </div>
      <div className="pinLead">
        <strong>{view.label}</strong>
        <span>
          {view.rule}
          {existing ? ' · ' + (!existing.enabled ? '已暂停' : pinState[existing.status]) : ''}
        </span>
      </div>
      <p>{view.next || view.issues[0]}</p>
      {!expand && (
        <button className="proofRead" onClick={() => toggle(true)}>
          <span>
            {waiting?.[mode].n
              ? '等确认还是直接观察？' + waiting[mode].n + ' 组历史对照'
              : '查看触发与失效条件'}
          </span>
          <ArrowRight size={14} />
        </button>
      )}
      {expand && (
        <>
          <div className="proofSwitch">
            {(['entry', 'add'] as const).map((k) => (
              <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>
                {plans[k]}
              </button>
            ))}
          </div>
          <small>
            {mode === 'entry'
              ? '中期向上，近期重新站上 20 日线，偏离不超过 6%，距 60 日高点回撤不足 4%。'
              : '中期向上，距 60 日高点回撤 4% 至不足 12%，站上 20 日线并高于前一日与三日前。'}
          </small>
          {view.state !== 'paused' && (
            <>
              <Gates view={view} />
              {view.issues.length > 1 && (
                <div className="pinRisk">
                  {view.issues.slice(1).map((x) => (
                    <p key={x}>{x}</p>
                  ))}
                </div>
              )}
              <div className="pinRules">
                <label>
                  {priceLabel} <small>选填</small>
                  <input
                    inputMode="decimal"
                    value={raw}
                    placeholder={d.fund ? '不限制净值' : '不限制价格'}
                    aria-invalid={invalid}
                    onChange={(e) => change(e.target.value)}
                  />
                </label>
                <label>
                  追踪期限
                  <select value={duration} onChange={(e) => setDuration(+e.target.value)}>
                    {pinWindows.map((n) => (
                      <option key={n} value={n}>
                        {n} 次新{d.fund ? '净值' : '收盘'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {source && <small>{capExplanation(source.cap)} 修改上限后改为手动追踪。</small>}
              {invalid ? (
                <small role="alert">请输入有效正数，最多四位小数。</small>
              ) : (
                <small>
                  {view.date} · {view.unit} {view.raw} {d.currency}。
                  {limit != null
                    ? '需同时满足上限、形态和风险条件。仅触价时单独提醒。'
                    : '未设上限，按形态与风险条件检查。'}
                </small>
              )}
              {w?.possible && view.state !== 'blocked' && !view.blockedByLimit && (
                <small>
                  区间下沿由“{w.driver}”决定，上沿要求{w.cap}。不预设下一次能成交。
                </small>
              )}
              {view.fail && (
                <p className="pinNote">
                  <CircleAlert size={15} />
                  {view.fail}
                </p>
              )}
              {!!view.notes.length && <small>{view.notes.join('。')}。</small>}
              <div className="actions wrap">
                <Button className="primary" disabled={busy || invalid} onClick={submit}>
                  <Crosshair />
                  {busy
                    ? '正在保存…'
                    : same
                      ? '管理定点追踪'
                      : existing
                        ? '归档并重新追踪'
                        : '开启定点追踪'}
                </Button>
                <Button disabled={invalid} onClick={askEntry}>
                  <Sparkles />
                  分析入场条件
                </Button>
              </div>
              <small>
                服务运行时每 15 分钟检查。首次只记录基线。超过 {duration * 3} 个自然日结束观察。
                {existing && !same ? '保存将结束上一轮并保留其历史。' : ''}
              </small>
            </>
          )}
          {waiting && <PairStudy data={waiting} mode={mode} symbol={d.symbol} />}
          {waitCheck && mode === 'entry' && (
            <p className="pinNote">
              沪深 300 同期成分 {waitCheck.months} 个月的历史对照中，等站回均线比直接观察平均每期相差{' '}
              {signed(waitCheck.meanPoints, 3)} 个百分点。
              {waitCheck.passed
                ? '历史检验通过，仍需独立核实。'
                : '没有通过检验，不能据此断定等待更好。'}
            </p>
          )}
        </>
      )}
    </section>
  )
}
