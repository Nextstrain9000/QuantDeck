import { rank } from '../shared/rank.mjs'
import { diversify, themes } from '../shared/insight.mjs'
export const shDay = (ms) => new Date(ms + 28800000).toISOString().slice(0, 10)
export function due(now, last) {
  const local = new Date(now + 28800000)
  return (
    local.getUTCDay() >= 1 &&
    local.getUTCDay() <= 5 &&
    local.getUTCHours() * 60 + local.getUTCMinutes() >= 990 &&
    shDay(now) !== last
  )
}
export function briefing(batch, now) {
  const date = shDay(now)
  if (!batch.updated || batch.busy || batch.error || batch.total !== 300 || !due(now, '')) return
  const list = rank(batch.rows, 12, '综合', true, true).filter(
    (r) => r.date === date && r.fin && !r.fin.stale && r.action,
  )
  if (list.length < batch.total * 0.7) return
  const pick = ({ name, symbol, fin, score, action, near, dd, sharpe, roi }) => ({
    name,
    symbol,
    sector: fin.sector,
    period: fin.period,
    roe: fin.roe,
    profitGrowth: fin.growth,
    score,
    action,
    near,
    periodMaxDrawdownPct: dd,
    sharpe,
    roi,
  })
  const entries = diversify(
    list.filter((r) => r.action === '建仓观察'),
    true,
  )
  const adds = diversify(
    list.filter((r) => r.action === '补仓观察'),
    true,
  )
  const risks = list.filter((r) => r.action === '风险复核')
  const tech = diversify(
    rank(batch.rows, 12, '成长', true, true).filter(
      (r) => r.date === date && r.fin && !r.fin.stale && themes['科技成长'].test(r.fin.sector),
    ),
    true,
  )
  const evidence = {
    date,
    scope: '沪深 300 当日有效样本 · 近1年',
    coverage: list.length,
    entries: entries.slice(0, 3).map(pick),
    adds: adds.slice(0, 3).map(pick),
    growthTech: tech.slice(0, 3).map(pick),
    riskCount: risks.length,
  }
  const names = (xs) =>
    xs
      .slice(0, 3)
      .map((r) => r.name + '（' + r.fin.sector + '）')
      .join('、') || '暂无'
  const body =
    '有效 ' +
    list.length +
    '/300，风险复核 ' +
    risks.length +
    ' 只。建仓观察 ' +
    entries.length +
    ' 只，' +
    names(entries) +
    '。补仓观察 ' +
    adds.length +
    ' 只，' +
    names(adds) +
    '。科技成长跟踪 · ' +
    tech
      .slice(0, 2)
      .map((r) => r.name + '（' + r.action + '）')
      .join('、') +
    '。各组按行业轮选展示，需复核风险。'
  return { date, title: '收盘研究简报 · ' + date, body, evidence }
}
