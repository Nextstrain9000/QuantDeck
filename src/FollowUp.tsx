import { CalendarClock, ChevronDown, Download, Sparkles } from 'lucide-react'
import { fmt, pct, signed, csv, type Workspace } from './data'
import { useApp, Button } from './ui'

type Rule = Workspace['smart'][number]
const change = (v: number | null | undefined) => (v == null ? '—' : signed(v) + ' 个百分点')
const amount = (v: number | null | undefined) => (v == null ? '—' : fmt(v / 10000) + ' 万元')
export function FollowUp({ rule: r }: { rule: Rule }) {
  const { ask } = useApp()
  const b = r.review
  if (!b) return <small>有效行情就绪并启用监测后开始复盘。旧记录不回填。</small>
  const { origin: o, results } = b
  function exportRows() {
    if (!b) return
    csv(r.name + '-观察复盘-' + b.created, [
      [
        '标的',
        '名称',
        '建立日期',
        '当时数据日',
        '原判断',
        '当时依据',
        '报告期',
        '扣非净利润(元)',
        '经营现金流(元)',
        '同日基准',
        '起算日',
        '观察间隔',
        '截止日',
        '收益(%)',
        '最大回撤(%)',
        '基准收益(%)',
        '超额(百分点)',
        '超过21天的空档',
        '来源',
      ],
      ...results.map((x) => [
        r.symbol,
        r.name,
        b.created,
        o.date,
        o.label,
        o.reason,
        o.period,
        o.adjusted,
        o.operating,
        b.reference?.name,
        b.start,
        x.h,
        x.end,
        x.roi,
        x.dd,
        x.comparison,
        x.excess,
        x.elapsed ? '有' : '无',
        x.source,
      ]),
    ])
  }
  const items = [
    ['观察条件', o.label, r.snapshot?.label],
    ...(o.period
      ? [
          ['报告期', o.period, r.snapshot?.period],
          ['累计扣非', amount(o.adjusted), amount(r.snapshot?.adjusted)],
          ...(!o.bank ? [['经营现金流', amount(o.operating), amount(r.snapshot?.operating)]] : []),
        ]
      : []),
    ...(o.manager ? [['管理团队', o.manager, r.snapshot?.manager]] : []),
    [
      '中期趋势',
      o.trend == null ? '—' : o.trend ? '通过' : '未通过',
      r.snapshot?.trend == null ? '—' : r.snapshot.trend ? '通过' : '未通过',
    ],
    ['距 60 日高点', pct(o.dd), pct(r.snapshot?.dd)],
  ]
  return (
    <details className="followUp">
      <summary>
        <CalendarClock size={16} />
        观察复盘{' '}
        <span>
          {b.created} 建立 · {results.length}/3 期完成
        </span>
        <ChevronDown size={14} />
      </summary>
      <div className="followGrid">
        <div className="decisionTape">
          <div>
            <span>核对项目</span>
            <b>当时 · {o.date}</b>
            <b>最近 · {r.snapshot?.date || '待更新'}</b>
          </div>
          {items.map(([k, a, z]) => (
            <div key={k}>
              <span>{k}</span>
              <span>{a || '—'}</span>
              <span>{z || '—'}</span>
            </div>
          ))}
        </div>
        <div>
          <b>原始依据</b>
          <p>{o.reason}</p>
          {b.criteria.slice(0, 2).map((x) => (
            <p key={x}>{x}</p>
          ))}
          {b.changes.length > 0 && (
            <>
              <b>近期变化</b>
              {b.changes.slice(0, 4).map((c) => (
                <p key={c.at}>
                  {c.date} · {c.items.join(' / ')}
                </p>
              ))}
            </>
          )}
        </div>
      </div>
      <div className="periodCards">
        {[5, 20, 60].map((h) => {
          const x = results.find((x) => x.h === h)
          return (
            <div key={h}>
              <b>{h} 个观察日</b>
              {x ? (
                <>
                  <p>
                    {b.start} 至 {x.end}
                  </p>
                  <strong>回报 {pct(x.roi)}</strong>
                  <p>最大回撤 {pct(x.dd)}</p>
                  {b.reference && (
                    <p>
                      基准 {pct(x.comparison)} · 超额 {change(x.excess)}
                    </p>
                  )}
                  {x.elapsed && <p>含超过 21 天的空档</p>}
                </>
              ) : (
                <>
                  <p>{b.start ? '已累计 ' + b.observations + ' 个间隔' : '等待首个后续收盘或净值'}</p>
                  <progress aria-label={h + ' 日复盘进度'} value={Math.min(h, b.observations)} max={h} />
                </>
              )}
            </div>
          )
        })}
      </div>
      {b.warning && <p className="errorLine">{b.warning}</p>}
      <p className="fine">
        {b.start ? '从 ' + b.start : '从建立日之后首条有效收盘或净值'}{' '}
        起算，使用同一复权序列，未扣交易成本。
        {b.reference
          ? '用 ' + b.reference.name + ' 作参照，缺同日数据时留空。'
          : '缺少合适的参照，省略超额。'}
        单次观察不能检验策略有效性。删除监测也将移除本记录。
      </p>
      <div className="actions">
        <Button
          onClick={() =>
            ask(
              '对比追踪时保存的判断和现有证据，指出兑现、证伪和尚未到期的条件。严禁将事后资料写成当时已知。',
              JSON.stringify({ target: r.symbol, tracking: { ...b, changes: b.changes.slice(0, 4) } }),
            )
          }
        >
          <Sparkles />
          AI 复盘
        </Button>
        <Button disabled={!results.length} onClick={exportRows}>
          <Download />
          导出复盘
        </Button>
      </div>
    </details>
  )
}
