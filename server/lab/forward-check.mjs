import { fingerprint } from './archive.mjs'

// Store the observations in each completed interval, not an object identifier
// for the entire growing series. New days beyond the horizon must not flag it.
export function inputDigests(tape, start, stop, peers) {
  const symbols = new Set([...peers, 'sh510300', 'H00300'])
  const events = []
  for (let j = start + 1; j <= stop; j++) {
    for (const event of tape.actions?.[tape.dates[j]] || []) {
      if (!symbols.has(event.from)) continue
      symbols.add(event.to)
      events.push(event)
    }
  }
  const data = {}
  for (const symbol of symbols) {
    const item = tape.stocks[symbol]
    if (!item || item.valid.length <= stop) throw Error('前瞻对照缺少行情序列')
    const values = []
    for (let i = start; i <= stop; i++) {
      const r = item.returns[i]
      if (!Number.isFinite(r)) throw Error('前瞻对照回报缺失')
      values.push([
        +r.toFixed(8),
        Number(!!item.valid[i]),
        item.close[i] > 0 ? +item.close[i].toFixed(6) : null,
      ])
    }
    data[symbol] = fingerprint(values)
  }
  return { symbols: data, events: fingerprint(events) }
}

const normalized = (x) => JSON.stringify(x, (_, v) => (typeof v === 'number' ? +v.toFixed(8) : v))
export function checkReceipt(mark, recomputed) {
  const { measuredAt, run, inputs: prior, ...original } = mark.value
  const { inputs, ...actual } = recomputed
  const resultChanged = normalized(original) !== normalized(actual)
  const symbols = prior
    ? [...new Set([...Object.keys(prior.symbols), ...Object.keys(inputs.symbols)])].filter(
        (s) => prior.symbols[s] !== inputs.symbols[s],
      )
    : []
  const eventsChanged = !!prior && prior.events !== inputs.events
  if (!resultChanged && !eventsChanged && !symbols.length) return null
  const { h, start, stop, gain, equal, relative, tracker, index } = actual
  return {
    h,
    resultChanged,
    eventsChanged,
    symbols,
    recomputed: { start, stop, gain, equal, relative, tracker, index },
  }
}

export function progressReceipt(status) {
  return JSON.stringify({ value: status, digest: fingerprint(status) })
}
export function checkedProgress(saved, lock) {
  if (!saved) return null
  // The initial release wrote a plain status with no revision diagnostics.
  // Always recheck its original window receipts before recording new results.
  if (
    !Object.hasOwn(saved, 'value') &&
    !Object.hasOwn(saved, 'digest') &&
    !saved.reviews &&
    !saved.run &&
    saved.lock === lock.digest
  )
    return saved
  if (!saved.value || saved.value.lock !== lock.digest || saved.digest !== fingerprint(saved.value))
    throw Error('前瞻核验进度摘要不一致')
  return saved.value
}
