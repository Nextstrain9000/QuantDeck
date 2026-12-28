import { stats } from './engine.mjs'
import { validSeries } from './events.mjs'

const round = (n) => (Number.isFinite(n) ? Number(n.toFixed(4)) : null)
const horizons = [5, 20, 60]
const day = 86400000
// The local day of a decision matters. Never start on a bar that could
// already have been seen when the monitor was enabled (even after a holiday).
export function marketDay(symbol, stamp) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: symbol.startsWith('us') ? 'America/New_York' : 'Asia/Shanghai',
    dateStyle: 'short',
  }).format(stamp)
}
export function facts(d) {
  const t = d.timing,
    f = d.reports[0]
  return {
    date: t.date,
    state: t.state,
    label: t.label,
    reason: t.reasons.join(' '),
    period: f?.period || '',
    team: d.team?.current?.start || '',
    manager: d.team?.current?.team || '',
    adjusted: !f?.stale ? round(f?.adjusted) : null,
    operating: !f?.stale && !f?.bank ? round(f?.operating) : null,
    roe: !f?.stale ? round(f?.roe) : null,
    growth: !f?.stale ? round(f?.growth) : null,
    bank: !!f?.bank,
    stale: !!f?.stale,
    price: round(t.price),
    ma20: round(t.ma20),
    ma60: round(t.ma60),
    dd: round(t.dd),
    trend: t.checks?.[0]?.ok ?? null,
    subscription: d.fund?.status || '',
  }
}
export function createReview(d, reference, at = Date.now()) {
  const created = marketDay(d.symbol, at),
    snapshot = facts(d)
  if (!snapshot.date || snapshot.date > created || snapshot.state === 'paused' || d.fund?.cash)
    return null
  return {
    version: 1,
    symbol: d.symbol,
    created,
    at,
    origin: snapshot,
    source: d.source,
    reference,
    criteria: d.checkpoints?.slice(0, 3) || [],
    barriers:
      d.levels && !d.fund ? { above20: d.levels.next20.value, drawdown15: d.levels.risk.value } : null,
    results: [],
    observations: 0,
    changes: [],
  }
}
// Use the SAME adjusted series for both endpoints. Never divide a future
// price by a price frozen before a split, dividend or fund distribution.
export function advanceReview(record, bars, index = [], asOf = bars.at(-1)?.date) {
  if (!record || !asOf || asOf <= record.created || asOf < record.last) return record
  const usable = bars.filter((b) => b.date <= asOf)
  if (!validSeries(usable) || !usable.some((b) => b.date === record.origin.date))
    return { ...record, warning: '日线无法衔接原始观察日，暂停计算' }
  const data = usable.filter((b) => b.date > record.created)
  const start = data[0]
  if (!start) return record
  if ((record.start && record.start !== start.date) || data.length - 1 < record.observations)
    return { ...record, warning: '历史日期发生变化，保留上次复盘' }
  const reference = new Map(
    (record.reference && validSeries(index) ? index : []).map((b) => [b.date, b.price]),
  )
  const results = []
  for (const h of horizons) {
    const end = data[h]
    if (!end) continue
    const saved = record.results.find((v) => v.h === h)
    if (saved && saved.end !== end.date) return { ...record, warning: '历史日期发生变化，保留上次复盘' }
    if (saved && (!record.reference || saved.comparison != null)) {
      results.push(saved)
      continue
    }
    const openRef = reference.get(start.date),
      endRef = reference.get(end.date)
    const comparison = openRef && endRef ? round((endRef / openRef - 1) * 100) : null
    const { roi, dd } = stats(data.slice(0, h + 1).map((b) => b.price))
    const elapsed = data
      .slice(0, h + 1)
      .some(
        (b, i) =>
          Date.parse(b.date) - Date.parse(i === 0 ? record.created : data[i - 1].date) > 21 * day,
      )
    const outcome = saved || {
      h,
      end: end.date,
      roi: round(roi),
      dd: round(dd),
      elapsed,
      source: start.source || '天天基金',
    }
    results.push({
      ...outcome,
      comparison,
      excess: comparison == null ? null : round(outcome.roi - comparison),
    })
  }
  return {
    ...record,
    last: data.at(-1).date,
    start: start.date,
    observations: data.length - 1,
    results,
    warning: '',
  }
}
export function conditionDiff(previous, current) {
  if (
    !previous ||
    !current ||
    previous.state === 'paused' ||
    current.state === 'paused' ||
    current.date < previous.date
  )
    return []
  const output = []
  if (previous.state !== current.state && current.state !== 'wait') output.push(current.label)
  if (current.state === 'wait' && ['entry', 'add', 'risk'].includes(previous.state))
    output.push('原观察条件已解除')
  if (current.period && previous.period && current.period > previous.period) output.push('新财报披露')
  if (
    current.team &&
    previous.team &&
    (current.team > previous.team ||
      (current.team === previous.team &&
        current.manager &&
        previous.manager &&
        current.manager !== previous.manager))
  )
    output.push('管理团队变更')
  if (
    current.period &&
    previous.period &&
    current.period >= previous.period &&
    !current.stale &&
    !previous.stale
  ) {
    for (const [key, name, threshold] of [
      ['adjusted', '累计扣非利润', 0],
      ['operating', '经营现金流', 0],
      ['growth', '归母同比', -20],
      ['roe', '加权 ROE', 0],
    ]) {
      const a = previous[key],
        b = current[key]
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue
      const passes = (n) => (key === 'operating' ? n >= threshold : n > threshold)
      if (passes(a) !== passes(b))
        output.push(
          name +
            (key === 'growth'
              ? passes(b)
                ? '回到 -20% 以上'
                : '降至 -20% 或以下'
              : key === 'operating'
                ? passes(b)
                  ? '恢复非负'
                  : '转负'
                : passes(b)
                  ? '转正'
                  : '不再为正'),
        )
    }
  }
  if (
    previous.subscription &&
    current.subscription &&
    previous.subscription !== current.subscription &&
    /申购/.test(current.subscription) &&
    !/待核实/.test(previous.subscription + current.subscription)
  )
    output.push('申购限制变化')
  if (previous.trend != null && current.trend != null && previous.trend !== current.trend)
    output.push(current.trend ? '中期趋势转强' : '中期趋势未通过')
  return output
}
