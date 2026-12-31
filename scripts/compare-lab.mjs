// Offline only. Never saves a packet, creates a registration or invokes a model.
import { parseArgs } from 'node:util'
import { writeFileSync } from 'node:fs'
import { validDigest, labDir } from '../server/lab/archive.mjs'
import { loadPacket } from '../server/lab/views.mjs'
import { compareArchived } from '../server/lab/changes.mjs'
const { values: options } = parseArgs({
  options: {
    dir: { type: 'string' },
    from: { type: 'string', default: 'month' },
    run: { type: 'string' },
    out: { type: 'string' },
  },
})
const dir = options.dir || labDir()
if (!['reference', 'month'].includes(options.from) && !validDigest(options.from))
  throw Error('对照起点须为 month、reference 或研究编号')
const run = options.run || loadPacket(null, dir).summary.run
const report = compareArchived(options.from, run, dir)
console.log(report.id, report.before, '→', report.after, report.counts)
if (report.history) {
  const { changed, ...stats } = report.history
  console.log('历史差异', stats)
  console.log('行情输入', report.sources.state, report.sources.closes ?? '—')
}
for (const r of report.rows.filter((r) => ['entered', 'exited'].includes(r.status))) {
  console.log(
    r.symbol,
    r.name,
    r.status,
    '名次',
    r.before?.rank ?? '—',
    '→',
    r.after?.rank ?? '—',
    r.split ? '本股贡献 ' + r.split.own + ' 分，其他成分 ' + r.split.peers + ' 分' : r.reason,
  )
}
if (options.out)
  writeFileSync(options.out, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
