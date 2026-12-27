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
export function fund(code) {
  return memo('fund' + code, 900000, async () => {
    if (!/^\d{6}$/.test(code)) throw Error('请输入六位基金代码')
    const [profile, nav, html] = await Promise.all([
      json(fundBase + 'FundMNDetailInformation' + params(code)),
      json(fundBase + 'FundMNHisNetList' + params(code) + '&pageIndex=1&pageSize=500'),
      get('https://fund.eastmoney.com/' + code + '.html').catch(() => ''),
    ])
    const p = profile?.Datas
    if (!p?.SHORTNAME || p.FCODE !== code || !Array.isArray(nav?.Datas) || !nav.Datas.length)
      throw Error('未找到基金档案或净值，请核对六位代码')
    const { tags, dailyLimit } = purchaseStatus(html)
    const cash = p.FTYPE?.includes('货币')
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
export function history(s) {
  return memo('history' + s, 300000, async () => {
    if (!s || norm(s) !== s) throw Error('未知证券代码')
    if (s.startsWith('f')) return (await fund(s.slice(1))).bars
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
        date: row[0],
        price: +row[2],
        open: +row[1],
        high: +row[3],
        low: +row[4],
        volume: +row[5],
      }))
    if (bars.length < 2) throw Error('该标的暂无可用日线')
    return bars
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
