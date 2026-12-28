const num = (n) => (Number.isFinite(n) ? Number(n.toFixed(4)) : null)
const calc = (a, b, fn) => (Number.isFinite(a) && Number.isFinite(b) ? num(fn(a, b)) : null)
const subtract = (a, b) => calc(a, b, (x, y) => x - y)
export function earningsBridge(records) {
  const f = records[0]
  if (!f) return null
  const year = Number(f.period.slice(0, 4)),
    quarter = Number(f.period.slice(5, 7)) / 3
  const prev = records.find((x) => x.period === year + ['', '', '-03-31', '-06-30', '-09-30'][quarter])
  const annual = records.find((x) => x.period === year - 1 + '-12-31')
  const prior = records.find((x) => x.period === year - 1 + f.period.slice(4))
  const fields = ['revenue', 'profit', 'adjusted', 'operating', 'free']
  const q = Object.fromEntries(
    fields.map((k) => [k, quarter === 1 ? num(f[k]) : subtract(f[k], prev?.[k])]),
  )
  const ttm = Object.fromEntries(
    fields.map((k) => [
      k,
      quarter === 4 ? num(f[k]) : calc(annual?.[k], subtract(f[k], prior?.[k]), (a, b) => a + b),
    ]),
  )
  // To have positive TTM earnings at t+1, Q(t+1) must exceed
  // minus the sum of the last THREE single quarters. Current YTD alone
  // is sufficient only in Q3, immediately before the annual report.
  const nextEnd = ['', '06-30', '09-30', '12-31', '03-31'][quarter]
  const nextYear = year + (quarter === 4 ? 1 : 0)
  const priorNext = records.find((r) => r.period === String(nextYear - 1) + '-' + nextEnd)
  const lastThree =
    quarter === 3
      ? num(f.adjusted)
      : quarter === 4
        ? subtract(f.adjusted, priorNext?.adjusted)
        : calc(subtract(annual?.adjusted, priorNext?.adjusted), f.adjusted, (a, b) => a + b)
  const nextReport = nextEnd
    ? {
        period: nextYear + '-' + nextEnd,
        adjustedQuarterForPositiveTTM: lastThree == null ? null : -lastThree,
        adjustedQuarterForPositiveYTD: quarter === 4 ? 0 : f.adjusted == null ? null : -f.adjusted,
        priorYearQuarter:
          quarter === 4 ? num(priorNext?.adjusted) : subtract(priorNext?.adjusted, prior?.adjusted),
      }
    : null
  const nonRecurring = subtract(f.profit, f.adjusted)
  return {
    period: f.period,
    quarter,
    nextReport,
    quarterly: q,
    ttm,
    nonRecurring,
    priorAdjusted: num(prior?.adjusted),
    nonRecurringShare: f.profit > 0 ? calc(nonRecurring, f.profit, (a, b) => (a / b) * 100) : null,
    adjustedMargin: f.revenue > 0 ? calc(f.adjusted, f.revenue, (a, b) => (a / b) * 100) : null,
    marginChange:
      prior?.revenue > 0 && f.revenue > 0
        ? calc(f.adjusted, prior.adjusted, (a, b) => 100 * (a / f.revenue - b / prior.revenue))
        : null,
    gapToBreakEven: ttm.adjusted < 0 ? -ttm.adjusted : null,
  }
}

export function levels(bars, timing) {
  if (!timing?.ma20 || bars.length < 70) return null
  const x = bars.slice(-70).map((b) => b.price)
  const price = x.at(-1)
  const mean = (q) => q.reduce((a, b) => a + b, 0) / q.length
  const high = Math.max(...x.slice(-59))
  const next20 = mean(x.slice(-19)),
    next60 = mean(x.slice(-59))
  const to = (v) => ({ value: num(v), change: num((v / price - 1) * 100) })
  return {
    now: num(price),
    next20: to(next20),
    next60: to(next60),
    risk: to(high * 0.85),
    entry: to(high * 0.96),
    add: to(high * 0.88),
    below60: price < mean(x.slice(-60)),
    prev3: num(x.at(-3)),
    trendMinimum: to(
      (x.slice(-59).reduce((a, b) => a + b, 0) - 3 * x.slice(-19).reduce((a, b) => a + b, 0)) / 2,
    ),
    risingAt: to(60 * mean(x.slice(-64, -4)) - 59 * next60),
    hasCrossBase: [0, 1, 2].some((i) => x.at(-1 - i) <= mean(x.slice(50 - i, 70 - i))),
  }
}

// Hypothetical next observation in the same adjusted-price units. This is a
// conditional check, never a price forecast, order or unadjusted market quote.
export function testMove(level, move, financeOK = true) {
  if (!level || !Number.isFinite(move) || move <= -100) return null
  const value = level.now * (1 + move / 100)
  const trend = value > level.trendMinimum.value && value >= level.risingAt.value
  const over = value > level.next20.value
  const line = (19 * level.next20.value + value) / 20
  const risk = value <= level.risk.value || (level.below60 && value < level.next60.value)
  const add =
    trend &&
    over &&
    value > level.now &&
    value > level.prev3 &&
    value > level.add.value &&
    value <= level.entry.value
  const entry = trend && over && level.hasCrossBase && value <= line * 1.06 && value > level.entry.value
  return {
    value: num(value),
    line: num(line),
    trend,
    over,
    risk,
    add,
    entry,
    result: risk
      ? '价格风险复核'
      : !financeOK
        ? '基本面或申购条件未通过'
        : entry
          ? '达到建仓观察条件'
          : add
            ? '达到补仓观察条件'
            : '继续观察',
  }
}

export function valuationLens(d) {
  const f = d.reports[0]
  if (!f || f.stale) return null
  const metric = f.bank ? 'PB' : 'PE'
  const multiple = f.bank ? d.pb : d.pe
  const peer = d.peer
  if (!f.bank && f.adjusted == null)
    return { metric, note: '缺少当期扣非盈利，无法核实估值的盈利基础。' }
  if (
    !(multiple > 0) ||
    (!f.bank &&
      ((f.profit != null && f.profit <= 0) ||
        f.adjusted <= 0 ||
        (d.bridge?.ttm.adjusted <= 0 && d.bridge?.ttm.adjusted != null)))
  ) {
    return { metric, note: '估值倍数无效或扣非盈利未转正，不用行业市盈率推算上行空间。' }
  }
  if (!(
    peer?.count >= 4 &&
    peer.metric === metric &&
    peer.median > 0 &&
    Math.abs(Date.parse(d.timing.date) - Date.parse(d.peerDate)) <= 8 * 86400000 &&
    (!d.quoteDate ||
      Math.abs(Date.parse(d.timing.date) - Date.parse(d.quoteDate.slice(0, 10))) <= 8 * 86400000)
  ))
    return { metric, note: '缺少近期同业可比样本，暂不外推估值。' }
  const hurdle = (multiple / peer.median - 1) * 100
  return {
    metric,
    multiple: num(multiple),
    peer: num(peer.median),
    count: peer.count,
    hurdle: num(hurdle),
    basis: f.bank ? '每股净资产' : '每股收益',
    note: '假设未来估值回到当前同业中位数，价格保持不变所需的分母变动。未计分红、稀释、税费或行业重估。',
  }
}
export function firmCheckpoints(d) {
  const f = d.reports[0],
    b = d.bridge
  if (!f || !b) return []
  const follow = []
  if (f.stale) follow.push('先核实新一期财报，旧报告无法通过财务检查。')
  if (f.adjusted != null && f.adjusted <= 0)
    follow.push('下份报告核对单季度扣非净利润能否转正，并检查累计扣非是否仍亏损。')
  if (f.revenueGrowth < 0) follow.push('核对下期营收同比能否恢复正增长，区分销量、价格和低基数。')
  if (!f.bank && f.operating < 0)
    follow.push('核对累计经营净现金流能否转正，检查应收和存货是否占用现金。')
  if (f.bank) follow.push('核对下次披露的资产质量与资本充足程度，不能单凭低市净率判断。')
  if (b.quarterly.profit < 0 && f.adjusted > 0) follow.push('下季度核对单季归母净利润能否转正。')
  if (d.valuation?.hurdle > 0)
    follow.push('核对下一期' + d.valuation.basis + '增速能否消化当前估值溢价。')
  if (!follow.length) follow.push('下次财报对照同季扣非盈利、加权 ROE 和经营现金流，核对增长是否延续。')
  return follow
}

// Use exactly the same grid as the interactive slider. Report only the
// tested points. An empty grid says nothing about moves outside the range.
export function nextScenarios(level, financeOK, disputed = false) {
  if (!level?.now || !level?.trendMinimum) return null
  if (disputed || !financeOK)
    return {
      blocked: true,
      description: disputed
        ? '两项利润未能与公告对齐，暂停入场条件推演。'
        : '财务或申购条件未通过，改变下一次收盘值也无法解除限制。',
    }
  const rows = { entry: [], add: [] }
  for (let step = -150; step <= 150; step++) {
    const move = step / 10
    const x = testMove(level, move, true)
    if (x.risk) continue
    if (x.entry) rows.entry.push(move)
    if (x.add) rows.add.push(move)
  }
  const ranges = (values) => {
    const segments = []
    for (const x of values) {
      const segment = segments.at(-1)
      if (segment && Math.abs(x - segment[1] - 0.1) < 1e-6) segment[1] = x
      else segments.push([x, x])
    }
    return segments
  }
  const label = (x) => (x > 0 ? '+' : '') + x.toFixed(1) + '%'
  const phrase = (intervals) =>
    intervals.length
      ? intervals.map(([a, b]) => (a === b ? label(a) : label(a) + ' 至 ' + label(b))).join('、')
      : '无匹配值'
  const entry = ranges(rows.entry),
    add = ranges(rows.add)
  const explanation =
    !entry.length && !add.length
      ? '没有任何一档同时满足某项入场观察的全部条件。'
      : (entry.length ? '建仓观察覆盖 ' + phrase(entry) : '建仓观察无匹配值') +
        '，' +
        (add.length ? '补仓观察覆盖 ' + phrase(add) : '补仓观察无匹配值') +
        '。'
  return {
    blocked: false,
    entry,
    add,
    description:
      '下个观察日变动从 −15% 到 +15%，每隔 0.1 个百分点检验。' +
      explanation +
      '仅反映规则，未考虑交易限制。',
  }
}
