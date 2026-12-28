import { useState, useEffect } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { commonPositions } from '../shared/positions.mjs'
import { api, fmt, pct, signed } from './data'
import { Panel, useApp } from './ui'
export type Positions = {
  symbol: string
  date: string
  cover: number
  top3: number
  matched: boolean
  old: boolean
  stocks: { name: string; code: string; symbol: string; id: string; weight: number; sector: string }[]
  sectors: { name: string; weight: number }[]
  prior?: {
    date: string
    cover: number
    diff: number
    newNames: string[]
    absent: string[]
    changes: { id: string; delta: number | null }[]
  }
}
type Overlap = {
  a: string
  b: string
  date: string
  overlap: number
  old: boolean
  mutual: { name: string; code: string; weight: number; left: number; right: number }[]
}
export function PositionStudy({ p }: { p: Positions }) {
  const [shock, move] = useState(-10)
  const sector = p.sectors[0]
  return (
    <div className="qualNote">
      <strong>披露重仓 · {p.date}</strong>
      <p>
        前 {p.stocks.length} 只股票合计占基金净值 {fmt(p.cover)}%，其中前三只占 {fmt(p.top3)}%。
        {p.prior ? '较 ' + p.prior.date + ' 的前十合计变化 ' + signed(p.prior.diff) + ' 个百分点。' : ''}
      </p>
      {p.old && <p>这份持仓已超过 180 天，仅供历史研究。</p>}
      {p.prior?.newNames.length ? (
        <p>
          新进前十 · {p.prior.newNames.join('、')}。退出前十 · {p.prior.absent.join('、')}
          。进出名单不一定由主动买卖造成。
        </p>
      ) : null}
      <div className="windowScroll">
        <table>
          <thead>
            <tr>
              <th>股票</th>
              <th>行业</th>
              <th>占净值</th>
              <th>较上期</th>
            </tr>
          </thead>
          <tbody>
            {p.stocks.map((x) => {
              const delta = p.prior?.changes.find((t) => t.id === x.id)?.delta
              return (
                <tr key={x.id}>
                  <td>
                    {x.name} · {x.code}
                  </td>
                  <td>{x.sector || '—'}</td>
                  <td>{fmt(x.weight)}%</td>
                  <td>{delta == null ? '—' : signed(delta) + ' 个百分点'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {sector && (
        <>
          <p>
            仅披露名单内，
            {p.sectors
              .slice(0, 4)
              .map((s) => s.name + '占 ' + fmt(s.weight) + '%')
              .join('，')}
            。
          </p>
          <label className="slideRow">
            <span>{sector.name}涨跌</span>
            <input
              type="range"
              min={-30}
              max={30}
              step={1}
              value={shock}
              onChange={(e) => move(+e.target.value)}
            />
            <b>{pct(shock)}</b>
          </label>
          <p>
            假设名单中这些{sector.name}股票同步变动，其余不动，净值静态影响约{' '}
            {pct((shock * sector.weight) / 100)}。不含未披露持仓和调仓。
          </p>
        </>
      )}
      <a
        href={'https://fundf10.eastmoney.com/ccmx_' + p.symbol.slice(1) + '.html'}
        target="_blank"
        rel="noreferrer"
      >
        天天基金持仓明细 <ArrowUpRight size={13} />
      </a>
      <small>
        {p.matched ? '该期名单权重已与披露明细页核对。' : ''}{' '}
        披露有滞后。权重变化同时受行情和持股数量影响，不能反推交易。
      </small>
    </div>
  )
}

export function useOverlap(symbols: string[]) {
  const key = symbols.filter((s) => s.startsWith('f')).join(',')
  const [state, update] = useState<{ key: string; data: Overlap[] }>()
  useEffect(() => {
    const ids = key.split(',')
    if (ids.length < 2) return
    let live = true
    Promise.all(ids.map((s) => api<Positions | null>('holdings/' + s).catch(() => null))).then(
      (items) => {
        const data = items
          .flatMap((a, i) => items.slice(i + 1).map((b) => commonPositions(a, b)))
          .filter(Boolean) as Overlap[]
        if (live) update({ key, data })
      },
    )
    return () => {
      live = false
    }
  }, [key])
  return { enabled: key.includes(','), data: state?.key === key ? state.data : undefined }
}
export function PositionCompare({ result }: { result: ReturnType<typeof useOverlap> }) {
  const { q } = useApp()
  const { data, enabled } = result
  if (!enabled) return null
  return (
    <Panel title="重仓股重合">
      <div className="overlaps">
        {!data ? (
          <p>核对同一报告期的重仓股…</p>
        ) : !data.length ? (
          <p>暂无可对齐的同季重仓股明细，不据此判断分散程度。</p>
        ) : (
          data.map((x) => (
            <div key={x.a + x.b}>
              <b>
                {q[x.a]?.name || x.a.slice(1)} × {q[x.b]?.name || x.b.slice(1)}
              </b>
              <strong>已知重合 {fmt(x.overlap)}%</strong>
              <p>
                {x.date} ·{' '}
                {x.mutual.length
                  ? '共同持有 ' + x.mutual.map((r) => r.name + ' ' + fmt(r.weight) + '%').join('、')
                  : '披露名单中未发现相同股票'}
                。{x.old ? '该期数据已超过 180 天。' : ''}
              </p>
            </div>
          ))
        )}
      </div>
      <p className="fine">
        对同一报告期、同一市场和代码的股票，取两只基金权重中的较小值再相加。仅计算已披露名单的重合下限。零重合不能排除其余持仓或行业风险相同。不同期或缺数据的组合跳过。
      </p>
    </Panel>
  )
}
