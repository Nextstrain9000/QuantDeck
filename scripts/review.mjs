import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { rank } from '../shared/rank.mjs'
import { themes, diversify, median } from '../shared/insight.mjs'
const file = join(process.env.DATA_DIR || 'data', 'rank-v2', 'cn-signals.json')
let batch
try {
  batch = JSON.parse(readFileSync(file, 'utf8'))
} catch {
  throw Error('请先在同一工作区完成一次沪深 300 扫描')
}
const before = rank(batch.rows, 12, '综合', true, false)
const after = rank(batch.rows, 12, '综合', true, true)
if (after.filter((r) => r.fin && !r.fin.stale).length < 210) throw Error('可用财报不足，暂缓比较')
console.log('# 沪深 300 评分对照\n')
console.log(
  '成分日 ' +
    batch.indexDate +
    '，近一年共同有效样本 ' +
    before.length +
    ' 只。比较使用同一份价格与估值快照，旧模型沿用 0.2 的六项权重。仅在最后一行启用行业轮选。\n',
)
console.log('| 模型 | 前十银行数 | 前十行业数 | 按展示顺序列出的行业 |\n|---|---:|---:|---|')
for (const [name, list] of [
  ['旧综合', before],
  ['新综合', after],
  ['成长', rank(batch.rows, 12, '成长', true, true)],
  ['新综合与行业分散', diversify(after, true)],
]) {
  const top = list.slice(0, 10).map((r) => r.fin?.sector || '未知')
  console.log(
    '| ' +
      name +
      ' | ' +
      top.filter((g) => g === '银行').length +
      ' | ' +
      new Set(top).size +
      ' | ' +
      top.join('、') +
      ' |',
  )
}
console.log('\n## 科技成长候选\n')
const tech = after.filter((r) => themes['科技成长'].test(r.fin?.sector || ''))
console.log(
  '按行业名称归类，近一年榜单有 ' +
    tech.length +
    ' 只科技成长样本。近三个月回报中位数 ' +
    median(tech.map((r) => r.periods[3]?.roi)).toFixed(2) +
    '%，最近一期归母利润同比中位数 ' +
    median(tech.map((r) => r.fin?.growth)).toFixed(2) +
    '%。两项指标的区间不同，利润增速也会受上年基数影响。\n',
)
console.log('## 观察条件\n')
for (const label of ['建仓观察', '补仓观察', '继续观察', '风险复核', '暂停判断'])
  console.log('- ' + label + '共 ' + after.filter((r) => r.action === label).length + ' 只')
console.log(
  '\n评分使用当前样本与已披露财务数据。此表仅展示候选构成和观察条件的变化，未检验未来收益。换一份快照或数据源会改变结果。运行 `node scripts/review.mjs` 可复核当前本地扫描。',
)
