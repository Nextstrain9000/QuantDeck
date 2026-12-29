// Only the public monthly observations and fitted results are written. No portfolios or profiles.
import { parseArgs } from 'node:util'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { research } from '../server/research.mjs'
import { extendedFundHistory } from '../server/markets.mjs'
import { styleReference } from '../server/lab/styles.mjs'
import { styleStudy, returnPanel } from '../shared/style-analysis.mjs'
import { reduced } from '../shared/lab/replay.mjs'
const { values, positionals } = parseArgs({
  options: { out: { type: 'string', default: 'data/verify-style' } },
  allowPositionals: true,
})
const symbols = positionals.length ? positionals : ['110022', '005827', '001186', '000001']
if (symbols.some((code) => !/^\d{6}$/.test(code))) throw Error('请输入六位基金代码')
const reference = styleReference()
mkdirSync(values.out, { recursive: true, mode: 0o700 })
for (const code of symbols) {
  const symbol = 'f' + code
  const path = join(values.out, symbol + '.json')
  try {
    if (existsSync(path)) throw Error('文件已存在，换用新的 --out 目录以保留原样本')
    const d = await research(symbol)
    const bars = await extendedFundHistory(code)
    const style = reduced(styleStudy(d, bars, reference.levels))
    if (style.error) throw Error(style.error)
    const returns = returnPanel(bars, reference.levels, d.timing.date)
    writeFileSync(
      path,
      JSON.stringify({ symbol, reference: reference.hash, asOf: d.timing.date, returns, style }),
      { flag: 'wx', mode: 0o600 },
    )
    console.log(symbol, d.name, '检验月数', style.all.n, '截至', style.all.to)
  } catch (e) {
    console.error(symbol, e.message)
    process.exitCode = 1
  }
}
