import { parseArgs } from 'node:util'
import { existsSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile('.env')
const { labDir } = await import('../server/lab/archive.mjs')
const { evaluate, readManifest } = await import('../server/lab/engine.mjs')
const { values: options } = parseArgs({
  options: {
    date: { type: 'string' },
    audit: { type: 'string' },
    reference: { type: 'string' },
    replay: { type: 'string' },
    dir: { type: 'string' },
  },
})
const dir = options.dir || labDir()
const frozen = options.replay ? readManifest(dir, options.replay) : null
const onProgress = (phase, done, total, key) => {
  if (done === 0 || done === total || done % 25 === 0) console.log(phase, done + '/' + total, key)
}
try {
  const summary = await evaluate({ ...options, dir, frozen, onProgress, save: !frozen })
  console.log(summary.protocol.id, summary.asOf, summary.run)
  if (options.replay && options.replay !== summary.run) throw Error('复核指纹与归档不一致')
  console.log(summary.verdict.summary)
  for (const key of ['early', 'check', 'all']) {
    const { primary, equal, tracker } = summary[key].stats
    console.log(
      key,
      primary.first,
      primary.last,
      primary.count,
      '月',
      '策略',
      (primary.total * 100).toFixed(2) + '%',
      '等权',
      (equal.total * 100).toFixed(2) + '%',
      'ETF',
      (tracker.total * 100).toFixed(2) + '%',
    )
  }
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
