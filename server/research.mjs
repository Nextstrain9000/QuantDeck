import {
  financials,
  macro,
  managerHistory,
  evaluateManager,
  periodReturns,
  teamPeers,
} from './fundamentals.mjs'
import { history, completed, quotes, fund } from './markets.mjs'
import { norm } from '../shared/symbol.mjs'
import { discover } from './discovery.mjs'
import { summarize, round } from '../shared/rank.mjs'
import { memo } from './network.mjs'
import { signal, reportNotes, peers, median, themes } from '../shared/insight.mjs'
export function research(s) {
  if (!s || norm(s) !== s) throw Error('证券代码无效')
  return memo('research-3:' + s, 300000, async () => {
    const isFund = s.startsWith('f'),
      cn = /^(sh6|sz[03]|bj[489])/.test(s)
    const [quote, barsRaw, reports, profile, managers, periods] = await Promise.all([
      quotes([s]).then((q) => q[s]),
      history(s),
      cn
        ? financials([s])
            .then((m) => m[s] || [])
            .catch(() => [])
        : [],
      isFund ? fund(s.slice(1)) : null,
      isFund ? managerHistory(s.slice(1)).catch(() => []) : [],
      isFund ? periodReturns(s.slice(1)).catch(() => null) : null,
    ])
    const bars = isFund ? barsRaw : completed(s, barsRaw)
    if (!bars.length || !quote) throw Error('行情或日线暂不可用')
    const fin = reports[0]
    const peerPool = cn ? discover('cn') : null
    const peer = fin && peerPool?.updated ? peers(peerPool.rows, { ...quote, fin }) : null
    if (peer) delete peer.values
    const timing = signal(bars, { fin, requiresReport: cn, cash: profile?.cash })
    if (profile && !profile.cash) {
      timing.reasons.push('申购信息 · ' + profile.tags + '。请核实销售渠道与限额。')
      if (!/^(开放申购|限大额)/.test(profile.tags) && ['entry', 'add'].includes(timing.state)) {
        timing.label = '继续观察'
        timing.state = 'wait'
        for (const c of timing.checks) if (c.name.includes('仓')) c.ok = false
        timing.reasons.unshift('申购状态不明或受限，暂缓入场观察。')
      }
    }
    const summary = summarize(bars)
    const team = profile ? evaluateManager(managers, profile) : null
    if (team) {
      team.comparison = profile.cash ? [] : teamPeers(team.current, periods)
      if (team.comparison.length) {
        const ref = team.comparison.at(-1)
        team.notes.push(
          ref.label +
            '较同类平均' +
            (ref.edge >= 0 ? '高' : '低') +
            Math.abs(ref.edge).toFixed(2) +
            ' 个百分点',
        )
      }
    }
    return {
      symbol: s,
      name: quote.name,
      pe: quote.pe,
      pb: quote.pb,
      quoteDate: quote.asOf,
      price: quote.price,
      currency: quote.currency,
      source: bars.at(-1).source || '天天基金',
      timing,
      periods: summary?.periods,
      reports: reports.slice(0, 6),
      peer,
      peerDate: peer ? peerPool.indexDate : null,
      notes: cn ? reportNotes(fin) : [],
      team,
      fund: profile
        ? {
            name: profile.name,
            type: profile.type,
            manager: profile.manager,
            benchmark: profile.benchmark,
            status: profile.tags,
            cash: profile.cash,
            management: profile.management,
          }
        : undefined,
    }
  })
}
export async function pulse() {
  const batch = discover('cn')
  const economic = await macro()
  const metrics = batch.updated ? batch.rows.filter((r) => r.fin && !r.fin.stale && r.periods[3]) : []
  const sectors = Object.keys(themes)
    .map((name) => {
      const rows = metrics.filter((r) => themes[name].test(r.fin.sector))
      const mid = (f) => round(median(rows.map(f)))
      return {
        name,
        count: rows.length,
        roi: mid((r) => r.periods[3].roi),
        breadth: rows.length
          ? round((100 * rows.filter((r) => r.trend > 0).length) / rows.length)
          : null,
        growth: mid((r) => r.fin.growth),
        pe: mid((r) => (r.pe > 0 ? r.pe : null)),
      }
    })
    .filter((g) => g.count >= 4)
    .sort((a, b) => b.roi - a.roi)
  return {
    economic,
    sectors,
    updated: batch.updated,
    date: metrics.map((r) => r.date).sort()[0] || null,
    busy: batch.busy,
  }
}
export function nextState(d) {
  const t = d.timing
  return {
    state: t.state,
    label: t.label,
    date: t.date,
    period: d.reports[0]?.period || '',
    team: d.team?.current?.start || '',
    reason: t.reasons.join(' '),
  }
}
export function changes(previous, current) {
  if (
    !previous ||
    previous.state === 'paused' ||
    current.state === 'paused' ||
    (previous.date && current.date && current.date < previous.date)
  )
    return []
  const output = []
  if (previous.state !== current.state && current.state !== 'wait') output.push(current.label)
  if (current.state === 'wait' && ['entry', 'add', 'risk'].includes(previous.state))
    output.push('原观察条件已解除')
  if (current.period && previous.period && current.period > previous.period) output.push('新财报披露')
  if (current.team && previous.team && current.team > previous.team) output.push('管理团队变更')
  return output
}
