import { protocol } from './protocol.mjs'
import { mean, compound, quantile } from './stats.mjs'
import { simulate } from './portfolio.mjs'

const label = { quality: '盈利质量', momentum: '中期动量', value: '盈利收益率', safety: '下行风险控制' }
export function rationale(r) {
  if (r.block || r.veto) return { decision: r.block || r.veto }
  if (!r.factors) return { decision: '资料不足' }
  const drivers = Object.entries(r.factors)
    .map(([key, v]) => ({ key, label: label[key], edge: (v - 0.5) * protocol[key] }))
    .sort((a, b) => b.edge - a.edge)
  return {
    decision: r.selected ? '纳入研究样本' : r.limited ? '同风格达到上限' : '未到入选线',
    gain: drivers[0].edge > 0 ? drivers[0] : null,
    drag: drivers.at(-1).edge < 0 ? drivers.at(-1) : null,
    distance: r.cutoff != null ? r.score - r.cutoff : null,
  }
}
export function frictionLimit(panel, slices, threshold, first = protocol.checkFrom) {
  const slots = slices.filter((s) => !s.preview)
  function measured(scale) {
    return compound(
      simulate(panel, slots, { costFactor: scale })
        .filter((r) => r.start >= first)
        .map((r) => r.gain),
    )
  }
  if (measured(0) <= threshold) return 0
  if (measured(4) > threshold) return null
  let low = 0,
    high = 4
  for (let i = 0; i < 15; i++) {
    const middle = (low + high) / 2
    if (measured(middle) > threshold) low = middle
    else high = middle
  }
  return low
}
function forward(panel, row, start, end) {
  const x = panel.stocks[row.symbol]
  if (!(x?.valid[start] && x.valid[end])) return null
  return x.chain[end] / x.chain[start] - 1
}
export function compactRow(row) {
  const {
    symbol,
    name,
    score,
    rank,
    selected = false,
    limited,
    group,
    fit,
    block,
    veto,
    styleRank,
    peer,
    cutoff,
    factors,
    bucket,
    close,
    values: v,
    downside,
    momentum,
    conversion,
    cashNeutral,
    profitability,
    hasPrice,
  } = row
  return {
    symbol,
    name,
    group,
    rank,
    selected,
    limited,
    score,
    fit,
    block,
    veto,
    styleRank,
    peer,
    cutoff,
    factors,
    bucket,
    close,
    downside,
    momentum,
    conversion,
    cashNeutral,
    profitability,
    hasPrice,
    pe: v?.pe,
    pb: v?.pb,
    pcf: v?.pcf,
    industry: v?.industry,
  }
}
export function caseFiles({ panel, slices }, results) {
  const items = {}
  for (const [k, slot] of slices.entries()) {
    const main = results.primary[k]
    const start = slot.i + 1,
      end = main ? slices[k + 1].i + 1 : null
    const rows = slot.rows
      .map((r) => ({
        ...compactRow(r),
        outcome: main ? forward(panel, r, start, end) : undefined,
        held: main?.weights[r.symbol],
        contribution: main?.contribution[r.symbol],
      }))
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || a.symbol.localeCompare(b.symbol))
    const misses = main
      ? rows
          .filter((r) => !r.selected && r.outcome != null && r.hasPrice)
          .sort((a, b) => b.outcome - a.outcome)
          .slice(0, 5)
      : []
    const gone = main
      ? Object.entries(main.contribution)
          .filter(([s]) => !slot.rows.some((r) => r.symbol === s))
          .map(([symbol, contribution]) => ({ symbol, contribution }))
      : undefined
    items[slot.signalDate] = {
      date: slot.signalDate,
      cut: slot.cut,
      entry: slot.entry,
      stop: main?.stop,
      preview: slot.preview,
      quality: slot.quality,
      groups: slot.trends,
      rows,
      missed: misses.map((r) => r.symbol),
      blocked: main?.blocked,
      carried: gone,
      cost: main?.cost,
      turnover: main?.turnover,
      net: main?.gain,
      equal: results.equal[k]?.gain,
    }
  }
  return items
}
// The reference for a symbol is built from all completed months only.
// Outcomes are non-independent observations, never presented as a forecast probability.
export function experience(cases, symbol) {
  const groups = []
  for (const record of Object.values(cases)) {
    if (!record.stop) continue
    const row = record.rows.find((x) => x.symbol === symbol)
    if (row?.selected && Number.isFinite(row.outcome)) {
      groups.push({
        date: record.date,
        rank: row.rank,
        outcome: row.outcome,
        relative: row.outcome - record.equal,
      })
    }
  }
  if (!groups.length) return { count: 0 }
  return {
    count: groups.length,
    median: quantile(
      groups.map((x) => x.relative),
      0.5,
    ),
    wins: groups.filter((x) => x.relative > 0).length,
    mean: mean(groups.map((x) => x.relative)),
    last: groups.at(-1),
    observations: groups,
  }
}
export function adviceGuard(verdict, row, preview, stale = false) {
  if (stale) return '资料已滞后，先刷新并核对日期。'
  if (!row) return '不在该期沪深 300 样本，不套用这条规则。'
  if (row.block || row.veto) return '先排查' + (row.block || row.veto) + '，本期不纳入。'
  if (!row.selected)
    return row.limited ? '同风格集中度达到上限，保留作对照。' : '仅作同组对照，本期未入选。'
  if (verdict.state !== 'qualified') return '这条策略没有通过验证，只核对公司证据，不提示建仓或补仓。'
  return preview
    ? '盘后预览尚未形成月末信号，仅供复核。'
    : '进入待复核名单，先查新财报、估值和未披露风险。'
}
