// Reproduce the public evidence without starting the UI, a model or a notification worker.
import fs from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { norm } from '../shared/symbol.mjs'
import { noteText } from '../shared/notebook.mjs'
import { commonPositions } from '../shared/positions.mjs'
import path from 'node:path'
// A CLI run must never overwrite an active server's forward scorecards.
process.env.DATA_DIR = path.resolve(process.env.RESEARCH_DATA_DIR || 'data/cli')
const { discover } = await import('../server/discovery.mjs')
const { research } = await import('../server/research.mjs')
const { study } = await import('../server/study.mjs')
import { describeStudy } from '../shared/interpret.mjs'

const flags = process.argv.slice(2)
const raw = flags.filter((v) => !v.startsWith('--'))
const symbols = raw.length ? raw.map(norm) : ['sz000525', 'f110022', 'f005827']
if (symbols.some((x) => !x) || symbols.length > 8)
  throw Error('请指定 1 至 8 个有效代码，场外基金以 f 开头')
const capture = flags.includes('--capture')
if (flags.includes('--scan') || capture) {
  let captured
  const pool = discover(
    'cn',
    capture,
    capture
      ? (prices, history) => {
          captured = {
            version: 1,
            scope: 'cn',
            history,
            prices: Object.fromEntries(
              [...prices].map(([s, bars]) => [
                s,
                Object.fromEntries(bars.map((b) => [b.date, b.price])),
              ]),
            ),
          }
        }
      : null,
  )
  while (pool.busy) await delay(1000)
  if (!pool.audit?.history) throw Error('没有足够的可对齐股票日线')
  if (capture) {
    if (!captured) throw Error('本轮未取得新的排名检验输入，请稍后重试')
    const file = 'cn-' + captured.history.to + '-研究输入.json'
    fs.writeFileSync(file, JSON.stringify(captured), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    console.log('本轮检验输入和汇总已保存在 ' + file + '，仅供本地复核。')
  }
  const h = pool.audit.history
  console.log('沪深 300 价格排名检验 · ' + h.from + ' 至 ' + h.to, h.sources)
  console.log('仅用于回顾现有样本的价格形态，成分偏差和交易成本会影响结果。')
  for (const [name, row] of Object.entries(h.styles)) console.log(name, row.all, row.robustness)
}
const found = []
for (const s of symbols) {
  try {
    const d = await research(s)
    const x = await study(s)
    if (x.symbol !== s || x.date !== d.timing.date) throw Error('标的或日期不一致')
    const text = noteText(d, x, describeStudy('核对盈利、风险和建仓条件', d, x))
    console.log(text + '\n')
    if (flags.includes('--save')) {
      const file = s + '-' + x.date + '-研究记录.txt'
      fs.writeFileSync(file, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    }
    if (x.positions) found.push(x.positions)
  } catch (e) {
    console.error(s, e.code === 'EEXIST' ? '同名文件已存在，未覆盖。' : e.message)
    process.exitCode = 1
  }
}
for (const [i, a] of found.entries())
  for (const b of found.slice(i + 1)) {
    const overlap = commonPositions(a, b)
    if (overlap)
      console.log(
        a.symbol,
        b.symbol,
        overlap.date,
        '已披露权重重合下限',
        overlap.overlap + '%',
        overlap.mutual.map((r) => r.name).join('、'),
      )
  }
