import { mean, sum } from './stats.mjs'
import { matchProtocol } from './match-protocol.mjs'
import { pairInterval } from '../waiting.mjs'

const terms = ['cash', 'date', 'style', 'selection']
// The date and eligible cohort are fixed before looking at returns. Each peer
// starts at exactly the same close. Never let the focal name benchmark itself.
export function matchedPanel(samples, read) {
  const controls = new Map()
  const n = samples.length
  const base = mean(samples.map((x) => x.now.gain))
  function at(delay) {
    if (controls.has(delay)) return controls.get(delay)
    const pool = { total: 0, count: 0 },
      groups = new Map()
    for (const sample of samples) {
      const item = read(sample.symbol, delay)
      if (item.blocked) continue
      if (!Number.isFinite(item.gain)) throw Error('对照回报无效')
      pool.total += item.gain
      pool.count++
      if (!sample.group || sample.group === '未归类') continue
      if (!groups.has(sample.group)) groups.set(sample.group, { total: 0, count: 0 })
      const group = groups.get(sample.group)
      group.total += item.gain
      group.count++
    }
    controls.set(delay, { pool, groups })
    return { pool, groups }
  }
  return (mode) => {
    const effects = { cash: 0, date: 0, style: 0, selection: 0 }
    let filled = 0,
      fallback = 0
    for (const sample of samples) {
      const target = sample[mode]
      if (target.idle || target.blocked) {
        effects.cash -= base / n
        continue
      }
      const { pool, groups } = at(target.delay)
      if (pool.count < 2) throw Error('同日起算的对照数量不足')
      const group = groups.get(sample.group)
      const other = (b) => (b.total - target.gain) / (b.count - 1)
      const all = other(pool)
      const same = group && group.count - 1 >= matchProtocol.minPeers
      const peer = same ? other(group) : all
      if (!same) fallback++
      filled++
      effects.date += (all - base) / n
      effects.style += (peer - all) / n
      effects.selection += (target.gain - peer) / n
    }
    const gap = mean(samples.map((x) => x[mode].gain - x.now.gain))
    if (Math.abs(sum(Object.values(effects)) - gap) > 1e-10) throw Error('同日对照无法核平')
    return { effects, filled, fallback, perFill: filled ? (effects.selection * n) / filled : null }
  }
}

export function matchedSummary(months, mode) {
  const rows = months.map((m) => m[mode].matched)
  if (!rows.length || rows.some((r) => !r)) return undefined
  const effects = Object.fromEntries(terms.map((term) => [term, mean(rows.map((r) => r.effects[term]))]))
  const filled = sum(rows.map((r) => r.filled))
  const ci = pairInterval(rows.map((r) => r.effects.selection))
  return {
    id: matchProtocol.id,
    effects,
    filled,
    fallback: sum(rows.map((r) => r.fallback)),
    perFill: filled ? sum(rows.map((r) => (r.perFill || 0) * r.filled)) / filled : null,
    ci,
    statement: !filled
      ? '没有可计入的信号'
      : !ci || (ci[0] <= 0 && ci[1] >= 0)
        ? '不能确认同日选股有稳定差异'
        : ci[0] > 0
          ? '该段同日选股贡献为正'
          : '该段同日选股贡献为负',
  }
}
