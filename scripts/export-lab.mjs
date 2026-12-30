// Generate deterministic monthly checks from the bundled, public research version only.
// Do not read the user's latest archive, tracked symbols or forward registrations.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { loadPacket } from '../server/lab/views.mjs'

const {
  values: { out, check },
} = parseArgs({
  options: {
    out: { type: 'string', default: 'docs/validation' },
    check: { type: 'boolean', default: false },
  },
})
const { summary: q } = loadPacket('reference')
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(5) : '')
const rows = q.periods.map((p) => ({
  signal: p.signalDate,
  valuation_cut: p.cut,
  start: p.start,
  end: p.stop,
  segment: p.start >= q.check.stats.primary.first ? 'check' : 'early',
  universe: p.quality.total,
  eligible: p.quality.eligible,
  selected: p.quality.chosen,
  styles: p.quality.groups,
  price_coverage_pct: pct(p.quality.prices),
  multiple_coverage_pct: pct(p.quality.valuation),
  net_pct: pct(p.gains.primary),
  equal_net_pct: pct(p.gains.equal),
  etf_pct: pct(p.gains.tracker),
  total_return_index_pct: pct(p.gains.index),
  gross_pct: pct(p.gains.gross),
  double_cost_pct: pct(p.gains.doubled),
  matched_gross_pct: pct(p.gains.matchedGross),
  equal_gross_pct: pct(p.gains.equalGross),
  turnover_pct: pct(p.turnover),
  cost_pct: pct(p.cost),
  blocked: p.blocked,
  stale: p.stale,
  score_rank_ic: p.diagnostic.ic.score,
}))
const waits = q.waiting.periods.flatMap((p) =>
  ['entry', 'add'].map((mode) => {
    const w = p[mode],
      x = w.matched.effects
    const delta = x.cash + x.date + x.style + x.selection - w.difference
    assert.ok(Math.abs(delta) < 0.0000004, p.date + ' ' + mode + ' effect sum')
    assert.equal(w.matched.filled + w.blocked, w.triggered)
    return {
      signal: p.date,
      start: p.start,
      end: p.end,
      segment: p.start >= q.waiting[mode].check.from ? 'check' : 'early',
      mode,
      pairs: p.n,
      skipped: p.skipped,
      span: p.span,
      triggered: w.triggered,
      blocked: w.blocked,
      filled: w.matched.filled,
      fallback: w.matched.fallback,
      missed: w.missed,
      avoided: w.avoided,
      net_next_pct: pct(p.now),
      net_fixed_pct: pct(p.fixed),
      net_wait_pct: pct(w.mean),
      wait_minus_next_pp: pct(w.difference),
      wait_minus_fixed_pp: pct(w.againstFixed),
      mean_exposure_days: w.days,
      cash_pp: pct(x.cash),
      date_pp: pct(x.date),
      style_pp: pct(x.style),
      selection_pp: pct(x.selection),
      per_fill_selection_pp: pct(w.matched.perFill),
    }
  }),
)
for (const segment of ['early', 'check', 'all']) {
  const selected = rows.filter((x) => segment === 'all' || x.segment === segment)
  assert.equal(selected.length, q[segment].stats.primary.count)
  const compounded = selected.reduce((v, r) => v * (1 + Number(r.net_pct) / 100), 1) - 1
  assert.ok(Math.abs(compounded - q[segment].stats.primary.total) < 0.00001)
  for (const mode of ['entry', 'add']) {
    const months = waits.filter((r) => r.mode === mode && (segment === 'all' || r.segment === segment))
    const summary = q.waiting[mode][segment]
    assert.equal(
      months.reduce((s, r) => s + r.pairs, 0),
      summary.pairs,
    )
    const spread = months.reduce((s, r) => s + Number(r.wait_minus_next_pp), 0) / months.length
    assert.ok(Math.abs(spread - summary.difference * 100) < 0.00002)
  }
}
if (!check) mkdirSync(out, { recursive: true })
for (const [file, values] of [
  ['strategy-months.csv', rows],
  ['entry-months.csv', waits],
]) {
  const fields = Object.keys(values[0])
  const contents =
    [fields.join(','), ...values.map((v) => fields.map((k) => v[k] ?? '').join(','))].join('\n') + '\n'
  if (check)
    assert.ok(
      readFileSync(join(out, file), 'utf8') === contents,
      file + ' differs from the reference packet',
    )
  else writeFileSync(join(out, file), contents)
  console.log(check ? 'verified' : 'exported', file, values.length)
}
console.log(q.asOf, q.run)
