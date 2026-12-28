import { purchaseClass, themes, diversify } from './insight.mjs'

// Scores and exclusions are separate. A good relative rank is not permission
// to ignore missing or dated information, a failed risk check or a closed fund.
export function selectResearch(rows, intent, question, now = Date.now()) {
  const { theme, domestic, stock, timing } = intent
  const pool = theme ? rows.filter((r) => themes[theme]?.test(r.fin?.sector || '')) : rows
  const blocked = [],
    passed = []
  const risk = /风险复核|排雷|风险最高|风险最大|避开哪些/.test(question)
  const limit = /不要限额|不限额|不限制大额|仅开放申购/.test(question)
  const dates = pool
    .map((r) => r.date)
    .filter(Boolean)
    .sort()
  const latest = dates.at(-1)
  for (const r of pool) {
    const age = now - Date.parse(r.date)
    const reason =
      !Number.isFinite(age) || age > 8 * 86400000 || age < -86400000 || r.action === '暂停判断'
        ? '观察日期异常、滞后或样本不足'
        : domestic && (!r.fin || r.fin.stale)
          ? '缺少有效财报'
          : !stock &&
              (limit
                ? purchaseClass(r.purchase) !== '开放申购'
                : !['开放申购', '限大额'].includes(purchaseClass(r.purchase)))
            ? '申购未通过 · ' + (r.purchase || '待核实')
            : risk && r.action !== '风险复核'
              ? '未触发风险复核'
              : !risk && r.action === '风险复核'
                ? r.reason || '触发风险复核'
                : !risk && r.financeOK === false
                  ? r.reason || '基本条件未通过'
                  : timing &&
                      !(
                        (r.action === '补仓观察' && /补仓|加仓/.test(question)) ||
                        (r.action === '建仓观察' && question.includes('建仓'))
                      )
                    ? r.reason || '未达到所问的观察条件'
                    : ''
    if (reason)
      blocked.push({
        name: r.name,
        symbol: r.symbol,
        score: r.score,
        date: r.date,
        near: r.near,
        dd: r.dd,
        reason,
      })
    else passed.push(r)
  }
  return {
    picks: diversify(passed, domestic),
    screen: {
      date: latest,
      pool: pool.length,
      passed: passed.length,
      exclusions: blocked.length,
      examples: blocked.slice(0, 2),
      rule: [
        risk ? '仅风险复核' : '排除风险复核和暂停判断',
        domestic ? '须有有效财报' : '',
        !stock ? (limit ? '仅开放申购' : '可申购，含限额') : '',
        timing ? '仅符合所问择时状态' : '',
      ]
        .filter(Boolean)
        .join('，'),
    },
  }
}
export function screenExplanation(s) {
  if (!s) return ''
  return (
    '在 ' +
    s.pool +
    ' 个样本中保留 ' +
    s.passed +
    ' 个。' +
    s.rule +
    '。' +
    (s.examples?.length
      ? '\n排除对照 · ' +
        s.examples
          .map(
            (x) =>
              x.name +
              '（' +
              Number(x.score).toFixed(1) +
              ' 分）' +
              x.reason.replace(/[。]$/, '') +
              (Number.isFinite(x.near?.drawdown60) && !x.reason.includes('距 60 日高点')
                ? '，当前距 60 日高点 ' + x.near.drawdown60.toFixed(2) + '%'
                : ''),
          )
          .join('。') +
        '。'
      : '')
  )
}
