// QD-CHANGE-01. This explains the score at two observations, never future returns.
import { buildTargets } from './cross-section.mjs'
import { protocol } from './protocol.mjs'
import { pct, round } from './stats.mjs'

export const components = Object.freeze({
  quality: '盈利质量',
  momentum: '中期动量',
  value: '盈利收益率',
  safety: '下行风险控制',
})
const available = (r) => !!r && Number.isFinite(r.score)
const rawRow = (r) => ({
  symbol: r.symbol,
  group: r.group,
  hasPrice: r.hasPrice,
  block: r.block,
  veto: r.veto,
  profitability: r.profitability,
  conversion: r.conversion,
  earningsYield: r.pe > 0 ? 1 / r.pe : null,
  momentum: r.momentum,
  downside: r.downside,
})
function recompute(rows) {
  const raw = rows.map(rawRow)
  buildTargets(raw)
  return raw
}
function canReplay(rows) {
  const rebuilt = recompute(rows)
  return rows.every((r, i) => {
    const x = rebuilt[i]
    return (
      !!r.selected === !!x.selected &&
      r.rank === x.rank &&
      !!r.limited === !!x.limited &&
      available(r) === available(x) &&
      (!available(r) ||
        (Math.abs(r.score - x.score) < 1e-7 &&
          Object.keys(components).every((k) => Math.abs(r.factors?.[k] - x.factors[k]) < 1e-7)))
    )
  })
}
function explain(r) {
  if (!r) return '不在当期成分中'
  if (r.block || r.veto) return r.block || r.veto
  if (!available(r)) return '不可评分'
  return r.selected ? '入选' : r.limited ? '同风格名额已满' : '未到入选线'
}
function point(r) {
  if (!r) return null
  return {
    group: r.group,
    rank: r.rank ?? null,
    score: pct(r.score, 5),
    selected: !!r.selected,
    state: explain(r),
    cutoff: pct(r.cutoff, 5),
    peer: r.peer,
    styleRank: r.styleRank ?? null,
    pe: r.pe,
    profitability: r.profitability,
    conversion: r.conversion,
    downside: r.downside,
    momentum: r.momentum,
  }
}
function crossed(universe, replacement) {
  const idx = universe.findIndex((r) => r.symbol === replacement.symbol)
  const rows = universe.slice()
  rows[idx] = replacement
  const r = recompute(rows)[idx]
  return { rank: r.rank, score: pct(r.score, 5), selected: !!r.selected }
}

function rowChange(before, after, older, newer, reproducible) {
  const a = point(before),
    d = point(after),
    row = after || before
  const status =
    !a?.selected && d?.selected
      ? 'entered'
      : a?.selected && !d?.selected
        ? 'exited'
        : a?.selected
          ? 'kept'
          : 'other'
  const result = { symbol: row.symbol, name: row.name, status, before: a, after: d }
  if (!available(before) || !available(after))
    return { ...result, reason: '成分或评分资格不齐，无法拆分分数变化' }
  const delta = round(d.score - a.score, 5)
  const factors = Object.entries(components)
    .map(([key, label]) => ({
      key,
      label,
      points: pct(protocol[key] * (after.factors[key] - before.factors[key]), 5),
    }))
    .sort((l, r) => Math.abs(r.points) - Math.abs(l.points))
  if (!reproducible)
    return { ...result, delta, factors, reason: '存档精度不足以重现原有评分或名次，未进行交叉复算' }
  const ownOnly = crossed(older, after)
  const peersOnly = crossed(newer, before)
  const own = round((ownOnly.score - a.score + (d.score - peersOnly.score)) / 2, 6)
  const peers = round(delta - own, 6)
  return { ...result, delta, factors, split: { ownOnly, peersOnly, own, peers } }
}

export function moves(older, newer) {
  const index = (items) => {
    const map = new Map(items.map((r) => [r.symbol, r]))
    if (map.size !== items.length || map.size !== 300) throw Error('每期都需 300 只不重复的成分')
    return map
  }
  const first = index(older.rows),
    last = index(newer.rows)
  const reproducible = canReplay(older.rows) && canReplay(newer.rows)
  const codes = new Set([...first.keys(), ...last.keys()])
  const rows = Array.from(codes, (code) =>
    rowChange(first.get(code), last.get(code), older.rows, newer.rows, reproducible),
  )
  const order = { entered: 0, exited: 1, kept: 2, other: 3 }
  rows.sort(
    (l, r) =>
      order[l.status] - order[r.status] ||
      (l.after?.rank ?? l.before?.rank ?? 999) - (r.after?.rank ?? r.before?.rank ?? 999) ||
      l.symbol.localeCompare(r.symbol),
  )
  return {
    reproducible,
    before: older.date,
    after: newer.date,
    fromCut: older.cut,
    toCut: newer.cut,
    counts: Object.fromEntries(
      Object.keys(order).map((k) => [k, rows.filter((r) => r.status === k).length]),
    ),
    rows,
  }
}
