import { firstSignals, shortGap, priceSignal, pairInterval } from '../waiting.mjs'
import { timingProtocol as spec } from './wait-protocol.mjs'
import { protocol } from './protocol.mjs'
import { emptyBook, simulatePeriod } from './portfolio.mjs'
import { matchedPanel, matchedSummary } from './matched.mjs'
import { mean, sum } from './stats.mjs'

// Start with the 70 most recent actual observations at the decision date.
// Suspended days count against the deadline but never emit a fresh signal.
export function windowFor(panel, symbol, i, until) {
  const s = panel.stocks[symbol],
    rows = []
  if (!s?.valid[i]) return null
  for (let j = i; j >= 0 && rows.length < spec.lookback; j--)
    if (s.valid[j]) rows.unshift({ date: panel.dates[j], price: s.chain[j] })
  if (!shortGap(rows)) return null
  return firstSignals(i, until, (j) => {
    if (!s.valid[j]) return null
    if (j > i) {
      rows.shift()
      rows.push({ date: panel.dates[j], price: s.chain[j] })
    }
    return priceSignal(rows)
  })
}
export function timingMonth(panel, slice, stop, debug, withMatches = true) {
  const { dates } = panel
  const start = slice.i + 1
  if (stop >= dates.length || stop <= start + spec.maxDelay) throw Error('月度对照缺少完整等待窗口')
  if (spec.fee !== protocol.buyFee) throw Error('入场费用假设不一致')
  const values = [],
    readers = new Map()
  for (const { symbol, group } of slice.rows) {
    const times = windowFor(panel, symbol, slice.i, stop - 2)
    if (!times) continue
    const positions = new Map()
    const get = (signal) => {
      if (signal == null) return { gain: 0, gross: 0, idle: true, blocked: false, days: 0 }
      if (!positions.has(signal)) {
        const start = signal + 1
        const result = simulatePeriod(emptyBook(), panel, { [symbol]: 1 }, start, stop)
        const blocked = !!result.blocked.length
        // A post-merger sale can add a second friction component. Re-run it at zero fees.
        const gross = result.converted.length
          ? simulatePeriod(emptyBook(), panel, { [symbol]: 1 }, start, stop, 0).gain
          : blocked
            ? 0
            : (1 + result.gain) * (1 + spec.fee) - 1
        positions.set(signal, {
          start: dates[start],
          delay: signal - slice.i,
          days: blocked ? 0 : stop - start,
          gain: result.gain,
          gross,
          blocked,
          idle: false,
        })
      }
      return positions.get(signal)
    }
    if (withMatches) readers.set(symbol, get)
    const pair = {
      symbol,
      group,
      now: get(slice.i),
      fixed: get(slice.i + spec.fixedDelay),
      entry: get(times.entry),
      add: get(times.add),
    }
    values.push(pair)
  }
  if (!values.length) throw Error('缺少可核对的入场样本')
  if (debug) debug(slice.signalDate, values)
  const n = values.length
  const average = (fn) => mean(values.map(fn))
  const matched = withMatches
    ? matchedPanel(values, (symbol, delay) => readers.get(symbol)(slice.i + delay))
    : null
  const aggregate = (mode) => {
    const r = values.map((x) => x[mode])
    const difference = average((x) => x[mode].gain - x.now.gain)
    const attribution = { entered: 0, notReached: 0, blocked: 0 }
    for (const x of values) {
      const y = x[mode]
      const key = y.blocked || x.now.blocked ? 'blocked' : y.idle ? 'notReached' : 'entered'
      attribution[key] += (y.gain - x.now.gain) / n
    }
    if (Math.abs(sum(Object.values(attribution)) - difference) > 1e-8)
      throw Error('等待收益差分解不一致')
    return {
      mean: mean(r.map((x) => x.gain)),
      difference,
      gross: average((x) => x[mode].gross - x.now.gross),
      againstFixed: average((x) => x[mode].gain - x.fixed.gain),
      days: mean(r.map((x) => x.days)),
      triggered: r.filter((x) => !x.idle).length,
      blocked: r.filter((x) => x.blocked).length,
      missed: values.filter((v) => v[mode].idle && v.now.gain > 0).length,
      avoided: values.filter((v) => v[mode].idle && v.now.gain < 0).length,
      attribution,
      matched: matched?.(mode),
    }
  }
  return {
    date: slice.signalDate,
    start: dates[start],
    end: dates[stop],
    n,
    skipped: slice.rows.length - n,
    span: stop - start,
    now: average((x) => x.now.gain),
    blocked: values.filter((x) => x.now.blocked).length,
    fixed: average((x) => x.fixed.gain),
    entry: aggregate('entry'),
    add: aggregate('add'),
  }
}
function section(months, mode) {
  const n = months.length
  if (!n) return null
  const rows = months.map((x) => x[mode])
  const avg = (key) => mean(rows.map((r) => r[key]))
  const count = (key) => sum(rows.map((r) => r[key]))
  const ci = pairInterval(rows.map((r) => r.difference))
  const passed =
    n >= spec.minimumMonths &&
    avg('difference') > 0 &&
    avg('againstFixed') > 0 &&
    avg('gross') > 0 &&
    !!ci &&
    ci[0] > 0
  return {
    months: n,
    from: months[0].start,
    to: months.at(-1).end,
    pairs: sum(months.map((m) => m.n)),
    skipped: sum(months.map((m) => m.skipped)),
    span: mean(months.map((m) => m.span)),
    now: mean(months.map((m) => m.now)),
    fixed: mean(months.map((m) => m.fixed)),
    wait: avg('mean'),
    difference: avg('difference'),
    gross: avg('gross'),
    againstFixed: avg('againstFixed'),
    days: avg('days'),
    reached: count('triggered'),
    blocked: count('blocked'),
    missed: count('missed'),
    avoided: count('avoided'),
    attribution: Object.fromEntries(
      ['entered', 'notReached', 'blocked'].map((k) => [k, mean(rows.map((r) => r.attribution[k]))]),
    ),
    matched: matchedSummary(months, mode),
    winMonths: rows.filter((r) => r.difference > 0).length,
    ci,
    passed,
  }
}
export function timingTest(input, onProgress = () => {}, debug, withMatches = true) {
  const { panel, slices } = input
  const closed = slices.filter((s) => !s.preview && s.entry && s.signalDate.slice(0, 7) >= spec.from)
  const periods = []
  for (let j = 0; j + 1 < closed.length; j++) {
    periods.push(timingMonth(panel, closed[j], closed[j + 1].i + 1, debug, withMatches))
    onProgress('检验等待的机会成本', j + 1, closed.length - 1, closed[j].signalDate)
  }
  const summarize = (key) => ({
    all: section(periods, key),
    early: section(
      periods.filter((x) => x.start < spec.testFrom),
      key,
    ),
    check: section(
      periods.filter((x) => x.start >= spec.testFrom),
      key,
    ),
  })
  return { protocol: spec, periods, entry: summarize('entry'), add: summarize('add') }
}
