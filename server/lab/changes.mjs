import { isDeepStrictEqual as same } from 'node:util'
import { fingerprint, labDir } from './archive.mjs'
import { loadPacket } from './views.mjs'
import { compareLocalSources } from './source-changes.mjs'
import { protocol } from '../../shared/lab/protocol.mjs'
import { moves } from '../../shared/lab/changes.mjs'
import { pct } from '../../shared/lab/stats.mjs'

// Display labels and observations made after a signal are not part of that signal.
function decision({ name, industry, outcome, held, contribution, ...row }) {
  return row
}
const periodIndex = (rows, key) => new Map(rows.map((r) => [r[key], r]))
const realized = (r) => r && [r.outcome, r.held, r.contribution]

export function historyDiff(left, right) {
  const a = left.cases,
    b = right.cases
  const prev = periodIndex(left.summary.periods, 'signalDate')
  const next = periodIndex(right.summary.periods, 'signalDate')
  const prevWait = periodIndex(left.summary.waiting?.periods || [], 'date')
  const nextWait = periodIndex(right.summary.waiting?.periods || [], 'date')
  const dates = Object.keys(a)
    .filter((d) => !!b[d])
    .sort()
  const changed = []
  let months = 0,
    waits = 0,
    sharedRows = 0,
    changedRows = 0
  const fields = {}
  let maxFitChange = 0,
    rankingChanges = 0,
    listChanges = 0,
    performanceChanges = 0,
    waitChanges = 0
  for (const date of dates) {
    const old = a[date],
      now = b[date]
    const oldRows = periodIndex(old.rows, 'symbol'),
      newRows = periodIndex(now.rows, 'symbol')
    const x = prev.get(date),
      y = next.get(date),
      both = !!(x && y)
    if (both) months++
    const matched = prevWait.has(date) && nextWait.has(date)
    if (matched) waits++
    const signals = [],
      outcomes = [],
      list = [],
      ranks = []
    for (const s of new Set([...oldRows.keys(), ...newRows.keys()])) {
      const l = oldRows.get(s),
        r = newRows.get(s)
      if (l && r) sharedRows++
      if (!l || !r || !same(decision(l), decision(r))) {
        signals.push(s)
        if (!l || !r) fields.membership = (fields.membership || 0) + 1
        else {
          const left = decision(l),
            right = decision(r)
          for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
            if (!same(left[key], right[key])) fields[key] = (fields[key] || 0) + 1
          }
          if (Number.isFinite(l.fit) && Number.isFinite(r.fit))
            maxFitChange = Math.max(maxFitChange, Math.abs(l.fit - r.fit))
        }
        if (
          !l ||
          !r ||
          l.rank !== r.rank ||
          l.score !== r.score ||
          l.group !== r.group ||
          l.veto !== r.veto ||
          l.block !== r.block ||
          l.limited !== r.limited
        )
          ranks.push(s)
      }
      if (!!l?.selected !== !!r?.selected) list.push(s)
      if (both && !same(realized(l), realized(r))) outcomes.push(s)
    }
    changedRows += signals.length
    const boundary = old.cut !== now.cut || !same(old.quality, now.quality)
    const interval = both && (x.start !== y.start || x.stop !== y.stop)
    const performance = both && !same(x, y)
    const waiting = matched && !same(prevWait.get(date), nextWait.get(date))
    rankingChanges += ranks.length
    listChanges += list.length
    if (performance || outcomes.length) performanceChanges++
    if (waiting) waitChanges++
    if (signals.length || boundary || performance || waiting || outcomes.length)
      changed.push({
        date,
        signals,
        outcomes,
        list,
        ranks,
        boundary,
        interval,
        performance,
        waiting,
        before: both ? pct(x.gains.primary, 5) : null,
        after: both ? pct(y.gains.primary, 5) : null,
      })
  }
  const missing = Object.keys(a).filter((d) => !a[d].preview && !b[d])
  const lostPeriods = Array.from(prev.keys()).filter((d) => !next.has(d))
  const lostWait = Array.from(prevWait.keys()).filter((d) => !nextWait.has(d))
  const missingDates = [...new Set([...missing, ...lostPeriods, ...lostWait])].sort()
  const added = Array.from(next.keys()).filter((d) => !prev.has(d))
  const waitingAdded = Array.from(nextWait.keys()).filter((d) => !prevWait.has(d))
  const material = !!(
    rankingChanges ||
    listChanges ||
    performanceChanges ||
    waitChanges ||
    changed.some((c) => c.boundary)
  )
  return {
    sharedSignals: dates.length,
    sharedRows,
    changedRows,
    months,
    waits,
    changed,
    missingDates,
    added,
    waitingAdded,
    fields,
    maxFitChange: +maxFitChange.toFixed(8),
    rankingChanges,
    listChanges,
    performanceChanges,
    waitChanges,
    state:
      missingDates.length || !dates.length || !months || !waits
        ? 'incomplete'
        : material
          ? 'changed'
          : changed.length
            ? 'inputs'
            : 'same',
  }
}
function metadata(packet) {
  const { summary: q, verification } = packet
  if (verification?.run !== q.run || verification.asOf !== q.asOf)
    throw Error('所选研究未完成截断复算，请更新研究后重试')
  if (fingerprint(q.protocol) !== fingerprint(protocol)) throw Error('研究规则已变化，不能直接对照')
  return {
    run: q.run,
    asOf: q.asOf,
    created: q.created,
    verdict: q.verdict.summary,
    checkId: verification.checkId,
    result: verification.result,
  }
}
export function compareArchived(base, run, dir = labDir()) {
  const current = loadPacket(run, dir)
  const target = metadata(current)
  const byMonth = base === 'month'
  const prior = byMonth ? current : loadPacket(base, dir)
  const from = metadata(prior)
  if (!byMonth) {
    if (from.run === target.run) throw Error('请选两个不同的研究版本')
    if (from.asOf > target.asOf || (from.asOf === target.asOf && from.created > target.created))
      throw Error('对照起点不能晚于当前研究')
    if (!same(current.summary.engine, prior.summary.engine)) throw Error('引擎或规则版本不同，无法归因')
  }
  const older = byMonth
    ? Object.keys(current.cases)
        .filter((d) => d < target.asOf && !current.cases[d].preview)
        .sort()
        .at(-1)
    : from.asOf
  if (!older || !prior.cases[older]) throw Error('未找到上期信号')
  return {
    id: 'QD-CHANGE-01',
    mode: byMonth ? 'month' : 'versions',
    from,
    to: target,
    history: byMonth ? null : historyDiff(prior, current),
    sources: byMonth ? null : compareLocalSources(dir, from.run, target.run),
    ...moves(prior.cases[older], current.cases[target.asOf]),
  }
}
