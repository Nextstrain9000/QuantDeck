// Only reconcile rows whose issuer, reporting period, unit and column order are identifiable.
// Header text is compacted for matching. Money values retain their PDF cell boundaries.
const numeric = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/
const change =
  /^(?:[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%|\((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%\)|不适用|[-—]+)$/
const scales = { 百万元: 1e6, 万元: 1e4, 千元: 1e3, 元: 1 }
const headings = /(\d{4})年(第三季度|三季度|第一季度|一季度|半年度|年度)报告/
const kinds = {
  第三季度: '09-30',
  三季度: '09-30',
  第一季度: '03-31',
  一季度: '03-31',
  半年度: '06-30',
  年度: '12-31',
}

export function sameIssuer(pages, code, period) {
  const texts = pages.slice(0, 10).map((s) =>
    s
      .replace(/\s/g, '')
      .replace(/(\d)\|+(?=\d)/g, '$1 ')
      .replaceAll('|', ''),
  )
  if (!/^\d{6}$/.test(code) || !/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(period)) return false
  const front = texts.slice(0, 3).join(' ')
  const heading = front.replaceAll(' ', '').match(headings)
  if (heading && heading[1] + '-' + kinds[heading[2]] !== period) return false
  const cover = front.match(/(?:证券|股票|公司)代码[：:]?(\d{6})(?!\d)/)
  if (cover) return cover[1] === code
  // A ticker inside the glossary, a list of holdings or a related party's name is insufficient.
  return (
    !!heading &&
    texts
      .slice(0, 10)
      .some(
        (t) =>
          t.match(
            /公司(?:简介|信息|基本情况).{0,120}股票简称.{1,32}股票代码[：:]?(\d{6})(?!\d)/,
          )?.[1] === code,
      )
  )
}
function tableLayout(header, period, bank) {
  const year = Number(period.slice(0, 4))
  const quarter = period.slice(5)
  if (/调整前|调整后|重述前|重述后/.test(header)) return null
  if (bank) {
    if (quarter === '09-30' && header.includes(year + '年7-9月同比增减' + year + '年1-9月同比增减'))
      return 'ytd'
    if (
      quarter === '12-31' &&
      header.includes(year + '年' + (year - 1) + '年' + (year - 2) + '年本年同比增减')
    )
      return 'compare3'
    if (
      quarter === '06-30' &&
      header.includes(year + '年1-6月' + (year - 1) + '年1-6月' + (year - 1) + '年1-12月本期同比增减')
    )
      return 'compare3'
    if (quarter === '03-31' && header.includes(year + '年1-3月' + (year - 1) + '年1-3月同比增减'))
      return 'compare'
    return null
  }
  if (quarter === '09-30') return 'ytd'
  if (quarter === '12-31') {
    return header.includes(year + '年' + (year - 1) + '年') &&
      /本(?:年|期)比上年(?:同期)?增减/.test(header)
      ? 'compare'
      : null
  }
  return /本报告期(?:[（(]1-6月[）)])?上年同期本报告期比上年同期增减/.test(header) ? 'compare' : null
}
const rowName =
  /(归属于上市公司股东的(?:扣除非经常性损益的)?净利润|(?:扣除非经常性损益后)?归属于本行股东的净利润)(?:[（(](千元|万元|百万元|元)[）)])?$/
export function tablePair(page, period, prior = '', next = '') {
  // Join only a split label with its exact continuation after the same running title.
  // The amounts must still all come from the first page.
  const title = page.replace(/[\s|]/g, '').match(/^(.{3,50}\d{4}年第一季度报告)\d+\/\d+/)?.[1]
  if (
    title &&
    next.startsWith(title) &&
    /^\d+\/\d+非经常性损益的净利润经营活动/.test(next.slice(title.length))
  ) {
    page = page.replace(
      /归属于上市公司股东的扣除(?=[\s|,.\d-]+$)/,
      '归属于上市公司股东的扣除非经常性损益的净利润',
    )
  }
  const clean = page
    .replace(/[−－]/g, '-')
    .replace(/(\d)\|+(\.\d{2})(?=\||$)/g, '$1$2')
    .split('|')
    .map((x) => x.replace(/\s/g, ''))
    .filter(Boolean)
  const result = {}
  let prefix = ''
  for (let i = 0; i < clean.length; i++) {
    const header = prefix
    prefix = (prefix + clean[i]).slice(-1100)
    if (!numeric.test(clean[i])) continue
    const row = header.match(rowName)
    if (!row) continue
    const bank = row[1].includes('本行')
    // Bank tables may start on the preceding page. Require an explicit year sequence,
    // a currency and a matching chapter on both pages before carrying a header forward.
    const carry =
      bank &&
      /第二章会计数据和财务指标/.test(prior) &&
      /第二章会计数据和财务指标/.test(header) &&
      !header.includes('单位')
    const before = carry ? prior.slice(-1600) + header : header
    const unit = row[2] || [...before.matchAll(/单位[：:](?:人民币)?(千元|万元|百万元|元)/g)].at(-1)?.[1]
    if (!unit || /币种[：:](?!人民币)/.test(before)) continue
    const layout = tableLayout(before, period, bank)
    if (!layout) continue
    const rate = (v) =>
      change.test(v) || (/增减(?:变动幅度)?[（(]%[）)]/.test(before) && numeric.test(v))
    const pos = layout === 'ytd' ? i + 2 : i
    if (layout === 'ytd') {
      if (!rate(clean[i + 1]) || !numeric.test(clean[pos]) || !rate(clean[pos + 1])) continue
      if (numeric.test(clean[i + 1]) && !/年初至报告期末/.test(before)) continue
    } else {
      const last = i + (layout === 'compare' ? 2 : 3)
      if (!clean.slice(i + 1, last).every((n) => numeric.test(n)) || !rate(clean[last])) continue
    }
    const field = row[1].includes('扣除') ? 'adjusted' : 'profit'
    if (field in result) return null
    result[field] = Number((Number(clean[pos].replaceAll(',', '')) * scales[unit]).toFixed(2))
  }
  return Number.isSafeInteger(Math.round(result.profit * 100)) &&
    Number.isSafeInteger(Math.round(result.adjusted * 100))
    ? result
    : null
}
