import {
  datedSymbols,
  allMembers,
  mainland,
  researchLedger,
  rosterTimeline,
  rosterAt,
  sameSet,
} from './universe.mjs'
import {
  collectIndex,
  collectPrices,
  calendarPlan,
  collectValuations,
  styleCodes,
  sectorCodes,
  sectors,
  ymd,
  adjustedSeries,
  validDate,
} from './market.mjs'
import { createArchive, fingerprint } from './archive.mjs'
import { series, signalSlice } from '../../shared/lab/cross-section.mjs'
import { exchanges } from '../../shared/lab/portfolio.mjs'
import { protocol } from '../../shared/lab/protocol.mjs'
import { constituents } from '../constituents.mjs'

export function marketCut(now = Date.now()) {
  const today = ymd(now)
  const last = now < Date.parse(today + 'T15:15:00+08:00') ? now - 86400000 : now
  let day = ymd(last)
  while ([0, 6].includes(new Date(day).getUTCDay())) day = ymd(Date.parse(day) - 86400000)
  return day
}

export function verifiedHistory(observed, ledger = researchLedger) {
  const history = rosterTimeline(ledger)
  if (
    !validDate(observed.date) ||
    !sameSet(observed.symbols, rosterAt(observed.date, history).map(mainland))
  )
    throw Error('官方成分与已核对的调样记录不一致，请补齐最新公告。旧研究已保留。')
  return history
}
export async function acquire({ date, dir, frozen, signal, onProgress = () => {}, observed } = {}) {
  const requested = date || frozen?.date || marketCut()
  if (!validDate(requested) || requested > marketCut()) throw Error('需要已收盘日期')
  if (
    frozen &&
    (frozen.ledger !== fingerprint(researchLedger) ||
      frozen.rule !== fingerprint(protocol) ||
      frozen.date !== requested)
  )
    throw Error('规则或名单版本已变化，请在原版本中复算')
  const ref = frozen?.observed || observed || (await constituents())
  const history = verifiedHistory(ref)
  const archive = createArchive(dir, frozen?.refs)
  const opts = { signal, onProgress }
  const cap = requested < ref.date ? requested : ref.date
  onProgress('核验成分与交易日', 0, 1, cap)
  const calendar = await collectIndex(archive, '000300', cap, opts)
  const dates = calendar.map((x) => x[0]),
    last = dates.at(-1)
  if (dates.length < 2000 || Date.parse(cap) - Date.parse(last) > 12 * 86400000)
    throw Error('基准交易日历不完整')
  const slots = calendarPlan(dates, { start: protocol.start })
  const total = await collectIndex(archive, 'H00300', last, opts)
  const data = new Map(total)
  if (dates.some((t) => !data.has(t))) throw Error('全收益基准尚未对齐到 ' + last)
  const symbols = ['sh000300', ...styleCodes, ...sectorCodes, ...allMembers(history).map(mainland)]
  const errors = await collectPrices(archive, symbols, last, { ...opts, until: datedSymbols(history) })
  if (Object.keys(errors).length)
    throw Error(
      '日线未齐，请重试，已保留下载。' +
        Object.entries(errors)
          .slice(0, 3)
          .map(([s, e]) => s + ' ' + e)
          .join('，'),
    )
  await collectValuations(archive, slots, history, opts)
  const manifest = {
    version: 1,
    date: last,
    ledger: fingerprint(researchLedger),
    rule: fingerprint(protocol),
    observed: ref,
    refs: Object.fromEntries(Object.entries(archive.used).sort(([a], [b]) => a.localeCompare(b))),
  }
  return { manifest, archive, dates, calendar, history, slots, symbols, total }
}

export function assemble(
  { manifest, archive, dates, calendar, history, slots, symbols, total },
  onProgress = () => {},
) {
  const last = dates.at(-1)
  const read = (key) => archive.read(manifest.refs[key]?.hash)
  const toBars = (lines) => lines.map(([d, v]) => [d, v, v, 1])
  const market = series(dates, toBars(calendar))
  const stocks = { H00300: series(dates, toBars(total)) },
    groups = {},
    names = {},
    sources = {}
  const checks = { sourceCounts: {}, largeMoves: [], conflicts: [], quoted: 0 }
  const allDates = new Set(dates)
  let done = 0
  for (const symbol of symbols) {
    const packet = read('price-' + symbol)
    if (packet.symbol !== symbol) throw Error('证券档案错位')
    const bars = adjustedSeries(packet, last)
    const tape = series(dates, bars, market)
    stocks[symbol] = tape
    names[symbol] = packet.name
    sources[symbol] = packet.source || '东方财富'
    checks.sourceCounts[sources[symbol]] = (checks.sourceCounts[sources[symbol]] || 0) + 1
    if (sectorCodes.includes(symbol)) groups[sectors[sectorCodes.indexOf(symbol)]] = tape
    for (const [d, , c, , , r] of bars) {
      if (!allDates.has(d)) continue
      if (Math.abs(r) > 0.235) checks.largeMoves.push({ symbol, date: d, change: r })
      if (symbol === 'sh000300') {
        const idx = dates.indexOf(d)
        if (Math.abs(market.close[idx] - c) > 0.011) throw Error('交易日行情和官方指数不符 ' + d)
        checks.quoted++
      }
    }
    if (
      (sectorCodes.includes(symbol) || symbol === 'sh510300') &&
      (!tape.valid[dates.length - 1] || tape.seen.at(-1) < dates.length * 0.98)
    )
      throw Error('基准序列不完整 ' + symbol)
    if (++done % 20 === 0) onProgress('检查日线', done, symbols.length, symbol)
  }
  if (checks.quoted !== dates.length) throw Error('指数交易日数量与行情不一致')
  const actions = Object.groupBy(exchanges, (event) => event.date)
  const panel = { dates, stocks, groups, actions, names, sources, checks }
  const slices = []
  for (const slot of slots) {
    const { signalDate, cut } = slot
    const values = read('values-' + signalDate + '-' + cut)
    const slice = signalSlice(panel, slot, rosterAt(signalDate, history).map(mainland), values)
    for (const row of slice.rows) {
      if (row.values?.name) names[row.symbol] = row.name
      if (row.veto === '估值日收盘无法核对' && stocks[row.symbol].valid[slot.i - 1])
        checks.conflicts.push({
          symbol: row.symbol,
          cut,
          close: stocks[row.symbol].close[slot.i - 1],
          reported: row.values.close,
        })
    }
    onProgress('逐月生成信号', slices.length + 1, slots.length, signalDate)
    slices.push(slice)
  }
  return { manifest, panel, slices }
}
