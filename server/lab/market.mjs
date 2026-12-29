import { setTimeout as pause } from 'node:timers/promises'
import { fetchSource, eachLimit } from './archive.mjs'
import { isMainlandCode, mainland, rosterAt } from './universe.mjs'

export const sectors = [
  '能源',
  '材料',
  '工业',
  '可选消费',
  '日常消费',
  '医药',
  '金融地产',
  '信息技术',
  '通信',
  '公用事业',
]
export const sectorCodes = sectors.map((_, i) => 'sh000' + (908 + i))
export const styleCodes = ['sh510300', 'sz159915', 'sh510880', 'sh511010']
export const ymd = (t) => new Date(t + 8 * 3600_000).toISOString().slice(0, 10)
export const validDate = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
const num = (v) => (v != null && v !== '' && Number.isFinite(+v) ? +v : null)
const codeOf = (s) => s.slice(2) + (s.startsWith('sh') ? '.SH' : '.SZ')
export const isIndex = (s) => s === 'sh000300' || sectorCodes.includes(s)
const allowed = (s) =>
  isIndex(s) ||
  s === 'sz159920' ||
  styleCodes.includes(s) ||
  (isMainlandCode(s.slice(2)) && mainland(s.slice(2)) === s)

// Unadjusted closes are also used to check the identification of each valuation row.
// The raw series is never spliced onto an adjusted history.
export function parseCloses(data, symbol, start, end) {
  const d = data?.data
  if (
    d?.code !== symbol.slice(2) ||
    +d.market !== (symbol.startsWith('sh') ? 1 : 0) ||
    !Array.isArray(d.klines)
  )
    throw Error('无法核对日线 ' + symbol)
  const rows = []
  for (const line of d.klines) {
    const [date, , close, , , volume, value] = line.split(',')
    if (
      !validDate(date) ||
      date < start ||
      date > end ||
      date <= rows.at(-1)?.[0] ||
      !(num(close) > 0) ||
      num(volume) == null ||
      num(value) == null ||
      volume < 0 ||
      value < 0
    )
      throw Error('原始日线异常 ' + symbol + ' ' + date)
    rows.push([date, +close, +volume, +value])
  }
  if (!rows.length) throw Error('没有可用交易日 ' + symbol)
  return { name: String(d.name || symbol).slice(0, 30), rows, source: '东方财富' }
}
export function parseActions(text, symbol) {
  // Never execute external JS. Only the JSON object before the provider's trailing comment is allowed.
  const body = text.match(
    /^\s*var\s+((?:sh|sz)\d{6})qfq\s*=\s*(\{[^\n]+\})\s*;?\s*(?:\/\*[\s\S]*?\*\/)?\s*$/,
  )
  if (!body || body[1] !== symbol) throw Error('无法核对权益变动 ' + symbol)
  const packet = JSON.parse(body[2])
  if (!Array.isArray(packet.data) || packet.data.length !== +packet.total || packet.data.length > 1000)
    throw Error('权益数据不全 ' + symbol)
  const list = packet.data
    .map(({ d, f, s, u }) => {
      if (
        !validDate(d) ||
        !(num(f) > 0) ||
        (u != null && (num(u) == null || +s !== 1 || +f !== 1)) ||
        (s != null && +s !== 1)
      )
        throw Error('需要人工核对除权方式 ' + symbol)
      return [d, +f, u == null ? null : +u]
    })
    .sort((a, b) => a[0].localeCompare(b[0]))
  if (!list.length || list[0][0] > '2000-01-01' || new Set(list.map((a) => a[0])).size !== list.length)
    throw Error('缺少权益基期 ' + symbol)
  return list
}
export function adjustedSeries({ rows, actions }, end) {
  let j = 0,
    last = null,
    chain = 1,
    prior = null
  const out = []
  for (const [date, close, volume, amount] of rows) {
    if (date > end) break
    while (j + 1 < actions.length && actions[j + 1][0] <= date) j++
    const current = actions[j]
    if (current[0] > date) throw Error('缺少初始复权因子')
    let r = 0
    if (last != null) {
      // Only ratios of adjacent factors enter the index: future distributions cancel.
      // For cash-only ETFs add the distribution once at the ex-dividend close.
      const income = (prior[2] ?? 0) - (current[2] ?? 0)
      r = ((close + income) / last) * (prior[1] / current[1]) - 1
      if (!Number.isFinite(r) || r <= -1) throw Error('无效复权变动 ' + date)
      chain *= 1 + r
    }
    out.push([date, chain, close, volume, amount, r])
    last = close
    prior = current
  }
  return out
}
const from = '2017-01-01'
export function priceURL(symbol, start, end) {
  if (!allowed(symbol) || !validDate(end) || !validDate(start)) throw Error('证券范围错误')
  return (
    'https://push2his.eastmoney.com/api/qt/stock/kline/get?' +
    new URLSearchParams({
      secid: (symbol.startsWith('sh') ? '1.' : '0.') + symbol.slice(2),
      klt: '101',
      fqt: '0',
      beg: start.replaceAll('-', ''),
      end: end.replaceAll('-', ''),
      fields1: 'f1,f2,f3,f4,f5,f6',
      fields2: 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',
    })
  )
}
export function parseSina(data, symbol, start, end) {
  if (!Array.isArray(data)) throw Error('未取得日线 ' + symbol)
  const rows = []
  for (const row of data) {
    const { day, close, volume } = row
    if (
      !validDate(day) ||
      day <= rows.at(-1)?.[0] ||
      !(num(close) > 0) ||
      num(volume) == null ||
      volume < 0
    )
      throw Error('日线格式异常 ' + symbol)
    if (day >= start && day <= end) rows.push([day, +close, +volume / 100, null])
  }
  if (!rows.length) throw Error('没有可用交易日 ' + symbol)
  return { name: symbol, rows, source: '新浪财经' }
}
function sinaPrice(symbol, date, signal) {
  const days = Math.max(2800, Math.ceil(((Date.parse(date) - Date.parse(from)) / 86400000) * 0.69) + 100)
  const url =
    'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=' +
    symbol +
    '&scale=240&ma=no&datalen=' +
    days
  return fetchSource(url, { signal }).then((r) => parseSina(r, symbol, from, date))
}
async function tencentPrice(symbol, date, signal) {
  let end = date,
    rows = []
  for (let i = 0; i < 12; i++) {
    const url =
      'https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=' + symbol + ',day,,' + end + ',640,'
    const response = await fetchSource(url, { signal })
    const batch = response?.data?.[symbol]?.day
    if (!Array.isArray(batch) || !batch.length) {
      if (rows.length && response?.code === 0) break
      throw Error('腾讯原始行情不完整 ' + symbol)
    }
    const fresh = batch.map((a) => [a[0], +a[2], +a[5], null])
    if (
      fresh.some(
        ([d, c, v], k) =>
          !validDate(d) ||
          d > end ||
          (k && d <= fresh[k - 1][0]) ||
          !Number.isFinite(c) ||
          !(c > 0) ||
          !Number.isFinite(v) ||
          v < 0,
      )
    )
      throw Error('分页行情日期或价格异常 ' + symbol)
    rows = [...fresh.filter((x) => x[0] >= from), ...rows]
    if (fresh[0][0] <= from || fresh.length < 640) break
    end = new Date(Date.parse(fresh[0][0]) - 86400000).toISOString().slice(0, 10)
    await pause(470, undefined, { signal })
  }
  if (!rows.length) throw Error('缺少交易记录 ' + symbol)
  return { name: symbol, rows, source: '腾讯财经' }
}
async function priceRows(symbol, date, signal) {
  const em = async () =>
    parseCloses(await fetchSource(priceURL(symbol, from, date), { signal }), symbol, from, date)
  try {
    if (isIndex(symbol) || styleCodes.includes(symbol)) return await em()
    return await sinaPrice(symbol, date, signal)
  } catch (e) {
    if (signal?.aborted) throw e
    return tencentPrice(symbol, date, signal)
  }
}
// Only append to the exact same raw-price source after overlapping closes agree.
// Re-download corporate actions as their normalization can change retrospectively.
export function joinTail(prior, latest, through) {
  if (!prior?.length || !latest?.length || latest.at(-1)[0] < through || prior.at(-1)[0] > through)
    return null
  const overlap = latest.filter((q) => q[0] <= prior.at(-1)[0])
  if (overlap.length < Math.min(10, prior.length) || overlap.length > prior.length) return null
  const before = prior.slice(-overlap.length)
  if (
    before.some(
      ([d, c, v], i) =>
        d !== overlap[i][0] || Math.abs(c - overlap[i][1]) > 0.0001 || v > 0 !== overlap[i][2] > 0,
    )
  )
    return null
  return [...prior, ...latest.slice(overlap.length)]
}
async function updateRaw(old, symbol, date, signal) {
  if (
    old?.value?.source === '新浪财经' &&
    old.value.symbol === symbol &&
    date > old.ref.date &&
    Date.parse(date) - Date.parse(old.ref.date) < 60 * 86400000
  ) {
    const url =
      'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=' +
      symbol +
      '&scale=240&ma=no&datalen=96'
    try {
      const tail = parseSina(await fetchSource(url, { signal }), symbol, from, date)
      const rows = joinTail(old.value.rows, tail.rows, date)
      if (rows) return { ...tail, rows }
    } catch (e) {
      if (signal?.aborted || /暂停请求|返回 (429|403)/.test(e.message)) throw e
    }
  }
  return priceRows(symbol, date, signal)
}
export async function collectPrice(archive, symbol, date, signal) {
  if (!allowed(symbol)) throw Error('标的范围错误')
  return archive.use('price-' + symbol, date, async (old) => {
    const { name, rows, source } = await updateRaw(old, symbol, date, signal)
    let actions = [['1900-01-01', 1, null]]
    if (!isIndex(symbol)) {
      const text = await fetchSource(
        'https://finance.sina.com.cn/realstock/company/' + symbol + '/qfq.js',
        { signal, text: true, limit: 256000 },
      )
      actions = parseActions(text, symbol)
    }
    await pause(780, undefined, { signal })
    return { symbol, name, source, rows, actions }
  })
}
export async function collectPrices(
  archive,
  symbols,
  date,
  { signal, onProgress = () => {}, until = new Map() } = {},
) {
  const errors = {}
  let count = 0
  await eachLimit(
    symbols,
    2,
    async (s) => {
      try {
        const end = until.get(s)
        // Retain a six-month buffer for unfilled exits and conversions. Live
        // members always refresh. The previous archive keeps its original date.
        const old =
          end && Date.parse(date) - Date.parse(end) > 180 * 86400000
            ? archive.previous('price-' + s)
            : null
        const through =
          old &&
          old.value.symbol === s &&
          old.ref.date <= date &&
          Date.parse(old.ref.date) - Date.parse(end) > 180 * 86400000
            ? old.ref.date
            : date
        await collectPrice(archive, s, through, signal)
      } catch (e) {
        errors[s] = e.message
        if (
          /暂停请求|返回 (429|403)/.test(e.message) ||
          Object.keys(errors).length > Math.max(10, count * 0.08)
        )
          throw Error('行情源暂不可用，已保留进度。' + e.message)
        await pause(500, undefined, { signal })
      }
      onProgress('价格和分红', ++count, symbols.length, s, errors[s])
    },
    signal,
  )
  return errors
}

export function valuationURL(date, codes) {
  if (!validDate(date) || codes.length < 1 || codes.length > 300 || !codes.every(isMainlandCode))
    throw Error('估值取数参数无效')
  return (
    'https://datacenter-web.eastmoney.com/api/data/v1/get?' +
    new URLSearchParams({
      reportName: 'RPT_VALUEANALYSIS_DET',
      columns:
        'SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,BOARD_NAME,TOTAL_MARKET_CAP,CLOSE_PRICE,PE_TTM,PB_MRQ,PCF_OCF_TTM,PS_TTM,TRADE_DATE',
      sortColumns: 'SECURITY_CODE',
      sortTypes: '-1',
      pageSize: '500',
      pageNumber: '1',
      source: 'WEB',
      client: 'WEB',
      filter: '(SECURITY_CODE in ("' + codes.join('","') + '"))(TRADE_DATE=\'' + date + "')",
    })
  )
}
export function parseValuations(response, date, codes) {
  const result = response?.result
  if (!response?.success || result?.pages !== 1 || !Array.isArray(result.data))
    throw Error('缺少估值截面 ' + date)
  const out = {}
  for (const row of result.data) {
    const code = row.SECURITY_CODE,
      s = mainland(code)
    if (
      !codes.includes(code) ||
      row.TRADE_DATE?.slice(0, 10) !== date ||
      row.SECUCODE !== codeOf(s) ||
      out[s]
    )
      throw Error('估值标的或交易日不符 ' + date)
    const close = num(row.CLOSE_PRICE)
    if (!(close > 0)) continue
    out[s] = {
      name: String(row.SECURITY_NAME_ABBR || s).slice(0, 30),
      industry: String(row.BOARD_NAME || '').slice(0, 30),
      close,
      cap: num(row.TOTAL_MARKET_CAP),
      pe: num(row.PE_TTM),
      pb: num(row.PB_MRQ),
      pcf: num(row.PCF_OCF_TTM),
      ps: num(row.PS_TTM),
    }
  }
  return out
}
export async function collectValuations(
  archive,
  dates,
  history,
  { signal, onProgress = () => {} } = {},
) {
  let done = 0
  await eachLimit(
    dates,
    1,
    async ({ signalDate, cut }) => {
      const key = 'values-' + signalDate + '-' + cut
      const codes = rosterAt(signalDate, history)
      await archive.use(key, cut, async () => {
        const load = async (list) =>
          parseValuations(await fetchSource(valuationURL(cut, list), { signal }), cut, list)
        let data
        try {
          data = await load(codes)
        } catch (e) {
          if (signal?.aborted || /暂停请求|429|403/.test(e.message)) throw e
          await pause(1350, undefined, { signal })
          data = { ...(await load(codes.slice(0, 150))), ...(await load(codes.slice(150))) }
        }
        if (Object.keys(data).length < codes.length * 0.8) throw Error('估值覆盖不足八成 ' + cut)
        await pause(710, undefined, { signal })
        return { cut, signalDate, data }
      })
      onProgress('历史估值', ++done, dates.length, cut)
    },
    signal,
  )
}
export function parseIndex(rows, code, start, end) {
  if (!Array.isArray(rows)) throw Error('指数格式变化')
  const result = []
  for (const row of rows) {
    const date = String(row.tradeDate).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
    // The publisher fills non-trading left boundaries. Never keep this row.
    if (date <= start || date > end) continue
    if (
      !validDate(date) ||
      row.indexCode !== code ||
      !(num(row.close) > 0) ||
      [0, 6].includes(new Date(date).getUTCDay()) ||
      date <= result.at(-1)?.[0]
    )
      throw Error('指数日线不连续或无效 ' + date)
    result.push([date, +row.close])
  }
  if (!result.length) throw Error('未取得指数日线')
  return result
}
export async function collectIndex(archive, code, end, { signal, onProgress = () => {} } = {}) {
  if (!['000300', 'H00300', 'H00905'].includes(code) || !validDate(end)) throw Error('基准范围错误')
  const result = []
  const lastYear = +end.slice(0, 4)
  for (let year = 2017; year <= lastYear; year++) {
    const start = year - 1 + '-12-01',
      stop = year === lastYear ? end : year + '-12-31'
    const segment = await archive.use('index-' + code + '-' + year, stop, async () => {
      const url =
        'https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=' +
        code +
        '&startDate=' +
        start.replaceAll('-', '') +
        '&endDate=' +
        stop.replaceAll('-', '')
      const raw = await fetchSource(url, { signal, timeout: 25000 })
      const bars = parseIndex(raw.data, code, start, stop).filter(([d]) => +d.slice(0, 4) === year)
      if (year < lastYear && bars.length < 220) throw Error('基准年度数据不完整 ' + year)
      await pause(380, undefined, { signal })
      return bars
    })
    result.push(...segment)
    onProgress('交易日与全收益基准', year - 2016, lastYear - 2016, code + ' · ' + year)
  }
  return result
}
export function calendarPlan(dates, { start = '2018-12', delay = 1 } = {}) {
  const periods = []
  for (let i = 252; i < dates.length; i++) {
    if (dates[i].slice(0, 7) < start) continue
    // No calendar inference from a trading holiday or the latest incomplete month.
    if (dates[i + 1] && dates[i + 1].slice(0, 7) === dates[i].slice(0, 7)) continue
    const preview = !dates[i + 1]
    periods.push({
      i,
      signalDate: dates[i],
      cut: dates[i - delay],
      entry: dates[i + 1] || null,
      preview,
    })
  }
  return periods
}
