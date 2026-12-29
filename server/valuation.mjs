import { memo, json } from './network.mjs'
import { validDate } from './lab/market.mjs'
const finite = (v) => (v != null && v !== '' && Number.isFinite(+v) ? +v : null)
export function parseValueHistory(res, symbol, stop) {
  const known = symbol.slice(2) + '.' + symbol.slice(0, 2).toUpperCase()
  const dates = new Set()
  const data = res?.result?.data
  if (!res.success || !Array.isArray(data) || !validDate(stop)) throw Error('估值记录不完整')
  return data
    .flatMap((r) => {
      const date = r.TRADE_DATE?.slice(0, 10)
      if (
        !validDate(date) ||
        r.SECUCODE !== known ||
        r.SECURITY_CODE !== known.slice(0, 6) ||
        dates.has(date)
      )
        throw Error('估值记录与公司或日期不符')
      if (date > stop) return []
      dates.add(date)
      return [
        {
          date,
          pe: finite(r.PE_TTM),
          pb: finite(r.PB_MRQ),
          pcf: finite(r.PCF_OCF_TTM),
          close: finite(r.CLOSE_PRICE),
          cap: finite(r.TOTAL_MARKET_CAP),
          shares: finite(r.TOTAL_SHARES),
        },
      ]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}
export async function valueHistory(symbol, stop) {
  if (!/^(sh6|sz[03]|bj[489])\d{5}$/.test(symbol)) return null
  return memo('pe-profile:' + symbol + stop, 3600000, async () => {
    const url =
      'https://datacenter-web.eastmoney.com/api/data/v1/get?' +
      new URLSearchParams({
        reportName: 'RPT_VALUEANALYSIS_DET',
        columns:
          'SECURITY_CODE,SECUCODE,TRADE_DATE,TOTAL_MARKET_CAP,CLOSE_PRICE,PE_TTM,PB_MRQ,PCF_OCF_TTM,PS_TTM,TOTAL_SHARES',
        sortColumns: 'TRADE_DATE',
        sortTypes: '-1',
        pageSize: '1500',
        pageNumber: '1',
        source: 'WEB',
        client: 'WEB',
        filter: '(SECURITY_CODE="' + symbol.slice(2) + '")',
      })
    return parseValueHistory(await json(url), symbol, stop)
  })
}
