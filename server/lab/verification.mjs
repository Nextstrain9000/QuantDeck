import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { fingerprint, labDir, readObject, validDigest } from './archive.mjs'

const publicPackets = ['reference', 'previous'].map((key) => {
  const proof = readObject(fileURLToPath(new URL(key + '-check.json', import.meta.url)))
  return { key, proof, path: fileURLToPath(new URL(key + '.json.gz', import.meta.url)) }
})
export const [reference, previous] = publicPackets
// The same run can be rebuilt locally. Generation time and a failed refresh
// of an unrelated fund benchmark must not change the stock research identity.
export function resultId({ summary, cases }) {
  const { created, source, ...rest } = summary
  const { styleError, ...market } = source
  return fingerprint({ summary: rest, market, cases })
}
function checkTotals(summary, count) {
  const waiting = summary.waiting
  if (
    !waiting ||
    count.months !== summary.source.months ||
    count.observed !== 300 * count.months ||
    count.waitingMonths !== waiting.periods.length ||
    count.pairs !== waiting.entry.all.pairs ||
    count.skipped !== waiting.entry.all.skipped ||
    count.entry !== waiting.entry.all.reached ||
    count.add !== waiting.add.all.reached
  )
    throw Error('复算样本数或入场次数与研究结果不符')
}
export function verificationFor(packet, validation) {
  const { results, ...counts } = validation
  const { summary } = packet
  checkTotals(summary, counts)
  if (
    results.length !== counts.months ||
    results.at(-1).date !== summary.asOf ||
    results.some((r) => !validDigest(r.signal) || !packet.cases[r.date]) ||
    new Set(results.map((r) => r.date)).size !== counts.months ||
    waitingDates(summary).some((d) => !validDigest(results.find((r) => r.date === d)?.timing))
  )
    throw Error('缺少逐期截断或逐日入场复算记录')
  return {
    version: 1,
    run: summary.run,
    asOf: summary.asOf,
    ...counts,
    checkId: fingerprint(results),
    result: resultId(packet),
  }
}
function waitingDates(summary) {
  return summary.waiting.periods.map((p) => p.date)
}
export function readVerification(packet, dir = labDir()) {
  const { summary } = packet
  if (!validDigest(summary.run)) throw Error('研究版本异常')
  const local = join(dir, 'runs', summary.run, 'verification.json')
  const available = packet.source !== 'reference' && existsSync(local)
  const receipt = available
    ? readObject(local)
    : publicPackets.find((p) => p.proof.run === summary.run)?.proof
  if (!available && !receipt) return null
  if (
    receipt.version !== 1 ||
    receipt.run !== summary.run ||
    receipt.asOf !== summary.asOf ||
    !validDigest(receipt.checkId) ||
    receipt.result !== resultId(packet)
  )
    throw Error('研究版本与复算记录不一致，请重新更新研究')
  checkTotals(summary, receipt)
  return receipt
}
