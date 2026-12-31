import { readVerification, reference, previous } from './verification.mjs'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readObject, labDir, validDigest } from './archive.mjs'
import { adviceGuard, experience, rationale } from '../../shared/lab/dossier.mjs'
import { protocol } from '../../shared/lab/protocol.mjs'

const { run: referenceRun, asOf: referenceDate } = reference.proof
const { run: previousRun, asOf: previousDate } = previous.proof
let cache
export function clearPacketCache() {
  cache = undefined
}
export function loadPacket(requested = null, dir = labDir()) {
  const index = join(dir, 'latest.json')
  const active = !requested && existsSync(index) ? readObject(index) : null
  const key = requested || (active && active.date >= referenceDate ? active.run : 'reference')
  if (!(key === 'reference' || validDigest(key))) throw Error('无效研究版本')
  const local = key !== 'reference' && join(dir, 'runs', key, 'results.json.gz')
  const localResult = !!(local && existsSync(local))
  const path = localResult ? local : key === previousRun ? previous.path : reference.path
  if (cache?.path !== path) {
    const data = readObject(path)
    if (
      data?.summary?.protocol?.id !== protocol.id ||
      !data.cases?.[data.summary.asOf] ||
      !validDigest(data.summary.run)
    )
      throw Error('策略研究版本不兼容')
    const source = localResult ? 'local' : 'reference'
    const verification = readVerification({ ...data, source }, dir)
    cache = { path, data, verification }
  }
  if (key !== 'reference' && key !== cache.data.summary.run) throw Error('所选研究版本不可用')
  return {
    ...cache.data,
    verification: cache.verification,
    source: localResult ? 'local' : 'reference',
  }
}
export function outdated(date, now = Date.now()) {
  const elapsed = now - Date.parse(date + 'T15:00:00+08:00')
  return !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 7 * 86400000
}
export function versions(dir = labDir()) {
  const folder = join(dir, 'runs')
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter(validDigest)
    .flatMap((key) => {
      try {
        return [readObject(join(folder, key, 'ready.json'))]
      } catch {
        return []
      }
    })
    .sort((a, b) => b.created.localeCompare(a.created))
    .slice(0, 30)
}
export function labInfo(run = null) {
  const { summary, source, cases, verification } = loadPacket(run)
  const available = versions()
  if (!available.some((v) => v.run === previousRun))
    available.push({ run: previousRun, asOf: previousDate, created: '', bundled: true })
  return {
    ...summary,
    origin: source,
    verification,
    stale: outdated(summary.asOf),
    dates: Object.keys(cases),
    versions: available,
    reference: { run: referenceRun, asOf: referenceDate },
  }
}
export function securityView(symbol, run = null) {
  const { summary, cases, source } = loadPacket(run)
  const latest = cases[summary.asOf]
  const row = latest.rows.find((r) => r.symbol === symbol)
  const past = experience(cases, symbol)
  const boundary = row?.peer && latest.rows.find((r) => r.symbol === row.peer)
  const stale = outdated(summary.asOf)
  return {
    symbol,
    run: summary.run,
    protocol: protocol.id,
    origin: source,
    asOf: summary.asOf,
    cut: latest.cut,
    stale,
    verdict: summary.verdict.state,
    summary: summary.verdict.summary,
    action: adviceGuard(summary.verdict, row, latest.preview, stale),
    included: !!row,
    row: row || null,
    why: row ? rationale(row) : null,
    experience: past,
    boundary: boundary ? { symbol: boundary.symbol, name: boundary.name, score: boundary.score } : null,
  }
}
// Sent only with the requested instrument. Historical ranking is never a general trading instruction.
export function waitingContext() {
  try {
    const { summary } = loadPacket()
    const rule = summary.waiting?.entry?.check
    if (!rule) return null
    return {
      id: summary.waiting.protocol.id,
      asOf: summary.asOf,
      from: rule.from,
      to: rule.to,
      months: rule.months,
      pairs: rule.pairs,
      passed: rule.passed,
      meanPoints: +(rule.difference * 100).toFixed(3),
      ci: rule.ci?.map((x) => +(x * 100).toFixed(3)),
      reached: rule.reached,
      styleControl: rule.matched
        ? {
            selectionContributionPoints: +(100 * rule.matched.effects.selection).toFixed(3),
            assessment: rule.matched.statement,
          }
        : undefined,
      missed: rule.missed,
      avoided: rule.avoided,
      universe: '沪深 300 当期成分，月末等待站回均线与下一收盘直接观察相比，非单一标的',
    }
  } catch {
    return null
  }
}
export function securityBrief(symbol) {
  if (!/^(sh6|sz[03])\d{5}$/.test(symbol)) return null
  try {
    const entry = securityView(symbol)
    const r = entry.row
    return {
      rule: entry.protocol,
      asOf: entry.asOf,
      valuationDate: entry.cut,
      stale: entry.stale,
      status: entry.summary,
      guidance: entry.action,
      member: entry.included,
      waiting: entry.included ? waitingContext() : undefined,
      preview: r
        ? {
            rank: r.rank,
            style: r.group,
            selected: r.selected,
            reason: entry.why?.decision,
            drivers: r.factors,
          }
        : undefined,
      selectedMonths: entry.experience.count,
      medianRelativePct: entry.experience.count ? +(entry.experience.median * 100).toFixed(2) : null,
    }
  } catch {
    return null
  }
}
