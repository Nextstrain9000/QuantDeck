import { json, memo } from './network.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { stats } from '../shared/engine.mjs'
import { round } from '../shared/rank.mjs'
const day = 86400000
const base = 'https://datacenter-web.eastmoney.com/api/data/v1/get?'
const num = (x) => (x == null || x === '' || !Number.isFinite(+x) ? null : +x)
const date = (x) => (typeof x === 'string' ? x.slice(0, 10) : '')
const ymd = (ms) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
const fields = {
  RPT_LICO_FN_CPD:
    'REPORTDATE,SECURITY_CODE,SECURITY_NAME_ABBR,SECUCODE,NOTICE_DATE,UPDATE_DATE,BOARD_NAME,PUBLISHNAME,WEIGHTAVG_ROE,YSTZ,SJLTZ,XSMLL,BPS,TOTAL_OPERATE_INCOME,PARENT_NETPROFIT,BASIC_EPS',
  RPT_DMSK_FN_CASHFLOW:
    'REPORT_DATE,SECURITY_CODE,SECUCODE,NOTICE_DATE,NETCASH_OPERATE,NETCASH_INVEST,NETCASH_FINANCE,CONSTRUCT_LONG_ASSET',
  RPT_DMSK_FN_BALANCE:
    'REPORT_DATE,SECURITY_CODE,SECUCODE,NOTICE_DATE,DEBT_ASSET_RATIO,TOTAL_ASSETS,TOTAL_LIABILITIES,MONETARYFUNDS',
  RPT_DMSK_FN_INCOME:
    'REPORT_DATE,SECURITY_CODE,SECUCODE,NOTICE_DATE,DEDUCT_PARENT_NETPROFIT,OPERATE_PROFIT',
}
async function rows(reportName, codes = [], size = 500, span = 540) {
  const key = reportName === 'RPT_LICO_FN_CPD' ? 'REPORTDATE' : 'REPORT_DATE'
  const floor = ymd(Date.now() - span * day)
  const filter = codes.length
    ? '(SECURITY_CODE in ("' + codes.join('","') + '"))(' + key + ">='" + floor + "')"
    : ''
  const params = new URLSearchParams({
    reportName,
    columns: fields[reportName] || 'ALL',
    sortColumns: key,
    sortTypes: '-1',
    pageSize: String(size),
    pageNumber: '1',
    source: 'WEB',
    client: 'WEB',
    filter,
  })
  const res = await json(base + params)
  if (!res.success || !Array.isArray(res.result?.data) || (codes.length && res.result.pages > 1))
    throw Error('财务数据暂不可用')
  return res.result.data
}
const calc = (a, b, op) => (a != null && b != null ? round(op(a, b)) : null)
export function joinReports([main, flows, balances, incomes], now = Date.now()) {
  const today = ymd(now)
  const valid = (r) =>
    date(r.NOTICE_DATE) && date(r.NOTICE_DATE) <= today && date(r.REPORTDATE || r.REPORT_DATE) <= today
  const maps = [flows, balances, incomes].map(
    (list) =>
      new Map((list || []).filter(valid).map((r) => [r.SECUCODE + '|' + date(r.REPORT_DATE), r])),
  )
  const result = {}
  for (const r of main || []) {
    if (!valid(r) || !/^\d{6}\.(SZ|SH|BJ)$/.test(r.SECUCODE) || !r.REPORTDATE) continue
    const period = date(r.REPORTDATE),
      s = r.SECUCODE.slice(-2).toLowerCase() + r.SECURITY_CODE
    const [c, b, i] = maps.map((m) => m.get(r.SECUCODE + '|' + period) || {})
    const sector = (r.BOARD_NAME || r.PUBLISHNAME || '').replace(/[ⅠⅡⅢ]+$/, '')
    const bank = /银行|保险|证券|多元金融|信托/.test(sector)
    const operating = num(c.NETCASH_OPERATE),
      capex = num(c.CONSTRUCT_LONG_ASSET),
      profit = num(r.PARENT_NETPROFIT)
    const report = {
      period,
      notice: [r, c, b, i]
        .map((x) => date(x.NOTICE_DATE))
        .sort()
        .at(-1),
      sector,
      bank,
      stale: now - Date.parse(period) > day * 200,
      roe: num(r.WEIGHTAVG_ROE),
      revenue: num(r.TOTAL_OPERATE_INCOME),
      profit,
      adjusted: num(i.DEDUCT_PARENT_NETPROFIT),
      revenueGrowth: num(r.YSTZ),
      growth: num(r.SJLTZ),
      gross: num(r.XSMLL),
      eps: num(r.BASIC_EPS),
      debt: num(b.DEBT_ASSET_RATIO),
      assets: num(b.TOTAL_ASSETS),
      liabilities: num(b.TOTAL_LIABILITIES),
      cash: num(b.MONETARYFUNDS),
      operating,
      investing: num(c.NETCASH_INVEST),
      financing: num(c.NETCASH_FINANCE),
      capex,
      free: bank ? null : calc(operating, capex, (a, b) => a - b),
      conversion: bank || !(profit > 0) ? null : calc(operating, profit, (a, b) => a / b),
    }
    ;(result[s] ??= []).push(report)
  }
  for (const reports of Object.values(result)) {
    reports.sort((a, b) => b.period.localeCompare(a.period))
    for (const r of reports) {
      const prev = reports.find(
        (t) => t.period === String(Number(r.period.slice(0, 4)) - 1) + r.period.slice(4),
      )
      r.roeChange = calc(r.roe, prev?.roe, (a, b) => a - b)
      r.cashChange = calc(r.operating, prev?.operating, (a, b) => a - b)
      r.turnaround = prev?.profit != null && prev.profit <= 0 && r.profit > 0
    }
  }
  return result
}
async function group(syms) {
  const codes = syms.map((s) => s.slice(2))
  const data = []
  for (const k of Object.keys(fields)) {
    try {
      data.push(await rows(k, codes))
    } catch {
      await wait(500)
      data.push(await rows(k, codes).catch(() => []))
    }
    if (!data[0].length) break
    await wait(90)
  }
  return joinReports(data)
}
export function financials(symbols) {
  if (!symbols.length || !symbols.every((s) => /^(sh6|sz[03]|bj[489])\d{5}$/.test(s)))
    return Promise.resolve({})
  const key = 'finance-v3:' + symbols.join(',')
  return memo(key, 3600000, async () => {
    const data = {}
    for (let i = 0; i < symbols.length; i += 60)
      Object.assign(data, await group(symbols.slice(i, i + 60)))
    if (!Object.keys(data).length) throw Error('无可验证的最新财报')
    return data
  })
}
export function macro() {
  return memo('macro-3', 3600000, async () => {
    const fields = [
      ['PMI', 'MAKE_INDEX', '制造业 PMI', ''],
      ['PPI', 'BASE_SAME', 'PPI 同比', '%'],
      ['CPI', 'NATIONAL_SAME', 'CPI 同比', '%'],
      ['CURRENCY_SUPPLY', 'BASIC_CURRENCY_SAME', 'M2 同比', '%'],
    ]
    const results = await Promise.all(
      fields.map(async ([name, field, label, unit]) => {
        const data = await rows('RPT_ECONOMY_' + name, [], 12).catch(() => [])
        const seq = data
          .filter((r) => num(r[field]) != null && date(r.REPORT_DATE) <= ymd(Date.now()))
          .reverse()
        if (seq.length < 2) return
        const values = seq.map((d) => num(d[field]))
        const period = date(seq.at(-1).REPORT_DATE)
        return {
          label,
          unit,
          period: period.slice(0, 7),
          stale: Date.now() - Date.parse(period) > day * 95,
          values,
          value: values.at(-1),
          delta: round(values.at(-1) - values.at(-2)),
        }
      }),
    )
    return results.filter(Boolean)
  })
}
export function managerHistory(code) {
  if (!/^\d{6}$/.test(code)) throw Error('基金代码无效')
  return memo('mgr3:' + code, 6 * 3600000, async () => {
    const j = await json(
      'https://fundmobapi.eastmoney.com/FundMNewApi/FundMNMangerList?FCODE=' +
        code +
        '&deviceid=web&plat=Iphone&product=EFund&version=6.3.8',
    )
    return (j.Datas || [])
      .filter((row) => row.FCODE === code && row.FEMPDATE && row.MGRNAME)
      .map((r) => ({
        team: r.MGRNAME,
        start: date(r.FEMPDATE),
        end: r.LEMPDATE === '--' ? null : date(r.LEMPDATE),
        days: num(r.DAYS),
        roi: num(r.PENAVGROWTH),
      }))
      .sort((a, b) => b.start.localeCompare(a.start))
  })
}
export function evaluateManager(teams, fund) {
  const current = teams.find((r) => r.end === null)
  if (!current) return null
  const bars = fund.bars.filter((b) => b.date >= current.start)
  const annual = fund.cash ? 365 : 252
  const n = bars.length
  const m = stats(
    bars.map((b) => b.price),
    0.02,
    annual,
  )
  const full = n > 1 && Date.parse(bars[0].date) - Date.parse(current.start) <= 10 * day
  const adequate = n >= Math.floor(annual / 2)
  const windows = []
  for (let end = n - 1; end >= 63; end -= 21) windows.push(bars[end].price > bars[end - 63].price)
  const positive = windows.length ? round((windows.filter(Boolean).length / windows.length) * 100) : null
  const notes = [
    current.days < 365 ? '本届管理不足一年，长期评价证据有限' : '可结合不同市场环境复核任期表现',
  ]
  if (!full) notes.push('净值窗口未覆盖完整任期')
  if (adequate) {
    if (m.dd <= -20) notes.push('区间最大回撤超过或达到 20%，关注下行风险')
    if (!fund.cash && m.sharpe != null)
      notes.push(
        m.sharpe >= 1
          ? '样本期风险调整回报较强'
          : m.sharpe < 0
            ? '样本期平均回报低于假设无风险水平'
            : '样本期风险调整回报一般',
      )
    if (!fund.cash && positive != null)
      notes.push(
        positive >= 65 ? '滚动正收益较稳定' : positive < 40 ? '滚动正收益窗口偏少' : '滚动表现存在差异',
      )
  } else notes.push('净值样本不足半年，暂缓风险评价')
  if (/指数|ETF/.test(fund.type + fund.name))
    notes.push('被动产品需另核对跟踪误差，涨幅不等于主动管理能力')
  return {
    current,
    prior: teams.filter((t) => t !== current).slice(0, 5),
    start: bars[0]?.date,
    end: bars.at(-1)?.date,
    n,
    full,
    roi: n > 1 ? round(m.roi) : null,
    dd: n > 1 ? round(m.dd) : null,
    sharpe: adequate && !fund.cash ? round(m.sharpe) : null,
    positive: adequate && !fund.cash ? positive : null,
    windows: windows.length,
    notes,
  }
}
export function periodReturns(code) {
  if (!/^\d{6}$/.test(code)) throw Error('基金代码无效')
  return memo('peer-fund:' + code, 3600000, async () => {
    const d = await json(
      'https://fundmobapi.eastmoney.com/FundMNewApi/FundMNPeriodIncrease?FCODE=' +
        code +
        '&deviceid=web&plat=Iphone&product=EFund&version=6.3.8',
    )
    if (d.Expansion?.ISUPDATING) return null
    return { date: date(d.Expansion?.TIME), rows: d.Datas || [] }
  })
}
export function teamPeers(current, source) {
  if (!current?.start || !source?.date) return []
  const available = (Date.parse(source.date) - Date.parse(current.start)) / day
  const periods = {
    '3Y': [92, '近3月'],
    '6Y': [184, '近6月'],
    '1N': [366, '近1年'],
    '2N': [731, '近2年'],
    '3N': [1096, '近3年'],
  }
  return source.rows.flatMap((x) => {
    const p = periods[x.title]
    const ret = num(x.syl),
      mean = num(x.avg),
      rank = num(x.rank),
      size = num(x.sc)
    if (!p || !(available >= p[0]) || ret == null || mean == null || !(rank > 0 && size >= rank))
      return []
    return [{ label: p[1], date: source.date, roi: ret, avg: mean, edge: round(ret - mean), rank, size }]
  })
}

// These records are today's view of past reports, not a point-in-time archive.
export async function fiscalHistory(symbol, current) {
  if (!current || !/^(sh|sz|bj)\d{6}$/.test(symbol)) return null
  return memo('annual-review:' + symbol + current.period, 4 * 3600000, async () => {
    const codes = [symbol.slice(2)]
    const [main, cash, income] = await Promise.all(
      ['RPT_LICO_FN_CPD', 'RPT_DMSK_FN_CASHFLOW', 'RPT_DMSK_FN_INCOME'].map((k) =>
        rows(k, codes, 55, 3653),
      ),
    )
    const data = joinReports([main, cash, [], income])[symbol] || []
    const series = data
      .filter((r) => r.period.slice(4) === current.period.slice(4) && r.period <= current.period)
      .map(({ period, notice, roe, profit, adjusted, revenue, operating, free }) => ({
        period,
        notice,
        roe,
        profit,
        adjusted,
        revenue,
        operating: current.bank ? null : operating,
        free,
      }))
    if (series.length < 2 || series[0].period !== current.period || series[0].profit !== current.profit)
      return null
    const profits = series.map((x) => x.adjusted).filter(Number.isFinite)
    const flows = series.map((x) => x.free).filter(Number.isFinite)
    const previous = series
      .slice(1)
      .map((x) => x.roe)
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    return {
      series,
      profitable: profits.filter((p) => p > 0).length,
      profitPeriods: profits.length,
      positiveFCF: flows.filter((p) => p > 0).length,
      fcfPeriods: flows.length,
      typicalROE:
        previous.length >= 3
          ? round(
              (previous[Math.floor((previous.length - 1) / 2)] +
                previous[Math.floor(previous.length / 2)]) /
                2,
            )
          : null,
    }
  })
}
