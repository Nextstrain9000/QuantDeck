import { parseArgs } from 'node:util'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { labDir, readObject } from '../server/lab/archive.mjs'
import { readManifest } from '../server/lab/engine.mjs'
import { acquire, assemble } from '../server/lab/panel.mjs'
import { verifyCutoffs } from '../server/lab/cutoff.mjs'

const { values: args } = parseArgs({
  options: {
    dir: { type: 'string' },
    run: { type: 'string' },
    out: { type: 'string' },
    check: { type: 'string' },
  },
})
const dir = args.dir || labDir()
const run = args.run || readObject(join(dir, 'latest.json')).run
const frozen = readManifest(dir, run)
const raw = await acquire({ dir, frozen })
const result = await verifyCutoffs(raw, assemble(raw), (n, total, phase) => {
  if (n % 20 === 0 || n === total) console.log(phase ? '逐日复算' : '截止日复算', n + '/' + total)
})
const { results, ...stats } = result
const data = JSON.stringify({ version: 1, run, asOf: frozen.date, ...stats, results }, null, 2) + '\n'
if (args.check && data !== readFileSync(args.check, 'utf8')) throw Error('逐期记录与指定基线不一致')
if (args.out) writeFileSync(args.out, data, { mode: 0o600, flag: 'wx' })
console.log('已核对', run, stats)
