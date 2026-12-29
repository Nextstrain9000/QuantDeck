const format = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : '—')
const cash = (v) => (Math.abs(v) >= 1e8 ? format(v / 1e8) + ' 亿元' : format(v / 10000) + ' 万元')
const pct = (v) => format(100 * v) + '%'
const points = (v) => format(100 * v) + ' 个百分点'
export function hurdleLines(lens) {
  if (!lens) return []
  if (lens.error) return [lens.error]
  const { central: c, compression, years, hurdle } = lens.defaults
  const noun = lens.bank ? '净资产' : '年归母利润'
  const multiple = lens.bank ? '市净率' : '市盈率'
  const origin = lens.historical ? '过去 ' + lens.sample + ' 个已结束月份正倍数的中位数' : '演示假设'
  return [
    '以 ' +
      lens.date +
      ' 的收盘价 ' +
      format(lens.price) +
      ' 元为起点，假设 ' +
      years +
      ' 年内价格年化回报 ' +
      pct(hurdle) +
      '，期末' +
      multiple +
      '为 ' +
      format(c.multiple) +
      ' 倍（' +
      origin +
      '），届时需有' +
      noun +
      ' ' +
      cash(c.needed) +
      '。',
    c.growth != null
      ? '对应' +
        noun +
        '年化变化 ' +
        pct(c.growth) +
        '。' +
        (compression?.growth != null
          ? '若期末倍数较当前下降 30%，所需年化变化为 ' + pct(compression.growth) + '。'
          : '')
      : '当前盈利基础不稳，不能用增速外推。' +
        (Number.isFinite(lens.recurring)
          ? '近四季扣非 ' +
            cash(lens.recurring) +
            '。' +
            (c.gap > 0 ? '若要完全靠经常性盈利满足假设，还差 ' + cash(c.gap) + '。' : '')
          : ''),
    '以上假设股本不变，未计分红和费用，仅衡量兑现难度。',
  ]
}
export function fundLines(style) {
  if (!style) return []
  if (style.error) return [style.error]
  const s = style.within ? style.team : style.all
  const scope = style.within
    ? '训练期和检验期均落在当前团队任期内。'
    : '按基金整体比较，不能归因给现任经理。'
  return [
    style.statement + '。' + scope,
    s.from +
      ' 至 ' +
      s.to +
      ' 的 ' +
      s.n +
      ' 个检验月，基金累计 ' +
      pct(s.fund) +
      '，用过去 24 个月拟合并空出一个月的风格组合累计 ' +
      pct(s.benchmark) +
      '。',
    '平均每月相差 ' +
      points(s.mean) +
      (s.ci
        ? '，按三个月为一组重采样，95% 区间为 ' + format(100 * s.ci[0]) + ' 至 ' + points(s.ci[1])
        : '') +
      '。' +
      style.caveat,
  ]
}
export function strategyLines(s) {
  if (!s) return []
  const row = s.preview
  return [
    s.rule + ' 截至 ' + s.asOf + '，' + s.status + '。',
    row
      ? '当日预览' + (row.rank ? '排第 ' + row.rank + '，' : '，') + row.reason + '。' + s.guidance
      : s.guidance,
  ]
}
export function decisionSections(study) {
  return [
    ['当前价格需要什么业绩', hurdleLines(study?.lens)],
    ['基金能否跑赢相近风格', fundLines(study?.style)],
    ['跨期策略核验', strategyLines(study?.strategy)],
  ].filter(([, lines]) => lines.length)
}
