import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createArchive } from './archive.mjs'
import { readManifest } from './engine.mjs'
import { adjustedSeries } from './market.mjs'

export function compareTape(older, newer, through) {
  if (older.symbol !== newer.symbol) throw Error('原始证券代码不相符')
  const unpack = (tape) => new Map(adjustedSeries(tape, through).map((r) => [r[0], r]))
  const a = unpack(older),
    b = unpack(newer)
  let closes = 0,
    missing = 0,
    inserted = 0,
    tradability = 0,
    returns = 0
  let maxClose = 0,
    example = null
  for (const [day, old] of a) {
    const current = b.get(day)
    if (!current) {
      missing++
      continue
    }
    if (old[2] !== current[2]) {
      closes++
      const diff = Math.abs(old[2] - current[2])
      if (diff > maxClose) {
        maxClose = diff
        example = { date: day, before: old[2], after: current[2] }
      }
    }
    if (old[3] > 0 !== current[3] > 0) tradability++
    if (Math.abs(old[5] - current[5]) > 1e-10) returns++
  }
  for (const day of b.keys()) if (!a.has(day)) inserted++
  const changed = !!(
    closes ||
    missing ||
    inserted ||
    tradability ||
    returns ||
    older.source !== newer.source
  )
  if (!changed) return null
  return {
    symbol: older.symbol,
    name: newer.name,
    source: older.source,
    newSource: newer.source,
    through,
    closes,
    missing,
    inserted,
    tradability,
    returns,
    maxClose: +maxClose.toFixed(8),
    example,
  }
}

// Public research releases have derived results. Only local archives carry the raw tapes.
// A missing or unverifiable source never receives an "identical" badge.
export function compareLocalSources(dir, from, to) {
  const present = (run) => existsSync(join(dir, 'runs', run, 'manifest.json'))
  if (!present(from) || !present(to)) return { state: 'absent' }
  try {
    const left = readManifest(dir, from),
      right = readManifest(dir, to)
    const source = createArchive(dir)
    const changes = []
    let compared = 0,
      identical = 0,
      unmatched = 0
    const keys = new Set([...Object.keys(left.refs), ...Object.keys(right.refs)])
    for (const key of keys) {
      if (!key.startsWith('price-')) continue
      const l = left.refs[key],
        r = right.refs[key]
      if (!l || !r) {
        unmatched++
        continue
      }
      if (l.hash === r.hash) {
        identical++
        continue
      }
      const end = [left.date, right.date, l.date, r.date].sort()[0]
      const before = source.read(l.hash),
        after = source.read(r.hash)
      if ('price-' + before.symbol !== key) throw Error('证券档案错位')
      const d = compareTape(before, after, end)
      if (d) changes.push(d)
      compared++
    }
    return {
      state: 'available',
      compared,
      identical,
      unmatched,
      changes,
      closes: changes.reduce((s, x) => s + x.closes, 0),
    }
  } catch {
    return { state: 'unavailable' }
  }
}
