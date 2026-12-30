import { verifyCutoffs } from './cutoff.mjs'
import { resultId, verificationFor } from './verification.mjs'
import { matchProtocol } from '../../shared/lab/match-protocol.mjs'
import { timingProtocol } from '../../shared/lab/wait-protocol.mjs'
import { timingTest } from '../../shared/lab/timing.mjs'
import { buildStyleReference } from './styles.mjs'
import { join } from 'node:path'
import { writeFileSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { acquire, assemble } from './panel.mjs'
import { atomic, labDir, fingerprint, readObject, validDigest } from './archive.mjs'
import { replay, reduced } from '../../shared/lab/replay.mjs'
import { protocol } from '../../shared/lab/protocol.mjs'
import { frictionLimit, caseFiles } from '../../shared/lab/dossier.mjs'
import { settleForward } from './forward.mjs'
import { researchLedger } from './universe.mjs'

export function auditFile({ manifest, slices }, report) {
  const signals = {}
  for (const slot of slices) {
    signals[slot.signalDate] = {
      picks: Object.keys(slot.targets.primary),
      scores: Object.fromEntries(
        slot.rows.filter((r) => r.score != null).map((r) => [r.symbol, r.score]),
      ),
      quoted: Object.keys(slot.targets.equal).length,
      eligible: slot.quality.eligible,
    }
  }
  return {
    manifest,
    signals,
    protocol: protocol.id,
    returns: Object.fromEntries(
      Object.entries(report.results).map(([k, v]) => [k, v.map((x) => x.gain)]),
    ),
    drawdowns: Object.fromEntries(Object.entries(report.all.stats).map(([k, v]) => [k, v.drawdown])),
  }
}
export function manifestId(manifest) {
  return fingerprint({
    ...(manifest.engine ? { engine: manifest.engine } : {}),
    version: manifest.version,
    rule: manifest.rule,
    ledger: manifest.ledger,
    date: manifest.date,
    hashes: Object.fromEntries(Object.entries(manifest.refs).map(([k, r]) => [k, r.hash])),
  })
}
function prepare(input, report, waiting) {
  const { manifest, panel, slices } = input
  const { results, ...summary } = report
  const cases = caseFiles(input, results)
  const levels = Object.fromEntries(
    ['equal', 'tracker'].map((k) => [k, frictionLimit(panel, slices, report.check.stats[k].total)]),
  )
  const run = manifestId(manifest)
  const source = {
    ...panel.checks,
    objects: Object.keys(manifest.refs).length,
    months: slices.length,
    codes: panel.checks.sourceCounts
      ? Object.keys(panel.stocks).filter((s) => /^(?:sh6|sz[03])/.test(s)).length
      : 0,
    first: slices[0].signalDate,
    latest: slices.at(-1).signalDate,
    original: researchLedger.base,
    rebalances: researchLedger.events.length,
    official: manifest.observed.date,
    blockages: results.primary.flatMap((p) => p.blocked.map((b) => ({ ...b, date: p.start }))),
    conversions: results.equal.flatMap((p) => p.converted),
  }
  return reduced({
    summary: {
      ...summary,
      engine: manifest.engine,
      waiting,
      source,
      levels,
      protocol,
      run,
      asOf: manifest.date,
      created: new Date().toISOString(),
    },
    cases,
  })
}

export function savePacket(directory, packet, manifest, verification) {
  const run = packet.summary.run
  if (!validDigest(run)) throw Error('研究编号不正确')
  if (
    !verification ||
    manifestId(manifest) !== run ||
    verification.run !== run ||
    verification.result !== resultId(packet)
  )
    throw Error('缺少当前研究的复算记录')
  const dir = join(directory, 'runs', run)
  const fresh = !existsSync(join(dir, 'ready.json'))
  if (fresh) {
    atomic(dir, 'manifest.json', JSON.stringify(manifest))
    atomic(dir, 'results.json.gz', gzipSync(JSON.stringify(packet), { level: 6 }))
  }
  const saved = readObject(join(dir, 'results.json.gz'))
  if (saved.summary.run !== run || resultId(saved) !== verification.result)
    throw Error('同一版本的历史复算结果有变化，请检查原始归档')
  atomic(dir, 'verification.json', JSON.stringify(verification))
  if (fresh)
    atomic(
      dir,
      'ready.json',
      JSON.stringify({ run, asOf: saved.summary.asOf, created: saved.summary.created }),
    )
  const current = join(directory, 'latest.json')
  if (!existsSync(current) || readObject(current).date <= packet.summary.asOf)
    atomic(directory, 'latest.json', JSON.stringify({ run, date: packet.summary.asOf }))
  return saved
}
export function readManifest(directory, run) {
  if (!validDigest(run)) throw Error('研究编号不正确')
  const manifest = readObject(join(directory, 'runs', run, 'manifest.json'))
  if (manifestId(manifest) !== run) throw Error('研究清单与版本编号不符')
  return manifest
}
export async function evaluate({
  dir = labDir(),
  onProgress = () => {},
  audit,
  reference,
  save = true,
  ...options
} = {}) {
  const raw = await acquire({ dir, onProgress, ...options })
  // The data-only v1 fingerprint remains reproducible. Include the decision
  // recipe and compatibility revision for new archives.
  const prior = { revision: 3, waiting: fingerprint(timingProtocol) }
  const withMatches = !options.frozen || options.frozen.engine?.revision >= 4
  const engine = withMatches ? { ...prior, revision: 4, matched: fingerprint(matchProtocol) } : prior
  if (options.frozen?.engine && fingerprint(options.frozen.engine) !== fingerprint(engine))
    throw Error('研究方法发生变化，请在原版本中复核')
  if (!options.frozen || options.frozen.engine) raw.manifest.engine = engine
  const input = assemble(raw, onProgress)
  const report = replay(input, onProgress)
  onProgress('核算交易成本临界值', 1, 2, '留后检验')
  const waiting = timingTest(input, onProgress, undefined, withMatches)
  if (audit)
    writeFileSync(audit, JSON.stringify({ ...auditFile(input, report), waiting }), { mode: 0o600 })
  const packet = prepare(input, report, waiting)
  let verification
  if (save || reference) {
    const checked = await verifyCutoffs(
      raw,
      input,
      (n, total, mode) =>
        onProgress(mode ? '逐日核对入场信号' : '逐月截断未来数据', n, total, packet.summary.asOf),
      options.signal,
    )
    verification = verificationFor(packet, checked)
  }
  onProgress('保存可复算研究', 2, 2, packet.summary.asOf)
  if (save && !options.frozen) {
    try {
      await buildStyleReference(dir, raw.dates, { signal: options.signal })
    } catch (e) {
      if (options.signal?.aborted) throw e
      packet.summary.source.styleError = '基金参照保留原日期，请核对数据时点。'
    }
  }
  options.signal?.throwIfAborted()
  const result = save && !options.frozen ? savePacket(dir, packet, input.manifest, verification) : packet
  // A replay or a historical download must never settle live observations.
  if (save && !options.frozen && !options.date) {
    try {
      const issues = settleForward(dir, input.panel, result.summary.run)
      if (issues.length)
        onProgress('部分前瞻批次需要复核', issues.length, issues.length, issues.join('、'))
    } catch {
      onProgress('前瞻目录暂不可用，已保留研究结果', 1, 1, '')
    }
  }
  if (reference) {
    writeFileSync(reference, gzipSync(JSON.stringify(result), { level: 9 }))
    writeFileSync(
      reference.replace(/(?:\.json\.gz)?$/, '-check.json'),
      JSON.stringify(verification, null, 2) + '\n',
    )
  }
  return result.summary
}
