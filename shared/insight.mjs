import { avg } from './engine.mjs'
export const themes = {
  科技成长: /半导体|电子|软件|通信|IT服务|计算机|元件|数字媒体|游戏|自动化/,
  新能源: /电池|电网|光伏|风电|能源金属|电源设备/,
  医药医疗: /医药|制药|医疗|中药|生物制品/,
  消费: /家电|食品|饮料|消费|白酒|零售|调味|养殖|农产品|饲料|广告营销/,
  先进制造: /汽车|乘用车|商用车|设备|航空装备|航海装备|军工|航天|机械|轨交/,
  资源周期: /金属|煤炭|石油|化工|化学|钢|水泥|玻璃|油气|炼化/,
  金融: /银行|证券|保险|多元金融/,
}
export function median(xs) {
  const a = xs.filter(Number.isFinite).sort((a, b) => a - b)
  return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null
}
export function peers(rows, r) {
  const industry = r.fin?.sector
  const field = r.fin?.bank ? 'pb' : 'pe'
  const group = industry ? rows.filter((x) => x.fin?.sector === industry && x[field] > 0) : []
  const values = group.map((x) => x[field])
  const middle = median(values)
  const discount = values.length >= 4 && r[field] > 0 ? (r[field] / middle - 1) * 100 : null
  return { metric: field.toUpperCase(), count: group.length, median: middle, discount, values }
}
export function diversify(rows, on) {
  if (!on) return rows
  const groups = new Map()
  return rows
    .map((row) => {
      const key = row.fin?.sector || '未分类'
      const round = groups.get(key) || 0
      groups.set(key, round + 1)
      return { round, row }
    })
    .sort((a, b) => a.round - b.round)
    .map((x) => x.row)
}
export function reportNotes(f) {
  if (!f) return ['缺少可用财报，无法判断盈利与现金流质量。']
  const notes = []
  if (f.stale) notes.push('报告期超过 200 天，需复核最新披露。')
  if (f.profit != null && f.profit <= 0) notes.push('本期归母亏损，市盈率参考意义有限。')
  if (f.turnaround) notes.push('上年同期亏损，本期扭亏，增速受低基数影响。')
  if (f.growth != null && f.revenueGrowth != null)
    notes.push(
      f.growth < 0 && f.revenueGrowth > 0
        ? '增收未增利，需查成本、费用和减值。'
        : f.growth > 0 && f.revenueGrowth > 0
          ? '营收与归母利润同比均增长。'
          : f.revenueGrowth < 0
            ? '收入同比收缩，核对需求与价格变化。'
            : '收入或利润增长尚待确认。',
    )
  if (f.profit > 0 && f.adjusted != null && f.adjusted / f.profit < 0.7)
    notes.push('扣非利润低于归母利润七成，关注一次性损益。')
  if (f.roeChange != null && f.roeChange <= -2) notes.push('加权 ROE 同比下降至少 2 个百分点。')
  if (f.bank) notes.push('金融企业单独看市净率和 ROE，需另查资产质量、拨备或偿付能力。')
  else {
    if (f.operating != null && f.operating < 0) notes.push('经营现金净流出，复核应收、存货与季节性。')
    else if (f.conversion != null)
      notes.push(
        f.conversion >= 1 ? '经营现金流覆盖归母净利润。' : '经营现金流低于归母净利润，留意回款节奏。',
      )
    if (f.free != null && f.free < 0)
      notes.push('扣除长期资产购建支出后现金流为负，需区分扩张和经营压力。')
    if (f.debt >= 70) notes.push('资产负债率达到 70%，需结合同业和债务期限。')
  }
  return notes
}
const fixed = (x) => Number(x.toFixed(4))
export function signal(
  bars,
  { fin = null, requiresReport = false, cash = false } = {},
  now = Date.now(),
) {
  const last = bars.at(-1),
    date = last?.date
  const pause = (why) => ({ date, state: 'paused', label: '暂停判断', reasons: [why], checks: [] })
  if (cash) return pause('货币基金不适用趋势择时。')
  if (
    !last ||
    bars.length < 70 ||
    bars
      .slice(-70)
      .some(
        (b, i, all) =>
          !(b.price > 0) ||
          !Number.isFinite(b.price) ||
          !Number.isFinite(Date.parse(b.date)) ||
          (i && b.date <= all[i - 1].date),
      )
  )
    return pause('有效日线不足 70 条或时间序列异常。')
  const age = now - Date.parse(date)
  if (age < -86400000 || age > 8 * 86400000) return pause('最新观察日异常或滞后超过 8 天。')
  const x = bars.map((b) => b.price)
  const ma = (n, lag = 0) => avg(x.slice(x.length - n - lag, x.length - lag))
  const ma20 = ma(20),
    ma60 = ma(60),
    price = last.price
  const dd = fixed((price / Math.max(...x.slice(-60)) - 1) * 100)
  const cross = [1, 2, 3].some((i) => x.at(-1 - i) <= ma(20, i)) && price > ma20
  const rising = ma60 >= ma(60, 5)
  const trend = ma20 > ma60 && rising
  const rebound = price > ma20 && price > x.at(-2) && price > x.at(-4)
  const risk = (price < ma60 && x.at(-2) < ma(60, 1)) || dd <= -15
  const reportMissing =
    requiresReport &&
    (!fin ||
      fin.stale ||
      fin.roe == null ||
      fin.profit == null ||
      fin.growth == null ||
      (!fin.bank && fin.operating == null))
  const weak =
    fin &&
    !fin.stale &&
    ((fin.profit != null && fin.profit <= 0) ||
      (fin.roe != null && fin.roe <= 0) ||
      (fin.growth != null && fin.growth <= -20) ||
      (!fin.bank && fin.operating != null && fin.operating < 0))
  const pauseAdd = !!(weak || reportMissing)
  const entry = trend && cross && dd > -4 && price <= ma20 * 1.06
  const add = trend && dd <= -4 && dd > -12 && rebound
  const state = risk || weak ? 'risk' : pauseAdd ? 'wait' : add ? 'add' : entry ? 'entry' : 'wait'
  const checks = [
    { name: '趋势', ok: trend, detail: '20 日均线高于 60 日均线，60 日均线不低于 5 个观察日前' },
    {
      name: '建仓观察',
      ok: state === 'entry',
      detail: '趋势成立，近 3 日重新站上 20 日线，偏离不超 6%，距 60 日高点回撤小于 4%',
    },
    {
      name: '补仓观察',
      ok: state === 'add',
      detail: '趋势成立，距 60 日高点回撤 4% 至不足 12%，收于 20 日线上方且高于前一日和 3 日前',
    },
    {
      name: '风险约束',
      ok: !risk && !pauseAdd,
      detail: '连续两日低于 60 日线或回撤达到 15% 时提示风险。A 股另核对盈利、ROE 和经营现金流',
    },
  ]
  const reasons = []
  if (risk) reasons.push(dd <= -15 ? '60 日高点以来回撤达到 15%。' : '连续两次收盘低于 60 日均线。')
  if (weak) {
    if (fin.profit != null && fin.profit <= 0) reasons.push('本期归母净利润非正。')
    if (fin.roe != null && fin.roe <= 0) reasons.push('本期加权 ROE 非正。')
    if (fin.growth != null && fin.growth <= -20)
      reasons.push('归母净利润同比下降 ' + Math.abs(fin.growth).toFixed(1) + '%。')
    if (!fin.bank && fin.operating != null && fin.operating < 0)
      reasons.push('经营现金流为负，需核实回款情况。')
  }
  if (reportMissing) reasons.push('A 股必要财报数据缺失或过期，暂缓建仓和补仓观察。')
  if (!requiresReport) reasons.push('仅按行情判断，未核验公司财报和持仓成本。')
  if (state === 'wait' && !pauseAdd)
    reasons.push(
      !trend
        ? '中期趋势尚未确认。'
        : dd <= -12
          ? '当前回撤超出补仓观察范围。'
          : '等待重新站上均线或回撤企稳，避免仅因下跌而补仓。',
    )
  if (state === 'entry' || state === 'add')
    reasons.unshift(checks[state === 'add' ? 2 : 1].detail + '。若趋势或财务条件失效，请重新评估。')
  return {
    state,
    label: { entry: '建仓观察', add: '补仓观察', risk: '风险复核', wait: '继续观察' }[state],
    date,
    ma20: fixed(ma20),
    ma60: fixed(ma60),
    dd: fixed(dd),
    price: fixed(price),
    bias: fixed((price / ma20 - 1) * 100),
    checks,
    reasons,
  }
}
