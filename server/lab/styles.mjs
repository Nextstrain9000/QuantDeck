import { fileURLToPath } from 'node:url'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { styleSymbols, styleExclusion, styleStudy } from '../../shared/style-analysis.mjs'
import { extendedFundHistory } from '../markets.mjs'
import { collectIndex, adjustedSeries, collectPrice } from './market.mjs'
import { labDir, atomic, readObject, createArchive, fingerprint } from './archive.mjs'
import { reduced } from '../../shared/lab/replay.mjs'

export async function buildStyleReference(dir, dates, { signal, file } = {}) {
  const archive = createArchive(dir),
    last = dates.at(-1)
  const series = []
  for (const sym of styleSymbols) {
    if (sym === 'H00905') {
      series.push(new Map(await collectIndex(archive, sym, last, { signal })))
    } else {
      const asset = await collectPrice(archive, sym, last, signal)
      series.push(new Map(adjustedSeries(asset, last).map(([day, v]) => [day, v])))
    }
  }
  // Only final calendar sessions of already closed months, never the last partial month.
  const levels = dates.flatMap((date, i) => {
    if (!dates[i + 1] || date.slice(0, 7) === dates[i + 1].slice(0, 7)) return []
    const row = series.map((data) => data.get(date))
    if (!row.every((v) => v > 0 && Number.isFinite(v))) return []
    return [{ date, levels: row }]
  })
  if (levels.length < 48 || Date.parse(last) - Date.parse(levels.at(-1).date) > 47 * 86400000)
    throw Error('风格参照样本不足')
  const pack = { asOf: last, symbols: styleSymbols, levels, hash: fingerprint(archive.used) }
  const compressed = gzipSync(JSON.stringify(pack))
  if (file) writeFileSync(file, compressed)
  atomic(dir, 'styles.json.gz', compressed)
  return pack
}
export function styleReference(dir = labDir()) {
  const saved = join(dir, 'styles.json.gz')
  return readObject(
    existsSync(saved) ? saved : fileURLToPath(new URL('styles.json.gz', import.meta.url)),
  )
}
export async function fundStyle(d, dir = labDir()) {
  if (!d.fund) return null
  const exclusion = styleExclusion(d.fund)
  if (exclusion) return { error: exclusion }
  const base = styleReference(dir)
  if (base.symbols.join() !== styleSymbols.join()) throw Error('基金参照成分不一致')
  const bars = await extendedFundHistory(d.symbol.slice(1))
  return reduced(styleStudy(d, bars, base.levels))
}
