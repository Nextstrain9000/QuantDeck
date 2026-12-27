import { useState } from 'react'
import { ListFilter, Download } from 'lucide-react'
import { stats } from '../shared/engine.mjs'
import { api, fmt, pct, csv, err, type Fund } from './data'
import { Button, Empty, Field, Panel } from './ui'
type Conditions = { period: string; maxDD: number; minimum: number; open: boolean }
type Summary = {
  code: string
  name: string
  status: string
  last: string
  roi: number
  dd: number
  sharpe: number | null
  sortino: number | null
  flags: string[]
}
function evaluate(f: Fund, c: Conditions): Summary {
  const start = new Date(f.bars.at(-1)!.date + 'T00:00:00Z')
  start.setUTCDate(start.getUTCDate() - Number(c.period))
  const cutoff = start.toISOString().slice(0, 10)
  const previous = f.bars.filter((d) => d.date <= cutoff).at(-1)
  const list = f.bars.filter((d) => !previous || d.date >= previous.date)
  const m = stats(
    list.map((d) => d.price),
    0.02,
    f.cash ? 365 : 252,
  )
  const flags = []
  if (!previous || m.n < 2) flags.push('样本不足')
  if (c.open && !/^开放申购(?:\s|$)/.test(f.tags)) flags.push('申购状态需核实')
  if (m.n >= 2 && -m.dd > c.maxDD) flags.push('回撤超限')
  if (m.n >= 2 && m.roi < c.minimum) flags.push('回报低于筛选值')
  const last = list.at(-1)!.date
  if (Date.now() - Date.parse(last) > 10 * 86400000) flags.push('净值滞后')
  return {
    code: f.code,
    name: f.name,
    status: f.tags,
    last,
    roi: m.roi,
    dd: m.dd,
    sharpe: m.sharpe,
    sortino: m.sortino,
    flags,
  }
}
export function FundScreen({
  f,
  watch,
  lookup,
}: {
  f: Fund
  watch: string[]
  lookup: (s: string) => void
}) {
  const initial = [
    ...new Set([f.code, ...watch.filter((s) => s.startsWith('f')).map((s) => s.slice(1))]),
  ].slice(0, 10)
  const [codes, set] = useState(initial.join(' ')),
    [busy, working] = useState(false),
    [error, msg] = useState('')
  const [rows, show] = useState<Summary[]>([]),
    [applied, apply] = useState<Conditions>()
  async function run(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const ids = [...new Set(codes.trim().split(/[\s，,、；;]+/))]
    if (ids.some((id) => !/^\d{6}$/.test(id)) || ids.length > 10) {
      msg('请用空格分隔 1 至 10 个六位代码')
      return
    }
    const fd = new FormData(e.currentTarget)
    const c = {
      period: String(fd.get('period')),
      maxDD: Number(fd.get('dd')),
      minimum: Number(fd.get('minimum')),
      open: fd.has('open'),
    }
    working(true)
    msg('')
    apply(c)
    show([])
    const results = await Promise.allSettled(
      ids.map(async (id) => evaluate(await api<Fund>('fund/' + id), c)),
    )
    const table = results.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []))
    show(table.sort((a, b) => Number(!!a.flags.length) - Number(!!b.flags.length) || b.roi - a.roi))
    msg(
      results
        .flatMap((r, i) => (r.status === 'rejected' ? [ids[i] + ' ' + err(r.reason)] : []))
        .join(' · '),
    )
    working(false)
  }
  const names = [
    '基金',
    '条件检查',
    '代码',
    '净值日',
    '申赎状态',
    '区间回报 (%)',
    '最大回撤 (%)',
    '夏普比率',
    '索提诺比率',
  ]
  return (
    <Panel
      title="基金条件筛查"
      actions={
        !!rows.length && (
          <Button
            onClick={() =>
              csv('基金筛查', [
                names,
                ...rows.map((r) => [
                  r.name,
                  r.flags.join('、') || '符合条件',
                  r.code,
                  r.last,
                  r.status,
                  r.roi,
                  r.dd,
                  r.sharpe,
                  r.sortino,
                ]),
              ])
            }
          >
            <Download />
            导出 CSV
          </Button>
        )
      }
    >
      <form className="screenForm inside" onSubmit={run}>
        <Field title="基金代码 · 空格分隔，最多 10 只">
          <input
            value={codes}
            onChange={(e) => set(e.target.value)}
            placeholder="110022 000171 005827"
            required
          />
        </Field>
        <Field title="历史区间">
          <select name="period" defaultValue="365">
            <option value="90">近 90 日</option>
            <option value="180">近 180 日</option>
            <option value="365">近 365 日</option>
          </select>
        </Field>
        <Field title="回撤上限 (%)">
          <input name="dd" type="number" step=".1" min="0" max="100" required defaultValue="20" />
        </Field>
        <Field title="回报下限 (%)">
          <input name="minimum" type="number" step=".1" min="-100" required defaultValue="0" />
        </Field>
        <label>
          <input type="checkbox" name="open" defaultChecked /> 要求开放申购
        </label>
        <Button disabled={busy} className="primary">
          <ListFilter />
          运行筛查
        </Button>
      </form>
      {error && <p className="fine error">{error}</p>}
      {busy && <Empty busy>正在对比基金档案…</Empty>}
      {applied && !!rows.length && (
        <>
          <p className="fine">
            上次筛查 · 各自净值日往前 {applied.period} 日，最大回撤幅度 ≤ {applied.maxDD}%，回报 ≥{' '}
            {applied.minimum}%{applied.open ? '，且显示开放申购' : ''}。共{' '}
            {rows.filter((r) => !r.flags.length).length} 只符合条件。
          </p>
          <div className="scroll">
            <table className="screenTable">
              <thead>
                <tr>
                  {names.map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.code}>
                    <td>
                      <button
                        className="link"
                        onClick={() => {
                          lookup(r.code)
                          window.scrollTo(0, 0)
                        }}
                      >
                        {r.name}
                      </button>
                    </td>
                    <td>
                      <span className={r.flags.length ? 'flag' : 'pass'}>
                        {r.flags.join('、') || '符合条件'}
                      </span>
                    </td>
                    <td>{r.code}</td>
                    <td>{r.last}</td>
                    <td>{r.status}</td>
                    <td>{pct(r.roi)}</td>
                    <td>{pct(r.dd)}</td>
                    <td>{fmt(r.sharpe)}</td>
                    <td>{fmt(r.sortino)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="fine">
        初始阈值仅用于演示，可自行调整。筛查检查历史表现和平台申购状态，不判断未来收益或个人适当性。不同基金的最近净值日期可能不同。货币基金的日波动很小，按
        2% 假设年利率测得的风险比率可能出现极值，不宜与股票型基金直接比较。
      </p>
    </Panel>
  )
}
