import { memo, agentHeaders } from './network.mjs'
import { parseHoldings, priorPositions } from '../shared/positions.mjs'
import { marketDay } from '../shared/review.mjs'

export function parseArchive(text, code) {
  const snapshots = []
  const clean = (cell) =>
    cell
      .replace(/<[^>]*>/g, '')
      .replaceAll('&nbsp;', ' ')
      .trim()
  for (const [, title, body] of text.matchAll(
    /<h4\b[^>]*>([\s\S]*?)<\/h4>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/gi,
  )) {
    if (!title.includes('fund.eastmoney.com/' + code + '.html') || !title.includes('股票投资明细'))
      continue
    const date = title.match(/\d{4}-\d{2}-\d{2}/)?.[0]
    if (!date) continue
    const stocks = []
    for (const [, row] of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1])
      const id = cells[1]?.match(/\/unify\/r\/(\d+\.[\w.-]+)/)?.[1]
      const weight = clean(cells.at(-3) || '').match(/^(\d+(?:\.\d+)?)%$/)?.[1]
      if (!id || !weight || !(Number(weight) > 0) || !id.endsWith('.' + clean(cells[1]))) continue
      stocks.push({ id, name: clean(cells[2]), weight: Number(weight) })
    }
    if (stocks.length === 10) snapshots.push({ date, stocks })
  }
  return snapshots
}
async function fetchData(url, signal) {
  const res = await fetch(url, {
    headers: { ...agentHeaders, Referer: 'https://fundf10.eastmoney.com/' },
    redirect: 'error',
    signal,
  })
  if (!res.ok) throw Error('基金持仓接口不可用')
  const text = await res.text()
  if (text.length > 500000) throw Error('基金持仓格式异常')
  return text
}
export async function holdings(symbol) {
  if (!/^f\d{6}$/.test(symbol)) return null
  const code = symbol.slice(1)
  return memo('holdings1:' + symbol, 3 * 3600000, async () => {
    const signal = AbortSignal.timeout(5500)
    const mobile =
      'https://fundmobapi.eastmoney.com/FundMNewApi/FundMNInverstPosition?FCODE=' +
      code +
      '&deviceid=web&plat=Iphone&product=EFund&version=6.3.8'
    const current = parseHoldings(
      JSON.parse(await fetchData(mobile, signal)),
      symbol,
      marketDay(symbol, Date.now()),
    )
    if (!current) return null
    const year = Number(current.date.slice(0, 4)) - (current.date.endsWith('03-31') ? 1 : 0)
    const url =
      'https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=' +
      code +
      '&topline=10&year=' +
      year +
      '&month='
    const reports = await fetchData(url, signal)
      .then((s) => parseArchive(s, code))
      .catch(() => [])
    const same = reports.find((a) => a.date === current.date)
    const mismatch =
      !!same &&
      current.stocks.some(
        (x) => !same.stocks.some((y) => y.id === x.id && Math.abs(y.weight - x.weight) < 0.011),
      )
    if (mismatch) return null
    const previous = reports
      .filter((r) => r.date < current.date)
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    return { ...current, prior: priorPositions(current, previous), matched: !!same }
  })
}
