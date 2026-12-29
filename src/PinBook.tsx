import { useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  Download,
  Crosshair,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { pinState, pinBrief, pinComplete } from '../shared/pin.mjs'
import { capExplanation } from '../shared/expectations.mjs'
import { plans } from '../shared/waiting.mjs'
import { ticker } from '../shared/symbol.mjs'
import { useApp, Button, Icon, Panel } from './ui'
import type { Pin } from './decisionData'
import { csv, pct, signed, stamp } from './data'
function exportPin(r: Pin) {
  csv('定点追踪-' + r.symbol + '-' + r.created, [
    [
      '标的',
      '代码',
      '创建',
      '期限',
      '条件',
      '上限',
      '初始观察日',
      '基线价格',
      '当前状态',
      '触发日',
      '发现日',
      '漏检次数',
    ],
    [
      r.name,
      r.symbol,
      r.created,
      r.window,
      plans[r.mode],
      r.limit,
      r.origin.date,
      r.origin.raw,
      pinState[r.status],
      r.hit?.date,
      r.hit?.seen,
      r.missedChecks,
    ],
    ['观察价假设', capExplanation(r.scenario)],
    ['依据', ...r.criteria],
    ['风险', ...r.origin.issues],
    [
      '原始资料',
      r.baseline.source,
      '滚动扣非',
      r.baseline.adjusted,
      '滚动经营现金流',
      r.baseline.operating,
    ],
    ['观察日', '检查时间', '事件', '内容'],
    ...[...r.changes].reverse().map((c) => [c.date, new Date(c.time).toISOString(), c.title, c.detail]),
    [
      '窗口',
      '截止日',
      '直接起始',
      '等待起始',
      '直接%',
      '等待%',
      '差值百分点',
      '直接最大回撤%',
      '等待最大回撤%',
      '记录不完整',
    ],
    ...r.results.map((z) => [
      z.h,
      z.end,
      z.immediate.start,
      z.waited.start,
      z.immediate.roi,
      z.waited.roi,
      z.difference,
      z.immediate.dd,
      z.waited.dd,
      z.partial ? '是' : '否',
    ]),
  ])
}
function RecordRow({ r }: { r: Pin }) {
  const { inspect, edit, ask } = useApp()
  const [confirm, request] = useState(false)
  const closed = pinComplete(r) || r.archived
  const frozen = ['expired', 'invalid', 'suspended'].includes(r.status)
  const last = r.latest
  const label = r.archived ? '已归档' : !r.enabled ? '已暂停' : pinState[r.status]
  const why =
    r.error ||
    (!r.enabled
      ? '检查已暂停，保留原始判断和追踪记录。'
      : frozen || r.hit
        ? r.changes.find((c) => !['暂停追踪', '恢复追踪'].includes(c.title))?.detail
        : last.next)
  return (
    <div className="pinRow">
      <div className="proofTop">
        <button className="pinName" onClick={() => inspect(r.symbol)}>
          {r.name} <small>{ticker(r.symbol)}</small>
          <ArrowRight size={14} />
        </button>
        <span className={'pinState ' + (r.enabled ? r.status : '')}>{label}</span>
      </div>
      <div className="pinSub">
        {plans[r.mode]} · {r.limit != null ? '上限 ' + r.limit + ' · ' : ''}
        {last.date} {last.unit} {last.raw} {r.currency}
      </div>
      <p>{why}</p>
      <div className="pinProgress">
        <progress aria-label="已观察次数" value={Math.min(r.window, r.observations)} max={r.window} />
        <small>
          {Math.min(r.window, r.observations)} / {r.window} 次{r.hit ? ' · 触发于 ' + r.hit.date : ''}
        </small>
      </div>
      <div className="proofTop">
        <small>
          {r.checked ? '检查于 ' + stamp(r.checked) : '等待下次检查'}
          {!closed && frozen ? ' · 仅继续复盘' : ''}
        </small>
        <div className="actions">
          <Icon
            label="分析追踪记录"
            onClick={() =>
              ask(
                '复核本轮定点追踪。区分锁定条件、已触发的事实、失效条件与尚未到期的窗口。',
                JSON.stringify({ target: r.symbol, name: r.name, point: pinBrief(r) }),
              )
            }
          >
            <Sparkles />
          </Icon>
          {!closed && (
            <Icon
              label={(r.enabled ? '暂停' : '恢复') + '定点追踪'}
              onClick={() => edit({ type: 'switch', list: 'pins', id: r.id, enabled: !r.enabled })}
            >
              {r.enabled ? <Pause /> : <Play />}
            </Icon>
          )}
          <Icon label="导出追踪记录" onClick={() => exportPin(r)}>
            <Download />
          </Icon>
          <Icon label="删除定点追踪" onClick={() => request(!confirm)}>
            <Trash2 />
          </Icon>
        </div>
      </div>
      {confirm && (
        <div className="pinDelete">
          将删除这轮记录和复盘结果。
          <button className="more" onClick={() => request(false)}>
            取消
          </button>
          <button className="more" onClick={() => edit({ type: 'remove', list: 'pins', id: r.id })}>
            确认删除
          </button>
        </div>
      )}
      <details className="proofMore">
        <summary>
          原始判断与后续结果 <ChevronDown size={14} />
        </summary>
        <p>
          {r.created} 启动，最晚 {r.expires} 结束观察。起点为 {r.origin.date} 的{r.origin.unit}{' '}
          {r.origin.raw}，{r.origin.label}。{r.origin.next}
        </p>
        {r.scenario && <p>{capExplanation(r.scenario)}</p>}
        {r.criteria.map((c) => (
          <small key={c}>{c}</small>
        ))}
        {r.origin.wait && <small>开启时的历史对照 · {r.origin.wait.verdict}</small>}
        <ol>
          {r.changes.map((x, k) => (
            <li key={k}>
              <b>{x.title}</b> · {x.date} <small>{x.detail}</small>
            </li>
          ))}
        </ol>
        <div className="proofTable">
          <table>
            <thead>
              <tr>
                <th>观察次数</th>
                <th>直接观察</th>
                <th>等到提醒</th>
                <th>差值</th>
              </tr>
            </thead>
            <tbody>
              {[5, 20, 60].map((h) => {
                const p = r.results.find((x) => x.h === h)
                return (
                  <tr key={h}>
                    <td>
                      {h} 次{p?.partial ? ' *' : ''}
                    </td>
                    {p ? (
                      <>
                        <td>{pct(p.immediate.roi)}</td>
                        <td>{p.waited.start ? pct(p.waited.roi) : '未入场 · 0%'}</td>
                        <td>{signed(p.difference)} 点</td>
                      </>
                    ) : (
                      <td colSpan={3}>{r.archived ? '归档前未完成' : '尚未到期'}</td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <small>
          直接观察从{r.start || '创建后首日'}起算，等待组从{r.waitStart || '实际提醒后首日'}
          起算。未触发按零，比较相同截止日的毛回报。仅复盘首次触发，后续失效不假设卖出。差值单位为百分点。
        </small>
        {(r.missedChecks > 0 || r.interrupted || r.results.some((x) => x.partial)) && (
          <small>* 有暂停、长中断或漏检 {r.missedChecks} 次，无法还原中断期间的判断。</small>
        )}
      </details>
    </div>
  )
}
export function PinBook() {
  const { db, open } = useApp()
  const records = db.pins || [],
    active = records.filter((x) => !x.archived),
    archived = records.filter((x) => x.archived)
  return (
    <Panel
      title="定点追踪"
      actions={
        <Button onClick={() => open({ type: 'search' })}>
          <Plus />
          选择标的
        </Button>
      }
    >
      <p className="fine">
        从标的详情锁定条件，按新收盘或披露净值检查。服务需要保持运行，离线时不会补发旧信号。
      </p>
      {!records.length && (
        <div className="pinEmpty">
          <Crosshair />
          <div>
            <b>等到什么变化再看？</b>
            <small>选择股票或基金，在「入场观察」中设置形态、上限和期限。</small>
          </div>
        </div>
      )}
      {active.map((p) => (
        <RecordRow key={p.id} r={p} />
      ))}
      {!!archived.length && (
        <details className="proofMore">
          <summary>
            已归档的追踪 · {archived.length} 轮<ChevronDown size={14} />
          </summary>
          {archived.map((p) => (
            <RecordRow key={p.id} r={p} />
          ))}
        </details>
      )}
    </Panel>
  )
}
