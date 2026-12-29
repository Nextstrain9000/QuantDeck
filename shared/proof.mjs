// Financial statements report cumulative results. Never sum four YTD rows.
export function components(records) {
  const period = records?.[0]?.period
  if (!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(period)) return []
  const prior = Number(period.slice(0, 4)) - 1
  const annual = period.endsWith('12-31')
  const parts = [{ period, label: annual ? '本年全年' : '本期累计', sign: 1 }]
  if (!annual)
    parts.push(
      { period: prior + '-12-31', label: '上年全年', sign: 1 },
      { period: prior + period.slice(4), label: '上年同期', sign: -1 },
    )
  return parts.map((x) => ({ ...x, record: records.find((r) => r.period === x.period) }))
}
export function fiscalKey(records) {
  return (records || [])
    .map((r) => [r.period, r.notice, r.profit, r.adjusted, r.operating, r.free].join(','))
    .join('|')
}
const fields = ['profit', 'adjusted']
function cents(n) {
  if (!Number.isFinite(n)) return null
  const v = Math.round(n * 100)
  return Number.isSafeInteger(v) ? v : null
}
// Independent calculation in cents from the extracted figures. Nulls never become zero.
export function reconcileTTM(parts, docs, feed, asOf) {
  if (!parts.length) return null
  const rows = parts.map(({ period, sign, label, record }, i) => {
    const doc = docs[i]
    const page = doc?.check?.profitPage,
      values = doc?.check?.values
    const usable =
      Number.isInteger(page) &&
      page > 0 &&
      fields.every((k) => cents(values?.[k]) !== null && cents(record?.[k]) !== null)
    const differences = usable
      ? fields
          .filter((k) => cents(values[k]) !== cents(record[k]))
          .map((field) => ({ field, filing: values[field], feed: record[field] }))
      : []
    const state = !usable
      ? 'partial'
      : differences.length
        ? 'disputed'
        : doc.date > asOf
          ? 'later'
          : 'verified'
    return {
      period,
      sign,
      label,
      date: doc?.date,
      url: doc?.url,
      page,
      state,
      profit: usable ? values.profit : null,
      adjusted: usable ? values.adjusted : null,
      differences,
    }
  })
  const matched = rows.filter((r) => r.state === 'verified').length
  let totals = null
  if (rows.every((r) => r.state !== 'partial' && r.state !== 'later')) {
    const sums = fields.map((k) => rows.reduce((sum, row) => sum + row.sign * cents(row[k]), 0))
    if (sums.every(Number.isSafeInteger)) totals = { profit: sums[0] / 100, adjusted: sums[1] / 100 }
  }
  const comparable = !!totals && fields.every((k) => cents(feed?.[k]) !== null)
  const mismatch = comparable && fields.some((k) => cents(feed[k]) !== cents(totals[k]))
  const state =
    rows.some((r) => r.state === 'disputed') || mismatch
      ? 'disputed'
      : rows.some((r) => r.state === 'later')
        ? 'later'
        : comparable
          ? 'verified'
          : 'partial'
  return { state, matched, totals, rows }
}
export function conflict(study) {
  return (
    study?.proof?.state === 'disputed' ||
    study?.proof?.state === 'later' ||
    !!study?.filing?.check?.discrepancies?.length
  )
}
export function proofLabel(proof) {
  if (!proof) return ''
  const count = proof.matched + '/' + proof.rows.length
  if (proof.state === 'later') return '公告晚于行情观察日，暂停判断'
  if (proof.state === 'disputed') return '近四季利润存在差异，暂停判断'
  if (proof.state === 'partial') return '近四季利润未核验完整 · ' + count + ' 份一致'
  return '近四季利润复算一致 · ' + count + ' 份'
}
const exact = (n) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function proofLines(proof) {
  if (!proof) return []
  const lines = [proofLabel(proof)]
  for (const r of proof.rows) {
    const where = (r.sign === 1 ? '加 ' : '减 ') + r.period + ' ' + r.label + ' · '
    if (r.state === 'partial') lines.push(where + '尚未核对')
    else
      lines.push(
        where +
          '归母 ' +
          exact(r.profit) +
          ' 元，扣非 ' +
          exact(r.adjusted) +
          ' 元，' +
          r.date +
          ' 披露，第 ' +
          r.page +
          ' 页。',
      )
    for (const diff of r.differences)
      lines.push(
        '接口' +
          (diff.field === 'profit' ? '归母' : '扣非') +
          '为 ' +
          exact(diff.feed) +
          ' 元，需核实修订口径。',
      )
  }
  if (proof.totals)
    lines.push(
      '按原文复算近四季归母 ' +
        exact(proof.totals.profit) +
        ' 元，扣非 ' +
        exact(proof.totals.adjusted) +
        ' 元。',
    )
  return lines
}
export function proofBrief(proof) {
  if (!proof) return undefined
  return {
    state: proof.state,
    status: proofLabel(proof),
    totals: proof.totals,
    rows: proof.rows.map(({ period, sign, profit, adjusted, page, state }) => ({
      period,
      sign,
      profit,
      adjusted,
      page,
      state,
    })),
  }
}
