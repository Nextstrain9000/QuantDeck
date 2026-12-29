import { useState } from 'react'
import { Download, Search } from 'lucide-react'
import { plans } from '../shared/waiting.mjs'
import { Button, useApp } from './ui'
import { fmt, csv } from './data'
import { pc, gain, points, spans, type Span } from './labData'
import type { EvidenceRule } from './decisionData'

type Readout = {
  months: number
  from: string
  to: string
  pairs: number
  skipped: number
  span: number
  now: number
  fixed: number
  wait: number
  difference: number
  gross: number
  againstFixed: number
  days: number
  reached: number
  blocked: number
  missed: number
  avoided: number
  winMonths: number
  ci: number[] | null
  passed: boolean
  attribution: Record<string, number>
}
type Month = {
  date: string
  start: string
  end: string
  n: number
  now: number
  fixed: number
} & Record<
  EvidenceRule,
  {
    mean: number
    difference: number
    triggered: number
    missed: number
    avoided: number
    blocked: number
  }
>
export type WaitingReport = { protocol: { id: string; testFrom: string }; periods: Month[] } & Record<
  EvidenceRule,
  Record<Span, Readout>
>
export function WaitingTest({ data }: { data: WaitingReport }) {
  const [mode, choose] = useState<EvidenceRule>('entry'),
    [span, select] = useState<Span>('check')
  const { open } = useApp()
  const s = data[mode][span],
    test = data.entry.check
  const rows = data.periods.filter((x) => x.start >= s.from && x.end <= s.to)
  const worst = [...rows].sort((a, b) => a[mode].difference - b[mode].difference)[0]
  const save = () =>
    csv(data.protocol.id + '-' + mode + '-' + span, [
      [
        '决策日',
        '起始',
        '共同终点',
        '样本',
        '下一收盘%',
        '等五天%',
        '等确认%',
        '差值百分点',
        '触发数',
        '未成交',
        '错过上涨',
        '避开下跌',
      ],
      ...rows.map((m) => [
        m.date,
        m.start,
        m.end,
        m.n,
        m.now * 100,
        m.fixed * 100,
        m[mode].mean * 100,
        m[mode].difference * 100,
        m[mode].triggered,
        m[mode].blocked,
        m[mode].missed,
        m[mode].avoided,
      ]),
    ])
  return (
    <div className="labWait">
      <div className="labBetween">
        <div>
          <h3>选好股票后，要等信号吗？</h3>
          <p>当期沪深 300 成分 · 统一截止日 · {data.protocol.id}</p>
        </div>
        <div className="labButtons">
          <Button onClick={save}>
            <Download />
            导出逐月对照
          </Button>
          <Button onClick={() => open({ type: 'search' })}>
            <Search />
            查看个股或基金
          </Button>
        </div>
      </div>
      <div className="labNotice">
        主检验为站回均线。
        {test.passed
          ? '留后段满足历史检验条件，仍需要未来数据。'
          : '没有证据支持将等待作为通用入场建议。'}
        回撤企稳仅作对照。个股和基金可在详情中单独复核。
      </div>
      <div className="labBetween waitPicker">
        <div className="labSwitch">
          {(['entry', 'add'] as const).map((k) => (
            <button key={k} aria-pressed={k === mode} onClick={() => choose(k)}>
              {plans[k]}
            </button>
          ))}
        </div>
        <div className="labSwitch">
          {spans.map((t) => (
            <button key={t.key} aria-pressed={span === t.key} onClick={() => select(t.key)}>
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <p>
        {s.from} 至 {s.to} · {s.months} 个独立月度批次 · {s.pairs.toLocaleString()} 组对照，另有{' '}
        {s.skipped} 组缺少可用历史
      </p>
      <div className="labMetrics">
        <div>
          <small>直接观察</small>
          <b>{gain(s.now)}</b>
        </div>
        <div>
          <small>固定等五天</small>
          <b>{gain(s.fixed)}</b>
        </div>
        <div>
          <small>等待确认</small>
          <b>{gain(s.wait)}</b>
        </div>
        <div>
          <small>等待减直接</small>
          <b>{points(s.difference)}</b>
        </div>
      </div>
      <p>
        均为每批平均回报，不是累计收益。
        {s.ci
          ? '平均差的 95% 区间为 ' + fmt(s.ci[0] * 100) + ' 至 ' + fmt(s.ci[1] * 100) + ' 个百分点。'
          : ''}
        等待在 {s.winMonths} / {s.months} 个月胜出，零费用时平均差为 {points(s.gross)}。
      </p>
      <div className="waitDetails">
        <div>
          <h3>差距从哪里来？</h3>
          {(
            [
              ['entered', '等到信号后改变起点'],
              ['notReached', '一直没等到信号'],
              ['blocked', '任一组未成交'],
            ] as const
          ).map(([k, n]) => (
            <p key={k} className="labBetween">
              <span>{n}</span>
              <b>{points(s.attribution[k])}</b>
            </p>
          ))}
          <p>按月内等权后再按月平均。三项合计等于等待减直接，显示值有四舍五入。</p>
        </div>
        <div>
          <h3>等待的代价</h3>
          <p>
            只触发了 {s.reached} 组（{pc(s.reached / s.pairs)}），其中 {s.blocked}{' '}
            组未成交。未触发时，错过 {s.missed} 次上涨，避开 {s.avoided} 次下跌。
          </p>
          <p>
            每批平均暴露 {fmt(s.days, 1)} 天，完整跨度 {fmt(s.span, 1)}{' '}
            天。现金时间更长，不能把差异全部归功于择时。
          </p>
        </div>
      </div>
      <div className="labDecision">
        <b>最不利于等待的反例</b>
        <p>
          {worst.start} 至 {worst.end}，直接观察 {gain(worst.now)}，等待 {gain(worst[mode].mean)}，相差{' '}
          {points(worst[mode].difference)}。
        </p>
      </div>
      <p className="labHint">
        从月末当日至后续 10
        个交易日寻找首次确认，按下一交易日收盘计入。未触发按零。仅检验价格形态，未回填今天的财报。各批次独立重置，单边买入按
        15 个基点，期末按市值。区间以月为单位，用长度 3 的连续块重采样 4,000 次。
      </p>
    </div>
  )
}
