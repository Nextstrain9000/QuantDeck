import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, Download, Search, Sparkles } from 'lucide-react'
import { changeBrief, explainStatus } from '../shared/lab/change-brief.mjs'
import { Button, useApp } from './ui'
import { api, err, fmt, signed } from './data'
import { type Lab, gain } from './labData'

type Point = {
  rank: number | null
  score: number | null
  selected: boolean
  group?: string
  state: string
  cutoff: number | null
  profitability: number | null
  conversion: number | null
  pe: number | null
  momentum: number | null
  downside: number | null
}
type Crossed = { rank: number; score: number; selected: boolean }
const modes = { entered: '新入选', exited: '移出', kept: '继续入选', other: '其余成分' }
type Move = {
  name: string
  symbol: string
  status: keyof typeof modes
  before: Point | null
  after: Point | null
  delta?: number
  reason?: string
  factors?: { key: string; label: string; points: number }[]
  split?: { ownOnly: Crossed; peersOnly: Crossed; own: number; peers: number }
}
type History = {
  state: 'same' | 'changed' | 'inputs' | 'incomplete'
  months: number
  waits: number
  sharedRows: number
  sharedSignals: number
  changedRows: number
  rankingChanges: number
  listChanges: number
  performanceChanges: number
  waitChanges: number
  fields: Record<string, number>
  maxFitChange: number
  missingDates: string[]
  added: string[]
  changed: {
    date: string
    signals: string[]
    list: string[]
    ranks: string[]
    outcomes: string[]
    waiting: boolean
    performance: boolean
    before: number
    after: number
  }[]
}
type ChangeReport = {
  id: string
  mode: 'month' | 'versions'
  from: { run: string }
  to: { run: string; verdict: string }
  before: string
  after: string
  fromCut: string
  toCut: string
  counts: Record<keyof typeof modes, number>
  history: History | null
  rows: Move[]
  sources: {
    state: string
    changes?: {
      symbol: string
      name: string
      closes: number
      maxClose: number
      example?: { date: string; before: number; after: number }
    }[]
    closes: number
    unmatched: number
  } | null
}
export type ChangeFocus = { name: string; symbol: string; run: string; material: string }
function download(result: ChangeReport) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download =
    'QuantDeck-换榜-' + result.before + '-' + result.after + '-' + result.to.run.slice(0, 8) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const status = {
  same: '共同历史结果一致',
  inputs: '历史指标有修订，原排名和名单未变',
  changed: '历史判断或核算发生变化',
  incomplete: '共同历史不完整',
}
function ComparisonHistory({ data }: { data: ChangeReport }) {
  const history = data.history,
    sources = data.sources
  if (!history)
    return <p>当前对照同一研究的上个月末与本期。保存两个不同版本后，可检查同一时点的历史修订。</p>
  const details = history.changed.filter(
    (x) => x.ranks.length || x.list.length || x.outcomes.length || x.waiting || x.performance,
  )
  const fitOnly = history.fields.fit && Object.keys(history.fields).length === 1
  return (
    <details
      className={'revisionStatus ' + history.state}
      open={history.state === 'changed' || history.state === 'incomplete'}
    >
      <summary>
        {status[history.state]} · {history.sharedSignals} 个共同信号日
      </summary>
      <p>
        共有 {history.sharedRows.toLocaleString('zh-CN')} 条证券记录可比。评分、名次、分组或资格变化{' '}
        {history.rankingChanges} 条，名单进出 {history.listChanges} 条。{history.months} 期已完成收益中有{' '}
        {history.performanceChanges} 期核算变化，{history.waits} 期入场对照中有 {history.waitChanges}{' '}
        期变化。
      </p>
      {history.changedRows > 0 && (
        <p>
          {fitOnly
            ? '联动相关系数变化 ' +
              history.changedRows.toLocaleString('zh-CN') +
              ' 处，最大绝对差 ' +
              fmt(history.maxFitChange, 7) +
              '。'
            : '有 ' + history.changedRows + ' 条输入或评分记录发生变化。'}
          分数变化和名单变更分别统计。
        </p>
      )}
      {!!history.added.length && <p>新增到期 {history.added.length} 期，不纳入修订统计。</p>}
      {!!history.missingDates.length && (
        <p>缺少旧批次 {history.missingDates.join('、')}，不可判定完整历史是否一致。</p>
      )}
      {details.slice(0, 6).map((d) => (
        <p key={d.date}>
          {d.date} · 名单进出 {d.list.length} 只，核算记录{d.performance ? '有变化' : '无变化'}，入场对照
          {d.waiting ? '有变化' : '无变化'}。{d.list.join('、')}
        </p>
      ))}
      {details.length > 6 && <p>其余差异请查看导出记录。</p>}
      {sources?.state === 'available' ? (
        <>
          <h4>两份原始行情归档</h4>
          <p>
            截止较早观察日，共有 {sources.closes} 个收盘值变化。另核对有效成交、日期与复权回报。
            {sources.unmatched > 0 && sources.unmatched + ' 条序列只能在一个版本找到。'}
          </p>
          {sources.changes?.slice(0, 6).map((x) => (
            <p key={x.symbol}>
              {x.name} · {x.symbol}　收盘差异 {x.closes} 次
              {x.example &&
                '，最大差 ' +
                  fmt(x.maxClose, 4) +
                  '，例如 ' +
                  x.example.date +
                  ' 由 ' +
                  x.example.before +
                  ' 变为 ' +
                  x.example.after}
              。
            </p>
          ))}
        </>
      ) : (
        <p>
          仅能比较已保存的研究结果。
          {sources?.state === 'unavailable'
            ? '原始行情校验未通过，请检查本机归档。'
            : '缺少两份完整原始行情，无法核对逐日源数据。'}
        </p>
      )}
    </details>
  )
}
const verdict = (r: Point | Crossed | null) =>
  r?.selected ? '入选' : r && 'state' in r ? r.state : r ? '未入选' : '非成分'
function Card({ row: r, report }: { row: Move; report: ChangeReport }) {
  const { inspect } = useApp()
  const { before: a, after: b, split } = r
  const compare: [string, Point | Crossed | null][] = [
    ['前期 · ' + report.before.slice(5), a],
    ...(split
      ? ([
          ['只更新本股', split.ownOnly],
          ['只更新其他成分', split.peersOnly],
        ] as [string, Crossed][])
      : []),
    ['本期 · ' + report.after.slice(5), b],
  ]
  return (
    <div className="moveCard">
      <div className="labBetween">
        <button className="moveTitle" onClick={() => inspect(r.symbol)}>
          <b>{r.name}</b> <span>{r.symbol}</span>
          <ArrowUpRight size={15} />
        </button>
        <span className="labTag">{modes[r.status]}</span>
      </div>
      {split && <p className="moveLead">{explainStatus(r)}</p>}
      <div className="moveMatrix">
        {compare.map(([text, x]) => (
          <div key={text}>
            <small>{text}</small>
            <b>
              {fmt(x?.score)} {x?.score != null && <span>分</span>}
            </b>
            <small>
              {x?.rank != null ? '第 ' + x.rank + ' 名 · ' : ''}
              {verdict(x)}
            </small>
          </div>
        ))}
      </div>
      {split ? (
        <div className="moveExplanation">
          <div>
            <h4>总分变化 {signed(r.delta, 3)} 分</h4>
            <div className="moveNumbers">
              <span>
                本股数据 <b>{signed(split.own, 3)}</b>
              </span>
              <span>
                其他成分 <b>{signed(split.peers, 3)}</b>
              </span>
            </div>
            <p>
              分别先换本股、先换其他成分，再把两种顺序下的影响取平均。名次同时受同组上限和入选线影响。
            </p>
          </div>
          <div>
            <h4>按因子拆解同一分差</h4>
            {r.factors?.map((f) => (
              <div className="moveBar" key={f.key}>
                <span>{f.label}</span>
                <i>
                  <em
                    data-minus={f.points < 0}
                    style={{
                      width:
                        Math.min(50, (Math.abs(f.points) / Math.abs(r.factors?.[0]?.points || 1)) * 50) +
                        '%',
                    }}
                  />
                </i>
                <b>{signed(f.points, 3)}</b>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p>
          {r.reason}。前期{verdict(a)}，本期{verdict(b)}。
        </p>
      )}
      <details className="moveInputs">
        <summary>原始指标、分组与入选线</summary>
        <p>
          估值日 {report.fromCut} 至 {report.toCut}
          。盈利能力、现金转化分别以市净率除以市盈率和市盈率除以市现率近似，金融地产的现金转化按中性计分。联动组只代表价格联动。
        </p>
        {[
          ['联动组', a?.group || '—', b?.group || '—'],
          ['入选线', fmt(a?.cutoff, 3), fmt(b?.cutoff, 3)],
          ['盈利能力', gain(a?.profitability), gain(b?.profitability)],
          ['现金转化', fmt(a?.conversion, 4), fmt(b?.conversion, 4)],
          ['市盈率', fmt(a?.pe), fmt(b?.pe)],
          ['中期动量', gain(a?.momentum), gain(b?.momentum)],
          ['下行风险', gain(a?.downside), gain(b?.downside)],
        ].map(([label, old, next]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{old}</b>
            <ArrowRight size={13} />
            <b>{next}</b>
          </div>
        ))}
      </details>
    </div>
  )
}

function choices(info: Lab) {
  const candidates = info.versions.filter(
    (v) =>
      v.run !== info.run && (v.asOf < info.asOf || (v.asOf === info.asOf && v.created < info.created)),
  )
  const reference = info.reference
  if (
    reference &&
    reference.run !== info.run &&
    reference.asOf < info.asOf &&
    !candidates.some((v) => v.run === reference.run)
  )
    candidates.push({ ...reference, created: '' })
  return candidates.sort((a, b) => b.asOf.localeCompare(a.asOf) || b.created.localeCompare(a.created))
}

export function LabChanges({
  info,
  onFocus,
}: {
  info: Lab
  onFocus: (f: ChangeFocus | undefined) => void
}) {
  const { ask } = useApp()
  const options = choices(info)
  const [from, choose] = useState(options[0]?.run || 'month')
  const [data, set] = useState<ChangeReport>()
  const [error, fail] = useState(''),
    [retry, bump] = useState(0)
  const [q, query] = useState(''),
    [active, pick] = useState(''),
    [mode, change] = useState<keyof typeof modes>('entered')
  useEffect(() => {
    let live = true
    set(undefined)
    fail('')
    onFocus(undefined)
    api<ChangeReport>('lab/changes?run=' + info.run + '&from=' + from)
      .then((x) => {
        if (!live) return
        if (x.to.run !== info.run || (from === 'month' ? x.mode !== 'month' : x.from.run !== from))
          throw Error('研究版本已变化，请重新读取')
        set(x)
        query('')
        pick('')
        change(x.counts.entered ? 'entered' : x.counts.exited ? 'exited' : 'kept')
      })
      .catch((e) => {
        if (live) fail(err(e))
      })
    return () => {
      live = false
    }
  }, [info.run, from, retry, onFocus])
  const needle = q.trim().toLowerCase()
  const list =
    data?.rows.filter((r) =>
      needle ? (r.symbol + r.name).toLowerCase().includes(needle) : r.status === mode,
    ) || []
  const row = list.find((r) => r.symbol === active) || list[0]
  useEffect(() => {
    if (!data || !row) {
      onFocus(undefined)
      return
    }
    const viewKey = data.from.run + '-' + data.to.run
    onFocus({
      run: data.to.run,
      symbol: row.symbol,
      name: row.name,
      material: JSON.stringify({ viewKey, lab: changeBrief(data, row.symbol) }),
    })
    return () => onFocus(undefined)
  }, [data, row, onFocus])
  return (
    <div className="labChanges">
      <div className="labBetween">
        <div>
          <h3>哪些股票进出名单</h3>
          <p>{data ? data.before + ' → ' + data.after + ' · ' : ''}历史评分对照</p>
        </div>
        <div className="labButtons">
          <select
            aria-label="选择换榜对照"
            value={from}
            onChange={(e) => {
              choose(e.target.value)
              set(undefined)
            }}
          >
            <option value="month">与上月末比较</option>
            {options.map((v) => (
              <option value={v.run} key={v.run}>
                {v.asOf} · {v.created ? '本机' : '内置'} {v.run.slice(0, 8)}
              </option>
            ))}
          </select>
          {data && (
            <Button onClick={() => download(data)}>
              <Download />
              导出对照
            </Button>
          )}
        </div>
      </div>
      {error ? (
        <div className="labNotice" role="alert">
          {error}
          <Button onClick={() => bump((x) => x + 1)}>重试</Button>
        </div>
      ) : !data ? (
        <div className="labEmpty" role="status">
          正在核对两个时点，分别重算本股与其余成分…
        </div>
      ) : (
        <>
          <ComparisonHistory data={data} />
          <div className="labPicker">
            <div className="labSwitch">
              {(Object.keys(modes) as (keyof typeof modes)[]).map((k) => (
                <button
                  key={k}
                  disabled={!data.counts[k]}
                  aria-pressed={!needle && mode === k}
                  onClick={() => {
                    change(k)
                    query('')
                    pick('')
                  }}
                >
                  {modes[k]} {data.counts[k]}
                </button>
              ))}
            </div>
            <label>
              <Search size={15} />
              <input
                type="search"
                placeholder="查名称或代码"
                aria-label="在两期成分中搜索"
                value={q}
                onChange={(e) => {
                  query(e.target.value)
                  pick('')
                }}
              />
            </label>
          </div>
          {row ? (
            <div className={list.length === 1 ? 'moveDetail single' : 'moveDetail'}>
              <div className="moveList" role="group" aria-label="换榜成分">
                {list.map((r) => (
                  <button
                    aria-pressed={row.symbol === r.symbol}
                    key={r.symbol}
                    onClick={() => pick(r.symbol)}
                  >
                    <span>
                      <b>{r.name}</b>
                      <small>{r.symbol}</small>
                    </span>
                    <span>
                      {r.before?.rank ?? '—'}
                      <ArrowRight size={12} />
                      {r.after?.rank ?? '—'}
                    </span>
                  </button>
                ))}
              </div>
              <Card row={row} report={data} />
            </div>
          ) : (
            <div className="labEmpty">这两个时点均未找到该成分，请更换名称或代码。</div>
          )}
          {row && (
            <div className="labBetween moveActions">
              <p>分数差用两种方法拆解，不能相加。其余成分也会改变本股的相对得分。</p>
              <Button
                onClick={() =>
                  ask(
                    changeQuestion(row.name, row.symbol),
                    JSON.stringify({
                      viewKey: data.from.run + '-' + data.to.run,
                      lab: changeBrief(data, row.symbol),
                    }),
                  )
                }
              >
                <Sparkles />
                解读{row.name}的变化
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
export function changeQuestion(name: string, symbol: string) {
  return (
    '解释' +
    name +
    '（' +
    symbol +
    '）的换榜原因。区分本股数据、其他成分和名额约束，说明哪一点需要进一步核实。'
  )
}
