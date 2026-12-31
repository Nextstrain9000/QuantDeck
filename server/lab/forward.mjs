import { existsSync, linkSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { atomic, fingerprint, readObject, validDigest } from './archive.mjs'
import { inputDigests, checkReceipt, checkedProgress, progressReceipt } from './forward-check.mjs'
import { ymd } from './market.mjs'
import { marketCut } from './panel.mjs'
import { protocol } from '../../shared/lab/protocol.mjs'
import { emptyBook, simulatePeriod } from '../../shared/lab/portfolio.mjs'
import { mean } from '../../shared/lab/stats.mjs'

export const followRule = Object.freeze({
  id: 'QD-FWD-01',
  signal: protocol.id,
  horizons: Object.freeze([5, 20, 60]),
  primary: 20,
  buy: protocol.buyFee,
  sell: protocol.sellFee,
  capacity: protocol.capacity,
  calendar: 'Asia/Shanghai',
})
const folder = (dir) => join(dir, 'forward')
const monthKey = (date) => date.slice(0, 7)
const lockName = (key) => key + '.lock.json'
const markName = (key, h) => key + '.' + h + '.json'
const progressName = (key) => key + '.progress.json'
const envelope = (value) => ({ value, digest: fingerprint(value) })
function verified(path) {
  const { value, digest } = readObject(path)
  if (!validDigest(digest) || digest !== fingerprint(value)) throw Error('记录摘要不一致')
  return { value, digest }
}
// Link a fully written file, so even two processes racing to record the same month
// cannot replace an earlier registration or turn a partial file into evidence.
function once(dir, name, value) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = join(dir, randomUUID() + '.part')
  try {
    writeFileSync(tmp, JSON.stringify(envelope(value)), { flag: 'wx', mode: 0o600 })
    linkSync(tmp, join(dir, name))
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
  return verified(join(dir, name))
}
function periods(dir) {
  return !existsSync(dir)
    ? []
    : readdirSync(dir)
        .filter((f) => /^\d{4}-(0[1-9]|1[012])\.lock\.json$/.test(f))
        .map(monthKey)
        .sort()
        .reverse()
}
function latest(packet, now) {
  const { run, asOf, protocol: method } = packet.summary
  const slice = packet.cases[asOf]
  if (!validDigest(run) || method.id !== protocol.id || fingerprint(method) !== fingerprint(protocol))
    return '研究规则已变化，请更新研究'
  if (asOf !== marketCut(now) || !slice?.preview || slice.date !== asOf || slice.entry || slice.stop)
    return '请先更新至最近一个已收盘工作日的预览'
  const picks = slice.rows.filter((r) => r.selected)
  if (
    !slice.quality?.pass ||
    slice.rows.length !== 300 ||
    new Set(slice.rows.map((r) => r.symbol)).size !== 300 ||
    picks.length !== protocol.capacity ||
    picks.some((r) => !r.hasPrice || !Number.isFinite(r.score)) ||
    slice.rows.filter((r) => r.hasPrice).length < 300 * protocol.minQuoteCoverage
  )
    return '当前行情、估值或入选数量不足，暂缓锁定'
  const receipt = packet.verification
  if (
    receipt?.run !== run ||
    receipt.asOf !== asOf ||
    !validDigest(receipt.result) ||
    !validDigest(receipt.checkId)
  )
    return '本次研究缺少匹配的复算记录，请更新研究后再登记'
  return null
}
export function lockForward(dir, packet, run, now = Date.now()) {
  if (run !== packet.summary.run) throw Error('只能锁定当前最新研究，请重新读取')
  const problem = latest(packet, now)
  if (problem) throw Error(problem)
  const { asOf, verdict } = packet.summary
  const slice = packet.cases[asOf],
    day = ymd(now),
    month = monthKey(day)
  const picks = slice.rows
    .filter((r) => r.selected)
    .map(({ symbol, name, rank, score, group, close }) => ({ symbol, name, rank, score, group, close }))
  const peers = slice.rows.filter((r) => r.hasPrice).map((r) => r.symbol)
  const data = {
    rule: followRule,
    run,
    day,
    month,
    lockedAt: new Date(now).toISOString(),
    asOf,
    cut: slice.cut,
    verdict: verdict.summary,
    verification: { checkId: packet.verification.checkId, result: packet.verification.result },
    picks,
    peers,
  }
  const stored = once(folder(dir), lockName(month), data)
  if (stored.value.run !== run) throw Error('本月已有锁定记录，不能替换')
  return stored
}
function readBatch(base, month) {
  const lock = verified(join(base, lockName(month)))
  if (
    lock.value.month !== month ||
    monthKey(lock.value.day) !== month ||
    fingerprint(lock.value.rule) !== fingerprint(followRule)
  )
    throw Error('登记批次或规则已变化')
  const marks = []
  for (const h of followRule.horizons) {
    const filename = join(base, markName(month, h))
    if (!existsSync(filename)) continue
    const mark = verified(filename)
    if (
      mark.value.h !== h ||
      mark.value.lock !== lock.digest ||
      marks.length !== followRule.horizons.indexOf(h)
    )
      throw Error('前瞻窗口记录缺失或错位')
    marks.push(mark)
  }
  const file = join(base, progressName(month))
  const progress = checkedProgress(existsSync(file) ? readObject(file) : null, lock)
  return { lock, marks, progress }
}
const weights = (symbols) => Object.fromEntries(symbols.map((s) => [s, 1 / symbols.length]))
function outcome(tape, start, h, lock) {
  const stop = start + h
  const { picks, peers } = lock.value
  const trial = (targets, cost) => simulatePeriod(emptyBook(), tape, targets, start, stop, cost)
  for (const s of [...peers, 'sh510300', 'H00300']) {
    const series = tape.stocks[s]
    if (!series || series.valid.length <= stop) throw Error('前瞻对照缺少行情序列')
    if ((s === 'sh510300' || s === 'H00300') && !series.valid.slice(start, stop + 1).every(Boolean))
      throw Error('前瞻基准行情缺失')
  }
  const selected = trial(weights(picks.map((r) => r.symbol)), 1),
    pool = trial(weights(peers), 1)
  const tracker = trial({ sh510300: 1 }, 0),
    index = trial({ H00300: 1 }, 0)
  return {
    h,
    lock: lock.digest,
    start: tape.dates[start],
    stop: tape.dates[stop],
    calendar: fingerprint(tape.dates.slice(start, stop + 1)),
    gain: selected.gain,
    equal: pool.gain,
    tracker: tracker.gain,
    index: index.gain,
    relative: selected.gain - pool.gain,
    cost: selected.cost,
    blocked: selected.blocked,
    unfilled: pool.blocked.length,
    carried: selected.stale,
    peerCarried: pool.stale,
    converted: selected.converted,
    inputs: inputDigests(tape, start, stop, peers),
  }
}
function settle(base, month, panel, run, now) {
  const { lock, marks, progress } = readBatch(base, month)
  const { day, asOf } = lock.value,
    { dates } = panel,
    last = dates.at(-1)
  if (last <= day || last < progress?.asOf || last > marketCut(now)) return
  const start = dates.findIndex((d) => d > day)
  const status = {
    lock: lock.digest,
    asOf: last,
    start: marks[0]?.value.start ?? progress?.start ?? null,
    elapsed: progress?.elapsed ?? 0,
    run,
    reviews: [],
    legacy: marks.filter((m) => !m.value.inputs).map((m) => m.value.h),
    lastIssue: progress?.lastIssue,
  }
  try {
    if (
      start <= 0 ||
      !dates.includes(asOf) ||
      start - dates.indexOf(asOf) > 2 ||
      (status.start && status.start !== dates[start])
    )
      throw Error('登记附近的交易日历已变化')
    status.start = dates[start]
    status.elapsed = dates.length - 1 - start
    if (marks.some((mark) => mark.value.stop > last || mark.value.h > status.elapsed))
      throw Error('已结算窗口的交易日历不完整')
    // Validate all existing windows first, even after all three have matured.
    // An unresolved difference may not silently change a receipt or unlock another horizon.
    for (const mark of marks) {
      const revised = checkReceipt(mark, outcome(panel, start, mark.value.h, lock))
      if (revised) status.reviews.push(revised)
    }
    if (status.reviews.length) throw Error('既有窗口数据已修订，保留原值并暂停后续结算')
    for (const h of followRule.horizons.slice(marks.length)) {
      if (status.elapsed < h) break
      const result = outcome(panel, start, h, lock)
      const found = once(base, markName(month, h), {
        ...result,
        run,
        measuredAt: new Date(now).toISOString(),
      })
      const revised = checkReceipt(found, result)
      if (revised) {
        status.reviews.push(revised)
        throw Error('已保存的结果与当前数据不一致，请复核')
      }
    }
  } catch (e) {
    status.error = e.code ? '前瞻结果写入失败，请检查存储空间' : e.message
  }
  if (status.error) status.lastIssue = { asOf: last, run, error: status.error, reviews: status.reviews }
  atomic(base, progressName(month), progressReceipt(status))
  return status.error
}
export function settleForward(dir, panel, run, now = Date.now()) {
  const base = folder(dir)
  const issues = []
  for (const month of periods(base)) {
    try {
      if (settle(base, month, panel, run, now)) issues.push(month)
    } catch {
      issues.push(month)
    }
  }
  return issues
}
export function forwardReport(dir, packet, now = Date.now()) {
  const base = folder(dir)
  const keys = periods(base)
  const records = [],
    broken = []
  for (const month of keys) {
    try {
      records.push(readBatch(base, month))
    } catch {
      broken.push(month)
    }
  }
  const aggregate = followRule.horizons.map((h) => {
    const data = records.flatMap((r) => r.marks.map((m) => m.value).filter((m) => m.h === h))
    const underReview = records.filter(
      (r) =>
        r.marks.some((m) => m.value.h === h) &&
        r.progress?.error &&
        (!r.progress.reviews?.length || r.progress.reviews.some((d) => d.h === h)),
    ).length
    return {
      h,
      underReview,
      count: data.length,
      mean: data.length ? mean(data.map((m) => m.relative)) : null,
      wins: data.filter((m) => m.relative > 0).length,
    }
  })
  const month = monthKey(ymd(now))
  return {
    rule: followRule,
    run: packet.summary.run,
    asOf: packet.summary.asOf,
    month,
    records,
    aggregate,
    broken,
    reason: keys.includes(month) ? '本月已锁定，下月可登记新批次' : latest(packet, now),
  }
}
