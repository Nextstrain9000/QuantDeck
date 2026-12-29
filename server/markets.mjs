import { get, json, memo } from './network.mjs'
import { norm, currency } from '../shared/symbol.mjs'
const fundBase = 'https://fundmobapi.eastmoney.com/FundMNewApi/'
const params = (code) => '?FCODE=' + code + '&deviceid=web&plat=Iphone&product=EFund&version=6.3.8'
export function purchaseStatus(html) {
  const fragment = html.match(/交易状态[：:]<\/span>([\s\S]{1,480}?)(?:<\/div>|$)/)?.[1]
  const text = fragment
    ?.replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
  const tags = text && /申购|赎回|限大额|暂停|封闭|认购/.test(text) ? text : '申赎状态待核实'
  const match = tags.match(/单日累计购买上限\s*([\d,.]+)\s*(万|亿)?元/)
  const unit = match?.[2] === '万' ? 1e4 : match?.[2] === '亿' ? 1e8 : 1
  const dailyLimit = match ? Number(match[1].replaceAll(',', '')) * unit : null
  return { tags, dailyLimit }
}
export function fundAccess(code) {
  if (!/^\d{6}$/.test(code)) throw Error('请输入六位基金代码')
  return memo('fund-access:' + code, 900000, async () =>
    purchaseStatus(await get('https://fund.eastmoney.com/' + code + '.html')),
  )
}
export function fund(code) {
  return memo('fund' + code, 900000, async () => {
    if (!/^\d{6}$/.test(code)) throw Error('请输入六位基金代码')
    const [profile, nav, access] = await Promise.all([
      json(fundBase + 'FundMNDetailInformation' + params(code)),
      json(fundBase + 'FundMNHisNetList' + params(code) + '&pageIndex=1&pageSize=500'),
      fundAccess(code).catch(() => purchaseStatus('')),
    ])
    const p = profile?.Datas
    if (!p?.SHORTNAME || p.FCODE !== code || !Array.isArray(nav?.Datas) || !nav.Datas.length)
      throw Error('未找到基金档案或净值，请核对六位代码')
    const { tags, dailyLimit } = access
    const cash = p.FTYPE?.includes('货币')
    const bars = navBars(nav, cash)
    return {
      code,
      name: p.SHORTNAME,
      type: p.FTYPE,
      cash,
      manager: p.JJJL,
      company: p.JJGS,
      established: p.ESTABDATE,
      management: p.MGREXP,
      trust: p.TRUSTEXP,
      benchmark: p.BENCH,
      scale: p.ENDNAV,
      scaleDate: p.FEGMRQ,
      tags,
      dailyLimit,
      bars,
      updated: new Date().toISOString(),
    }
  })
}
const cleanDate = (d) =>
  d.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3 $4:$5:$6').replaceAll('/', '-')
export async function quotes(symbols) {
  const list = [...new Set(symbols)].filter((s) => s && norm(s) === s)
  const stocks = list.filter((s) => !s.startsWith('f'))
  const result = {}
  const promises = list
    .filter((s) => s.startsWith('f'))
    .map(async (s) => {
      const f = await fund(s.slice(1)),
        b = f.bars.at(-1)
      result[s] = {
        symbol: s,
        name: f.name,
        price: f.cash ? 1 : b.nav,
        change: b.change,
        asOf: b.date,
        currency: 'CNY',
        source: '天天基金',
        cash: f.cash,
      }
    })
  if (stocks.length)
    promises.push(
      memo('quote' + stocks.join(','), 25000, async () => {
        const data = await get('https://qt.gtimg.cn/q=' + stocks.join(','), 'gbk')
        return [...data.matchAll(/v_([^=]+)="([^"]*)"/g)].flatMap(([, symbol, row]) => {
          const a = row.split('~')
          if (!stocks.includes(symbol) || !(+a[3] > 0) || !a[1] || !Number.isFinite(+a[32]) || !a[30])
            return []
          return [
            {
              symbol,
              name: a[1],
              price: +a[3],
              prev: +a[4],
              open: +a[5],
              high: +a[33],
              low: +a[34],
              change: +a[32],
              pe:
                a[39] && Number.isFinite(+a[39]) && !/^(sh[05]|sz399|sz1)/.test(symbol) && +a[39] !== 0
                  ? +a[39]
                  : null,
              pb: /^(sh6|sz[03])/.test(symbol) && +a[46] > 0 ? +a[46] : null,
              asOf: cleanDate(a[30]),
              marketCode: a[2],
              currency: currency(symbol),
              source: '腾讯财经',
            },
          ]
        })
      }).then((rows) => {
        for (const r of rows) result[r.symbol] = r
      }),
    )
  await Promise.allSettled(promises)
  return result
}
let suspendUntil = 0
export function yahooCode(s) {
  const special = {
    sh000300: '000300.SS',
    sh000001: '000001.SS',
    hkHSI: '^HSI',
    'us.DJI': '^DJI',
    'us.IXIC': '^IXIC',
  }
  if (special[s]) return special[s]
  if (s.startsWith('hk')) return String(+s.slice(2)).padStart(4, '0') + '.HK'
  if (s.startsWith('us')) return s.slice(2).replaceAll('.', '-')
  return s.slice(2) + { sh: '.SS', sz: '.SZ', bj: '.BJ' }[s.slice(0, 2)]
}
export function parseYahoo(d) {
  const q = d.indicators.quote[0],
    adj = d.indicators.adjclose?.[0]?.adjclose
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: d.meta.exchangeTimezoneName,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const bars = []
  for (const [i, ts] of d.timestamp.entries()) {
    const close = q.close[i]
    if (!(close > 0)) continue
    const date = format.format(ts * 1000),
      factor = adj?.[i] > 0 ? adj[i] / close : 1
    const price = (v) => Number((v * factor).toFixed(5))
    if (bars.at(-1)?.date === date) bars.pop()
    bars.push({
      date,
      price: price(close),
      rawClose: Number(close.toFixed(5)),
      open: price(q.open[i]),
      high: price(q.high[i]),
      low: price(q.low[i]),
      volume: q.volume[i],
      source: 'Yahoo Finance',
    })
  }
  if (bars.length < 2) throw Error('暂无完整日线')
  return bars
}
// The publisher sometimes repeats the next session's close on a requested
// non-trading start date. Request a longer range and drop that boundary.
export function parseCSI300(rows, start, end) {
  if (!Array.isArray(rows)) throw Error('中证指数日线格式异常')
  const bars = new Map()
  for (const r of rows) {
    const key = String(r.tradeDate)
    if (r.indexCode !== '000300' || !/^\d{8}$/.test(key) || key <= start || key > end) continue
    const date = key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6)
    const day = new Date(date + 'T00:00:00Z')
    if (
      !Number.isFinite(day.valueOf()) ||
      day.toISOString().slice(0, 10) !== date ||
      [0, 6].includes(day.getUTCDay())
    )
      continue
    const [open, price, high, low] = [r.open, r.close, r.high, r.low].map(Number)
    if (
      ![open, price, high, low].every((n) => Number.isFinite(n) && n > 0) ||
      low > Math.min(open, price) ||
      high < Math.max(open, price)
    )
      continue
    const bar = { source: '中证指数', date, price, open, high, low, volume: Number(r.tradingVol) || 0 }
    if (bars.has(date) && bars.get(date).price !== price) throw Error('中证指数同日数据有冲突')
    bars.set(date, bar)
  }
  return [...bars.values()].sort((a, b) => a.date.localeCompare(b.date))
}
async function indexSeries() {
  const date = (lag) =>
    new Date(Date.now() + 8 * 3600000 - lag * 86400000).toISOString().slice(0, 10).replaceAll('-', '')
  const start = date(830),
    end = date(0)
  const raw = await json(
    'https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000300&startDate=' +
      start +
      '&endDate=' +
      end,
  )
  const bars = parseCSI300(raw?.data, start, end)
  if (bars.length < 240 || Date.now() - Date.parse(bars.at(-1).date) > 12 * 86400000)
    throw Error('沪深 300 指数日线不足或滞后')
  return bars.slice(-520)
}
async function alternate(s) {
  const d = await json(
    'https://query1.finance.yahoo.com/v8/finance/chart/' +
      encodeURIComponent(yahooCode(s)) +
      '?interval=1d&range=2y',
  )
  if (d?.chart?.result?.[0]?.meta?.symbol?.toUpperCase() !== yahooCode(s).toUpperCase())
    throw Error('无法核对日线标的')
  return parseYahoo(d.chart.result[0])
}
export function history(s) {
  return memo('history' + s, 300000, async () => {
    if (!s || norm(s) !== s) throw Error('未知证券代码')
    if (s.startsWith('f')) return (await fund(s.slice(1))).bars
    if (s === 'sh000300' || s === 'sz399300') {
      const official = await indexSeries().catch(() => null)
      if (official) return official
    }
    if (s.startsWith('hk') || suspendUntil > Date.now()) return alternate(s)
    try {
      const us = s.startsWith('us')
      const name = us ? (await quotes([s]))[s]?.marketCode : ''
      const code = us && name && /^[A-Z.]+$/.test(name) ? 'us' + name : s
      const payload = await json(
        'https://web.ifzq.gtimg.cn/appstock/app/' +
          (us ? 'us' : '') +
          'fqkline/get?param=' +
          code +
          ',day,,,520,qfq',
      )
      const data = payload?.data?.[code]
      const rows = data?.qfqday || data?.day || []
      const bars = rows
        .filter((row) => +row[2] > 0)
        .map((row) => ({
          source: '腾讯财经',
          date: row[0],
          price: +row[2],
          open: +row[1],
          high: +row[3],
          low: +row[4],
          volume: +row[5],
        }))
      if (bars.length < 2) throw Error('该标的暂无可用日线')
      return bars
    } catch (e) {
      if (/403|429|501/.test(e.message)) suspendUntil = Date.now() + 6 * 3600000
      return alternate(s)
    }
  })
}
// Ignore the most recent daily bar until the market has closed.
export function completed(symbol, bars, now = new Date()) {
  const us = symbol.startsWith('us'),
    hk = symbol.startsWith('hk')
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: us ? 'America/New_York' : 'Asia/Shanghai',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(now)
  const [day, time] = parts.split(' ')
  return bars.filter((b) => b.date < day || (b.date === day && time >= (us || hk ? '16:15' : '15:15')))
}
export async function search(query, funds = false) {
  const q = String(query || '').trim()
  if (!q || q.length > 28 || !/^[\p{Script=Han}A-Za-z0-9 ._-]+$/u.test(q)) return []
  const encoded = encodeURIComponent(q)
  return memo('search' + funds + q, 600000, async () => {
    if (funds) {
      const body = await json(
        'https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx?m=1&key=' + encoded,
      )
      return (body.Datas || [])
        .filter((item) => item.CATEGORYDESC === '基金' && /^\d{6}$/.test(item.CODE) && item.NAME)
        .map((item) => ({ name: item.NAME, symbol: 'f' + item.CODE }))
        .slice(0, 12)
    }
    const body = await get('https://smartbox.gtimg.cn/s3/?v=2&q=' + encoded + '&t=all', 'gbk')
    const content = body
      .match(/^v_hint="(.*)";?\s*$/)?.[1]
      ?.replace(/\\u([a-fA-F\d]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    if (!content) return []
    return content
      .split('^')
      .flatMap((row) => {
        const [market, raw, name] = row.split('~')
        if (!name || !['sh', 'sz', 'hk', 'us', 'bj'].includes(market)) return []
        const symbol = norm(market + raw.toUpperCase().replace(/\.(OQ|N|AM)$/, ''))
        return symbol ? [{ symbol, name }] : []
      })
      .slice(0, 12)
  })
}

export function navBars(nav, cash = false) {
  let unit = 1
  const bars = nav.Datas.filter((d) => Number.isFinite(Number(d.DWJZ)) && (cash || Number(d.DWJZ) > 0))
    .reverse()
    .map((d, i, rows) => {
      const change = cash ? +d.DWJZ / 100 : d.JZZZL == null || d.JZZZL === '' ? NaN : Number(d.JZZZL)
      if (i === 0) unit = cash ? 1 : +d.DWJZ
      else if (Number.isFinite(change)) unit *= 1 + change / 100
      else unit *= +d.DWJZ / (+rows[i - 1].DWJZ || +d.DWJZ)
      return {
        date: d.FSRQ,
        price: unit,
        nav: +d.DWJZ,
        change: Number.isFinite(change) ? change : null,
        seven: cash ? +d.LJJZ : null,
      }
    })
  if (!bars.length) throw Error('暂无可用净值')
  return bars
}
export async function fundHistory(code) {
  if (!/^\d{6}$/.test(code)) throw Error('基金代码无效')
  return memo('fundbars' + code, 900000, async () =>
    navBars(await json(fundBase + 'FundMNHisNetList' + params(code) + '&pageIndex=1&pageSize=360')),
  )
}

// The list view stays small. A single-fund study can read up to five contiguous pages.
export function extendedFundHistory(code) {
  if (!/^\d{6}$/.test(code)) throw Error('基金代码无效')
  return memo('long-nav:' + code, 4 * 3600000, async () => {
    const rows = []
    for (let page = 1; page <= 5; page++) {
      const data = await json(
        fundBase + 'FundMNHisNetList' + params(code) + '&pageIndex=' + page + '&pageSize=500',
      )
      if (!data.Datas?.length) break
      if (rows.length && rows.at(-1).FSRQ <= data.Datas[0].FSRQ) throw Error('净值日期重叠')
      rows.push(...data.Datas)
      if (data.Datas.length < 500 || rows.length >= Number(data.TotalCount)) break
    }
    return navBars({ Datas: rows })
  })
}
