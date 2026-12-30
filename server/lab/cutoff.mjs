import { setImmediate } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { fingerprint } from './archive.mjs'
import { adjustedSeries, sectorCodes, sectors, calendarPlan } from './market.mjs'
import { mainland, rosterAt } from './universe.mjs'
import { signalSlice, series } from '../../shared/lab/cross-section.mjs'
import { protocol } from '../../shared/lab/protocol.mjs'
import { timingProtocol as rule } from '../../shared/lab/wait-protocol.mjs'
import { priceSignal, shortGap } from '../../shared/waiting.mjs'
import { windowFor } from '../../shared/lab/timing.mjs'

// Rebuild a day from raw price and distribution rows whose dates are <= the cut.
// Deliberately do not slice the original factors or pass any subsequent universe.
export function asOfSlice(raw, cached, day) {
  const dates = raw.dates.filter((d) => d <= day)
  const slot = calendarPlan(dates, { start: protocol.start }).at(-1)
  if (!slot?.preview || slot.signalDate !== day || slot.entry !== null)
    throw Error('截止日期错误 ' + day)
  const onlyPast = ([d]) => d <= day
  const members = rosterAt(
    day,
    raw.history.filter((change) => change.date <= day),
  ).map(mainland)
  const market = series(
    dates,
    raw.calendar.filter(onlyPast).map(([d, v]) => [d, v, v, 1]),
  )
  const stocks = {},
    groups = {}
  for (const symbol of [...sectorCodes, ...members]) {
    const { rows, actions } = cached.get('price-' + symbol)
    const tape = series(
      dates,
      adjustedSeries({ rows: rows.filter(onlyPast), actions: actions.filter(onlyPast) }, day),
      market,
    )
    stocks[symbol] = tape
    const idx = sectorCodes.indexOf(symbol)
    if (idx >= 0) groups[sectors[idx]] = tape
  }
  const values = cached.get('values-' + day + '-' + slot.cut)
  if (!values || values.cut >= day) throw Error('估值日期错误 ' + day)
  return signalSlice({ dates, stocks, groups }, slot, members, values)
}
const comparable = ({ signalDate, cut, targets, rows, quality, trends }) => ({
  signalDate,
  cut,
  targets,
  rows,
  quality,
  trends,
})
export function compareSlice(full, partial) {
  if (!isDeepStrictEqual(comparable(full), comparable(partial))) {
    const broken = full.rows.find((row, i) => !isDeepStrictEqual(row, partial.rows[i]))
    throw Error('截断未来数据后信号变化 ' + full.signalDate + ' ' + (broken?.symbol || '权重或分组'))
  }
}
// Stream one close at a time. Neither future prices nor a future view of eligibility
// are passed to the classifier; do not reuse the batch firstSignals helper.
export function streamSignals(dates, tape, start, stop) {
  if (!tape?.valid[start]) return null
  const observations = []
  for (let i = start; i >= 0 && observations.length < rule.lookback; i--) {
    if (tape.valid[i]) observations.unshift({ date: dates[i], price: tape.chain[i] })
  }
  if (!shortGap(observations)) return null
  const signals = { entry: null, add: null }
  for (let i = start; i <= Math.min(stop, start + rule.maxDelay); i++) {
    if (!tape.valid[i]) continue
    if (i !== start) {
      observations.shift()
      observations.push({ date: dates[i], price: tape.chain[i] })
    }
    const mode = priceSignal(observations)
    if (mode && signals[mode] == null) signals[mode] = i
  }
  return signals
}
export async function verifyCutoffs(raw, input, progress = () => {}, signal) {
  const checkpoint = async () => {
    await setImmediate()
    signal?.throwIfAborted()
  }
  await checkpoint()
  const { panel, slices } = input
  const cache = new Map()
  for (const [key, ref] of Object.entries(input.manifest.refs)) {
    if (cache.size % 40 === 0) await checkpoint()
    if (key.startsWith('price-') || key.startsWith('values-')) cache.set(key, raw.archive.read(ref.hash))
  }
  let eligible = 0,
    observed = 0
  const results = []
  for (const slice of slices) {
    await checkpoint()
    const asOf = asOfSlice(raw, cache, slice.signalDate)
    compareSlice(slice, asOf)
    observed += slice.rows.length
    eligible += slice.quality.eligible
    results.push({ date: slice.signalDate, signal: fingerprint(comparable(asOf)) })
    progress(results.length, slices.length)
  }
  const closed = slices.filter((s) => s.entry && !s.preview && s.signalDate.slice(0, 7) >= rule.from)
  let pairs = 0,
    skipped = 0,
    entry = 0,
    add = 0
  for (let m = 0; m < closed.length - 1; m++) {
    await checkpoint()
    const slice = closed[m],
      stop = closed[m + 1].i - 1
    const signals = []
    for (const { symbol } of slice.rows) {
      const streamed = streamSignals(panel.dates, panel.stocks[symbol], slice.i, stop)
      const batch = windowFor(panel, symbol, slice.i, stop)
      if (!isDeepStrictEqual(streamed, batch))
        throw Error('逐日复算与批量入场条件不一致 ' + slice.signalDate + ' ' + symbol)
      if (!streamed) {
        skipped++
        continue
      }
      signals.push([symbol, streamed.entry, streamed.add])
      pairs++
      if (streamed.entry != null) entry++
      if (streamed.add != null) add++
    }
    results.find((r) => r.date === slice.signalDate).timing = fingerprint(signals)
    progress(m + 1, closed.length - 1, 'timing')
  }
  if (!pairs || !observed || !eligible) throw Error('复核样本为空')
  return {
    months: results.length,
    observed,
    eligible,
    waitingMonths: closed.length - 1,
    pairs,
    skipped,
    entry,
    add,
    results,
  }
}
