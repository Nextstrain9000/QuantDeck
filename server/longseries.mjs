import { memo, agentHeaders } from './network.mjs'
import { extendedFundHistory, yahooCode, parseYahoo, completed, history } from './markets.mjs'
import { waitingStudy } from '../shared/waiting.mjs'
import { eventStudy, relativeRisk, regime } from '../shared/events.mjs'

export function benchmarkFor(symbol, fund) {
  if (['usSPY', 'hk02800'].includes(symbol)) return null
  if (symbol.startsWith('us')) return { id: 'usSPY', name: '标普 500 ETF · SPY' }
  if (symbol.startsWith('hk')) return { id: 'hk02800', name: '盈富基金 · 02800' }
  if (
    fund &&
    (fund.cash ||
      !/股票|混合|指数/.test(fund.type) ||
      /债|QDII|黄金|商品|海外|美元|纳斯达克|标普|全球|港股|恒生/i.test(fund.type + fund.name))
  )
    return null
  if (symbol === 'sh510300') return { id: 'sh510500', name: '中证 500 ETF · 510500' }
  return { id: 'sh510300', name: '沪深 300 ETF · 510300' }
}
export async function extendedHistory(symbol) {
  return memo('extended-v4:' + symbol, 4 * 3600000, async () => {
    const url =
      'https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(yahooCode(symbol)) +
      '?interval=1d&range=10y'
    const r = await fetch(url, {
      headers: agentHeaders,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    })
    if (!r.ok) throw Error('长历史不可用')
    const raw = (await r.json()).chart?.result?.[0]
    if (
      !raw ||
      raw.meta?.symbol?.toUpperCase() !== yahooCode(symbol).toUpperCase() ||
      !raw.indicators?.adjclose?.[0]?.adjclose
    )
      throw Error('无法核对长历史')
    return completed(symbol, parseYahoo(raw))
  })
}
export async function historyReview(d, bars) {
  if (d.fund?.cash || d.timing.state === 'paused') return null
  const bench = benchmarkFor(d.symbol, d.fund)
  const [extended, index] = await Promise.all([
    (d.fund ? extendedFundHistory(d.symbol.slice(1)) : extendedHistory(d.symbol)).catch(() => null),
    bench
      ? extendedHistory(bench.id)
          .catch(async () => completed(bench.id, await history(bench.id)))
          .catch(() => [])
      : [],
  ])
  const stop = d.timing.date
  const past = extended?.filter((b) => b.date <= stop)
  const sourceOK =
    past?.length > bars.length &&
    past.at(-1).date === stop &&
    regime(past)?.key === regime(bars)?.key &&
    Math.abs((past.at(-1).nav ?? past.at(-1).price) / (bars.at(-1).nav ?? bars.at(-1).price) - 1) < 0.02
  const data = sourceOK ? past : bars
  const study = eventStudy(data, index, stop)
  if (!study) return null
  return {
    ...study,
    waiting: waitingStudy(data, stop),
    source: data.at(-1).source || '天天基金',
    reference: index.length ? bench.name : null,
    benchmarkSource: index.at(-1)?.source || null,
    risk: relativeRisk(data, index),
    teamRisk: d.team
      ? relativeRisk(
          data.filter((b) => b.date >= d.team.current.start),
          index,
        )
      : null,
  }
}
