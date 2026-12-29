import { conflict, proofLabel } from './proof.mjs'
import { abovePrice, priceConditions, purchaseClass } from './insight.mjs'
import { validSeries } from './events.mjs'
import { marketDay } from './review.mjs'
import { plans, shortGap, waitingBrief } from './waiting.mjs'
import { round, pct, mean, sum } from './lab/stats.mjs'
import { indexes } from './symbol.mjs'

export const cnStock = (s) => /^(?:sh6|sz00|sz30|bj[489])/.test(s)
export const supported = (d) => !!d && !d.fund?.cash && !indexes.includes(d.symbol)
const finite = (v) => Number.isFinite(v) && v > 0
const oneDay = 86400000
const asPct = (value, base) => pct(value / base - 1, 4)
const text = (n) => (n > 0 ? '+' + n + '%' : n + '%')

// Solve the one-step inequalities rather than sampling a coarse grid of prices.
// x > MA20(x), 3*(sum19+x) > sum59+x, sum59+x >= sum60_lag5.
// Check both inside ticks with the actual application classifier. A band may be empty.
export function projectWindow(bars, key, denomination, decimals = 2, band = null) {
  if (
    !Object.hasOwn(plans, key) ||
    !finite(denomination) ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 8
  )
    return null
  const history = bars.slice(-70)
  if (!validSeries(history) || !shortGap(history)) return null
  const x = history.map((b) => b.price),
    price = x.at(-1)
  const sum19 = sum(x.slice(-19)),
    sum59 = sum(x.slice(-59))
  const max = Math.max(...x.slice(-59))
  const hasBase = [0, 1, 2].some((k) => !abovePrice(x.at(-1 - k), mean(x.slice(50 - k, 70 - k))))
  const needs = [
    ['重新站上 20 日线', sum19 / 19],
    ['20 日线高于 60 日线', (sum59 - 3 * sum19) / 2],
    ['60 日线不低于五日前', sum(x.slice(-64, -4)) - sum59],
  ]
  const entry = key === 'entry'
  // priceConditions rounds drawdown as a percentage to four places.
  if (entry) needs.push(['回撤小于 4%', max * 0.9600005])
  else
    needs.push(
      ['反弹高于本次及两次之前的收盘', Math.max(price, x.at(-3))],
      ['回撤小于 12%', max * 0.8800005],
    )
  if (band) needs.push(['远离跌停近似边界', price * (1 - band)])
  const [driver, lower] = needs.sort((a, b) => b[1] - a[1])[0]
  const technical = entry ? (1.06 * sum19) / (20 - 1.06) : max * 0.9600005
  const upper = band ? Math.min(technical, price * (1 + band)) : technical
  const cap =
    upper < technical ? '远离涨停近似边界' : entry ? '偏离 20 日线不超过 6%' : '从高点回撤至少 4%'
  const detail = { driver, cap, possible: false, decimals }
  if (entry && !hasBase)
    return { ...detail, reason: '最近三次都在 20 日线上方。先等一次收回线下或触线，再看能否重新站上。' }
  if (upper < lower)
    return {
      ...detail,
      reason: '下一次无法同时满足“' + driver + '”和“' + cap + '”，需要多等一个观察日。',
    }
  const scale = 10 ** decimals
  const signal = (k) => {
    const trial = (price * (k / scale)) / denomination
    const p = priceConditions([...history.slice(1), { price: trial }])
    return !p.risk && p[key] && (!band || Math.abs(trial / price - 1) < band - 1e-11)
  }
  let low = Math.max(1, Math.floor((lower / price) * denomination * scale) - 1)
  let high = Math.ceil((upper / price) * denomination * scale) + 1
  for (let i = 0; i < 6 && !signal(low); i++) low++
  for (let i = 0; i < 6 && high > 0 && !signal(high); i++) high--
  if (low > high || high <= 0 || !signal(low) || !signal(high))
    return { ...detail, reason: '按可显示精度，下一次没有能同时满足所有条件的区间。' }
  return {
    ...detail,
    possible: true,
    low: low / scale,
    high: high / scale,
    fromPct: asPct(low / scale, denomination),
    toPct: asPct(high / scale, denomination),
  }
}
export function marketAnchor(d, bars) {
  const tail = bars.slice(-70)
  if (
    !supported(d) ||
    !validSeries(tail) ||
    !shortGap(tail) ||
    d.timing.date !== tail.at(-1).date ||
    d.timing.state === 'paused'
  )
    return null
  const last = tail.at(-1)
  const fund = !!d.fund
  // Quotes can already be intraday. Never substitute the intraday quote for a close.
  const listed = fund ? last.nav : (last.rawClose ?? last.price)
  if (!finite(listed)) return null
  const digits = fund ? 4 : cnStock(d.symbol) || d.symbol.startsWith('us') ? 2 : 3
  const raw = round(listed, digits)
  if (!finite(raw)) return null
  const p = priceConditions(tail)
  const validQuote =
    d.quoteDate?.slice(0, 10) !== last.date || !finite(d.price) || Math.abs(raw / d.price - 1) <= 0.01
  const indexRatio = tail.at(-1).price / tail.at(-2).price
  const split = fund && finite(tail.at(-2).nav) && Math.abs(indexRatio - raw / tail.at(-2).nav) > 0.005
  const flagBand =
    d.symbol.startsWith('sh68') || d.symbol.startsWith('sz30')
      ? 0.195
      : d.symbol.startsWith('bj')
        ? 0.295
        : /^\*?ST/i.test(d.name)
          ? 0.045
          : 0.095
  const restricted = cnStock(d.symbol) && Math.abs(indexRatio - 1) >= flagBand - 1e-11
  const conditions = {
    entry: p.entry,
    add: p.add,
    trend: p.trend,
    above: abovePrice(p.price, p.ma20),
    risk: p.risk,
  }
  const windows = Object.fromEntries(
    Object.keys(plans).map((k) => [
      k,
      projectWindow(tail, k, raw, digits, cnStock(d.symbol) ? flagBand : null),
    ]),
  )
  return {
    date: last.date,
    raw: round(raw, 6),
    digits,
    unit: fund ? '已披露净值' : '收盘价',
    validQuote,
    noTrade: !fund && last.volume === 0,
    split,
    restricted,
    conditions,
    windows,
    after20: round((mean(tail.slice(-19).map((b) => b.price)) / last.price) * raw, digits + 1),
    risk: round(
      ((Math.max(...tail.slice(-59).map((b) => b.price)) * 0.85) / last.price) * raw,
      digits + 1,
    ),
  }
}
function financialProblems(d, t, study, problems, notes) {
  const f = d.reports[0]
  if (!f || f.stale) {
    problems.push('缺少近期财报，先补齐资料')
    return
  }
  if (!f.notice || f.notice > t.date) problems.push('财报披露与收盘日期尚未对齐')
  if (!t.financeOK) problems.push(...t.reasons.filter((s) => /财报|归母|扣非|ROE|现金流/.test(s)))
  if (!t.financeOK && !problems.length) problems.push('财报条件未通过')
  const year = d.bridge?.ttm
  if (!Number.isFinite(year?.adjusted)) problems.push('未核对近四季扣非利润')
  else if (year.adjusted <= 0) problems.push('近四季扣非利润尚未转正')
  if (!f.bank) {
    if (!Number.isFinite(year?.operating)) problems.push('缺少近四季经营现金流')
    else if (year.operating <= 0) problems.push('近四季经营现金流尚未转正')
    if (year?.free < 0) notes.push('近四季自由现金流为负，核对扩张投入与回款')
  } else notes.push('单独核查资产质量、拨备和资本充足性')
  if (conflict(study))
    problems.unshift(study?.proof ? proofLabel(study.proof) : '公告与财报接口存在差异，暂停判断')
  else if (study?.proof?.state === 'partial') notes.push(proofLabel(study.proof))
  else if (!study?.filing?.check) notes.push('未完成公告数字交叉核验')
  if (study?.lens?.percentile >= 0.75) notes.push('当前倍数处于自身历史高四分位，检查业绩能否兑现')
}
/** @param {{mode?:string,limit?:number|null,now?:number}} [options] */
export function entryDecision(d, study, options = {}) {
  const { mode = 'entry', limit = null, now = Date.now() } = options
  if (!Object.hasOwn(plans, mode) || (limit !== null && !finite(limit))) throw Error('入场条件不正确')
  const t = d.timing,
    a = d.anchor
  const rule = plans[mode]
  const day = marketDay(d.symbol, now)
  const base = {
    mode,
    rule,
    limit,
    date: t.date,
    raw: a?.raw ?? null,
    unit: a?.unit,
    trend: a?.conditions?.trend,
    above: a?.conditions?.above,
  }
  const stopped = (why) => ({
    ...base,
    state: 'paused',
    label: '暂停判断',
    issues: [why],
    notes: [],
    atLimit: false,
    shape: false,
    window: null,
  })
  if (!supported(d)) return stopped('该品种不适合按此方法追踪')
  if (
    t.state === 'paused' ||
    !a ||
    a.date !== t.date ||
    !Number.isFinite(Date.parse(t.date)) ||
    day < t.date ||
    Date.parse(day) - Date.parse(t.date) > 4 * oneDay
  )
    return stopped('收盘或净值数据不足、滞后或中断')
  if (!a.validQuote || a.noTrade) return stopped('同日价格无法核对或无成交')
  if (
    study &&
    (study.date !== t.date || study.symbol !== d.symbol || study.report !== d.reports[0]?.period)
  )
    return stopped('研究对象或报告期发生变化')
  const issues = [],
    notes = []
  const c = a.conditions
  if (cnStock(d.symbol)) financialProblems(d, t, study, issues, notes)
  else if (!d.fund) notes.push('只核对价格形态，未检验该市场的公司财报')
  if (d.fund) {
    const access = purchaseClass(d.fund.status)
    if (!['开放申购', '限大额'].includes(access)) issues.push('暂不开放申购或申购状态不明')
    if (access === '限大额') notes.push('限大额，先核实销售渠道与限额')
    if (a.split) issues.push('可能发生分红或折算，重新核对净值上限')
    notes.push('净值公布后才可复核，实际申购净值尚未知')
  }
  if (a.restricted) issues.push('涨跌幅接近交易限制，等待可交易性恢复')
  if (c.risk) issues.push(t.dd <= -15 ? '距高点回撤已达 15%' : '连续两次收低于 60 日线')
  const atLimit = limit === null || a.raw <= limit + 1e-9
  const shape = c[mode] && !c.risk
  const state = issues.length ? 'blocked' : !atLimit ? 'price' : shape ? 'confirmed' : 'watch'
  const w = a.windows[mode]
  const blockedByLimit = w?.possible && limit != null && limit < w.low
  const label = {
    blocked: '先复核风险',
    price: '等待价格条件',
    confirmed: '观察条件满足',
    watch: '等待形态确认',
  }[state]
  let next
  if (issues.length) next = issues[0]
  else if (state === 'confirmed')
    next = '本次条件满足。再核实估值和可交易性，跌回 20 日线或趋势转弱就重新评估。'
  else if (blockedByLimit) next = '目前上限低于下一次确认所需区间。即使触价，仍需等待新的收盘形态。'
  else if (!w?.possible) next = w?.reason || '等待更多有效数据'
  else {
    const upper = limit == null ? w.high : Math.min(w.high, limit)
    next =
      '假设无除权或分红，下一次' +
      (d.fund
        ? '净值变动约 ' + text(w.fromPct) + ' 至 ' + text(asPct(upper, a.raw))
        : '收盘在 ' + w.low + ' 至 ' + upper) +
      '，才可能满足价格形态。'
  }
  return {
    ...base,
    atLimit,
    shape,
    window: w,
    blockedByLimit,
    state,
    label,
    issues: [...new Set(issues)],
    notes,
    next,
    fail: '重新收至 20 日线或以下、中期趋势转弱、风险或准入条件变化时重新核验。',
    source: d.source,
    notice: d.reports[0]?.notice,
    team: d.team?.current?.start,
    report: d.reports[0]?.period,
    access: d.fund?.status,
    wait: waitingBrief(study?.review?.waiting, mode),
  }
}
