import { useState } from 'react'
import {
  ArrowUpRight,
  BellPlus,
  Download,
  Search,
  Sparkles,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { useApp, Button } from './ui'
import { color, fmt } from './data'
import { adviceGuard, rationale } from '../shared/lab/dossier.mjs'
import { pc, points, describe, gain, exportRows, type Lab, type Row, type Slice } from './labData'

const weights = { quality: 40, momentum: 30, value: 20, safety: 10 }
const labels = { quality: '质量', momentum: '动量', value: '价值', safety: '稳健' }
function Name({ row }: { row: Row }) {
  return (
    <span className="labName">
      <b>{row.name}</b>
      <small>{row.symbol.slice(2)}</small>
    </span>
  )
}
function Drivers({ row, info, slice }: { row: Row; info: Lab; slice: Slice }) {
  const { ask, inspect, edit, db, setPage } = useApp()
  const reason = rationale(row)
  const active = db.smart.some((m) => m.symbol === row.symbol)
  const historical = !!slice.stop
  const peer = slice.rows.find((x) => x.symbol === row.peer)
  const explanation = row.selected
    ? '按规则入选，目标权重 5%。'
    : row.block || row.veto
      ? describe(row) + '。'
      : row.limited
        ? '综合分进入前 20，同一风格已有 4 只。'
        : '同一截面有更多高分标的。'
  return (
    <div className="labDrivers">
      <div className="labBetween">
        <Name row={row} />
        <span className="labTag">{row.rank ? '第 ' + row.rank + ' 名' : describe(row)}</span>
      </div>
      <p>
        {explanation}
        {row.rank ? row.group + '联动组第 ' + row.styleRank + ' 名。' : ''}
      </p>
      {row.factors && (
        <div className="labMeters">
          {(Object.keys(weights) as Array<keyof typeof weights>).map((key) => {
            const value = row.factors![key]
            return (
              <div key={key}>
                <span>
                  {labels[key]} <small>×{weights[key]}%</small>
                </span>
                <i>
                  <span style={{ width: pc(value) }} />
                </i>
                <b>{fmt(value * weights[key], 1)}</b>
              </div>
            )
          })}
        </div>
      )}
      {row.factors && (
        <p>
          加权得分 <b>{fmt((row.score || 0) * 100, 2)}</b>。
          {reason.gain ? '最大的加分项是' + reason.gain.label + '。' : ''}
          {reason.drag ? '主要拖累是' + reason.drag.label + '。' : ''}
          {peer && peer.symbol !== row.symbol && reason.distance != null
            ? '与边界标的' + peer.name + '相差 ' + fmt(Math.abs(reason.distance) * 100) + ' 分。'
            : ''}
        </p>
      )}
      <div className="labPairs">
        <div>
          <small>市盈率 TTM</small>
          <b>{fmt(row.pe)}</b>
        </div>
        <div>
          <small>市净率</small>
          <b>{fmt(row.pb)}</b>
        </div>
        <div>
          <small>隐含盈利能力</small>
          <b>{pc(row.profitability)}</b>
        </div>
        <div>
          <small>现金转化近似值</small>
          <b>
            {row.cashNeutral ? '中性处理' : row.conversion != null ? fmt(row.conversion) + ' 倍' : '—'}
          </b>
        </div>
        <div>
          <small>跳过近月的动量</small>
          <b>{gain(row.momentum)}</b>
        </div>
        <div>
          <small>下行波动年化</small>
          <b>{pc(row.downside)}</b>
        </div>
      </div>
      <small>估值日 {slice.cut}。盈利能力 ≈ 市净率 ÷ 市盈率，和财报加权 ROE 口径不同。</small>
      <div className="labDecision">
        {historical ? (
          <>
            {slice.entry} 至 {slice.stop}，标的毛回报 {gain(row.outcome)}。
            {row.held != null
              ? '期初权重 ' + pc(row.held) + '，扣费前贡献 ' + points(row.contribution) + '。'
              : '期初未持有。'}
            {slice.blocked?.find((x) => x.symbol === row.symbol)?.why}
          </>
        ) : (
          adviceGuard(info.verdict, row, slice.preview, info.stale)
        )}
      </div>
      <div className="labButtons">
        <Button className="primary" onClick={() => inspect(row.symbol)}>
          看最新证据
          <ArrowUpRight />
        </Button>
        <Button
          onClick={() =>
            ask(
              '核对当前的财报、估值和风险。这个标的是否满足研究条件？什么变化会推翻判断？',
              JSON.stringify({ target: row.symbol, name: row.name }),
            )
          }
        >
          <Sparkles />问 AI
        </Button>
        <Button
          title={active ? '管理监测' : '监测最新数据'}
          aria-label={active ? '管理监测' : '监测最新数据'}
          onClick={() =>
            active
              ? setPage('alerts')
              : edit({ type: 'smart', symbol: row.symbol }, '已建立最新观察基线')
          }
        >
          <BellPlus />
        </Button>
      </div>
    </div>
  )
}
export function Candidates({ info, slice }: { info: Lab; slice: Slice }) {
  const [mode, setMode] = useState('入选'),
    [search, query] = useState(''),
    [selected, pick] = useState(''),
    [page, flip] = useState(0)
  const q = search.trim().toLowerCase()
  const list = slice.rows.filter((r) =>
    q
      ? (r.name + r.symbol + (r.group || '') + (r.industry || '')).toLowerCase().includes(q)
      : mode === '入选'
        ? r.selected
        : mode === '受限'
          ? r.limited || r.veto || r.block
          : mode === '错过的上涨'
            ? slice.missed.includes(r.symbol)
            : true,
  )
  if (mode === '错过的上涨' && !q) list.sort((a, b) => (b.outcome || 0) - (a.outcome || 0))
  const visible = list.slice(page * 10, page * 10 + 10)
  const active = visible.find((r) => r.symbol === selected) || visible[0]
  const pages = Math.ceil(list.length / 10)
  const modes = slice.stop ? ['入选', '错过的上涨', '受限', '全部'] : ['入选', '受限', '全部']
  return (
    <div className="labCandidates">
      <div className="labBetween">
        <div>
          <h3>
            {slice.date} · {slice.preview ? '盘后预览' : slice.stop ? '当时如何选择' : '最近月末信号'}
          </h3>
          <p>
            300 只成分中 {slice.quality.eligible} 只可评分，选出 {slice.quality.chosen} 只，覆盖{' '}
            {slice.quality.groups} 个风格组。
          </p>
        </div>
        <button className="more" onClick={() => exportRows(slice)}>
          <Download size={14} />
          导出全部依据
        </button>
      </div>
      <div className="labPicker">
        <div className="labSwitch">
          {modes.map((m) => (
            <button
              key={m}
              aria-pressed={mode === m && !q}
              onClick={() => {
                setMode(m)
                query('')
                pick('')
                flip(0)
              }}
            >
              {m}
            </button>
          ))}
        </div>
        <label>
          <Search size={15} />
          <input
            type="search"
            placeholder="在本期 300 只中查找"
            aria-label="在本期成分股中搜索"
            value={search}
            onChange={(e) => {
              query(e.target.value)
              flip(0)
              pick('')
            }}
          />
        </label>
      </div>
      {mode === '错过的上涨' && !q && (
        <p className="labNotice">
          按事后毛回报展示未入选中表现最好的五只，仅用于发现漏选原因。结果未参与当期选择。
        </p>
      )}
      {!active ? (
        <div className="labEmpty">该范围没有匹配结果</div>
      ) : (
        <div className="labCatalog">
          <div>
            <div className="labTableBox">
              <table className="labTable labPickTable">
                <thead>
                  <tr>
                    <th>标的</th>
                    <th>联动风格</th>
                    <th>得分</th>
                    <th>{slice.stop ? '随后回报' : '筛选结果'}</th>
                    <th aria-label="选择"></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr
                      key={r.symbol}
                      className={active.symbol === r.symbol ? 'picked' : ''}
                      onClick={(e) => {
                        pick(r.symbol)
                        const detail = e.currentTarget
                          .closest('.labCatalog')
                          ?.querySelector('.labDrivers')
                        if (innerWidth < 768)
                          requestAnimationFrame(() => detail?.scrollIntoView({ block: 'center' }))
                      }}
                    >
                      <td>
                        <button aria-pressed={active.symbol === r.symbol}>
                          <Name row={r} />
                        </button>
                      </td>
                      <td>{r.group || '—'}</td>
                      <td>{r.score != null ? fmt(r.score * 100, 1) : '—'}</td>
                      <td className={slice.stop ? color(r.outcome || 0) : ''}>
                        {slice.stop ? gain(r.outcome) : <span>{describe(r)}</span>}
                      </td>
                      <td>{active.symbol === r.symbol && <ArrowRight size={15} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="labPages">
              <small>共 {list.length} 只</small>
              <button aria-label="上一页标的" disabled={!page} onClick={() => flip(page - 1)}>
                <ChevronLeft size={15} />
              </button>
              {page + 1} / {pages}
              <button
                aria-label="下一页标的"
                disabled={page + 1 >= pages}
                onClick={() => flip(page + 1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
          <Drivers row={active} info={info} slice={slice} />
        </div>
      )}
      {slice.stop && (
        <p className="labHint">
          随后回报为下一期收盘到收盘的个股毛收益，起止日停牌时留空。组合费用与未成交单独核算。查看详情和监测使用最新资料。
        </p>
      )}
    </div>
  )
}
export function PeriodPicker({
  info,
  date,
  set,
}: {
  info: Lab
  date: string
  set: (s: string) => void
}) {
  const current = info.periods.find((p) => p.signalDate === date)
  const worst = info.check.checks.worst
  return (
    <div className="labPeriods">
      <div className="labBetween">
        <div>
          <h3>按月复盘</h3>
          <p>按信号日查找。每格是随后一个完整持有期相对等权的百分点差。</p>
        </div>
        <select aria-label="选择历史信号日" value={date} onChange={(e) => set(e.target.value)}>
          {[...info.periods].reverse().map((p) => (
            <option key={p.signalDate} value={p.signalDate}>
              {p.signalDate}
            </option>
          ))}
        </select>
      </div>
      <div className="labHeat">
        {[...new Set(info.periods.map((p) => p.signalDate.slice(0, 4)))].reverse().map((year) => (
          <div key={year}>
            <b>{year}</b>
            {Array.from({ length: 12 }, (_, j) => {
              const prefix = year + '-' + String(j + 1).padStart(2, '0')
              const p = info.periods.find((r) => r.signalDate.startsWith(prefix))
              if (!p) return <i key={j} />
              const v = p.gains.primary - p.gains.equal
              return (
                <button
                  key={j}
                  title={p.signalDate + ' ' + points(v)}
                  aria-label={p.signalDate + ' 相对等权 ' + points(v)}
                  aria-pressed={date === p.signalDate}
                  onClick={() => set(p.signalDate)}
                  style={{
                    background:
                      'color-mix(in srgb, var(' +
                      (v >= 0 ? '--up' : '--down') +
                      ') ' +
                      Math.min(58, 6 + Math.abs(v) * 600) +
                      '%,var(--card))',
                  }}
                >
                  {fmt(v * 100, 1)}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div className="labBetween">
        <small>1 月至 12 月 · 红色为跑赢，绿色为落后</small>
        <button className="more" onClick={() => set(worst)}>
          查看留后最差一期 <ArrowRight size={14} />
        </button>
      </div>
      {current && (
        <div className="labRecap">
          <div>
            <small>收益起止日</small>
            <strong>
              {current.start} — {current.stop}
            </strong>
          </div>
          <div>
            <small>策略 / 等权</small>
            <strong>
              {gain(current.gains.primary)} / {gain(current.gains.equal)}
            </strong>
          </div>
          <div>
            <small>单边换手</small>
            <strong>{pc(current.turnover)}</strong>
          </div>
          <div>
            <small>交易成本</small>
            <strong>{pc(current.cost, 3)}</strong>
          </div>
          <div>
            <small>未成交</small>
            <strong>{current.blocked} 笔</strong>
          </div>
        </div>
      )}
    </div>
  )
}
