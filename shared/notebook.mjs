import { conflict, proofLines } from './proof.mjs'
import { entryLines, pinLines } from './decision-context.mjs'
import { decisionSections } from './decision-text.mjs'
import { nextScenarios } from './accounting.mjs'
const num = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '暂无')
const pct = (n) => (Number.isFinite(n) ? num(n) + '%' : '暂无')
const yuan = (n) => (Number.isFinite(n) ? num(n / 10000) + ' 万元' : '暂无')
// Export only explicit public evidence and, if requested, the visible answer.
// No connection configuration, conversation history, or provider metadata.
export function noteText(d, study, answer = '') {
  const t = d.timing,
    f = d.reports[0],
    o = study.outline,
    p = study.positions
  const lines = [
    'QuantDeck · 研究记录',
    d.name + '  ' + d.symbol,
    '观察日 ' + t.date + ' · ' + d.source,
    '规则状态 · ' + (conflict(study) ? '暂停判断，先核对公告' : t.label),
    ...(o.headline === t.label ? [] : [o.headline]),
    ...t.reasons,
  ]
  if (t.ma20 != null)
    lines.push(
      (d.fund ? '收益指数 ' : '复权收盘 ') +
        t.price +
        '  MA20 ' +
        t.ma20 +
        '  MA60 ' +
        t.ma60 +
        '  60 日回撤 ' +
        pct(t.dd),
    )
  const scenario = nextScenarios(d.levels, t.financeOK, conflict(study))
  if (scenario) lines.push('下次观察 · ' + scenario.description)
  if (t.eligibility) lines.push('基本条件 · ' + t.eligibility)
  for (const check of t.checks)
    lines.push((check.ok ? '[满足] ' : '[未满足] ') + check.name + '  ' + check.detail)
  for (const [label, list] of [
    ['支持证据', o.supporting],
    ['反对证据', o.opposing],
    ['下次复核', o.next],
    ['数据局限', o.caveats],
  ]) {
    if (list.length) lines.push('', '【' + label + '】', ...list.map((s) => '· ' + s))
  }
  for (const view of study.entry ? [study.entry] : Object.values(study.conditions || {}))
    lines.push('', '【入场观察 · ' + view.rule + '】', ...entryLines(view))
  if (study.capLine) lines.push('', '【观察价假设】', study.capLine)
  if (study.pin) lines.push('', '【定点追踪】', ...pinLines(study.pin))
  for (const [title, items] of decisionSections(study)) lines.push('', '【' + title + '】', ...items)
  if (f && d.bridge) {
    const b = d.bridge
    const v = d.valuation
    if (d.quoteDate) {
      lines.push(
        '',
        '【估值口径】',
        '腾讯财经 · ' + d.quoteDate + ' · PE ' + num(d.pe) + ' · PB ' + num(d.pb),
      )
      if (d.peer?.to)
        lines.push(
          '同行报价 ' +
            d.peer.from +
            ' 至 ' +
            d.peer.to +
            ' · ' +
            d.peer.count +
            ' 家 · ' +
            d.peer.metric +
            ' 中位数 ' +
            (d.peer.count >= 4 ? num(d.peer.median) : '可比样本不足'),
        )
      if (v?.hurdle != null && !conflict(study))
        lines.push(v.basis + '变动门槛 ' + pct(v.hurdle) + '，仅用于同业倍数回归情景。')
    }
    lines.push(
      '',
      '【财务拆解】',
      f.period + ' · 东方财富 · 披露 ' + f.notice,
      '指标 / 本年累计 / 单季 / 滚动四季',
    )
    for (const [key, name] of Object.entries({
      revenue: '营业收入',
      profit: '归母净利',
      adjusted: '扣非净利',
      operating: '经营现金',
      free: '自由现金',
    })) {
      if (!f.bank || !['operating', 'free'].includes(key))
        lines.push([name, yuan(f[key]), yuan(b.quarterly[key]), yuan(b.ttm[key])].join('  /  '))
    }
    lines.push(
      '加权 ROE ' +
        pct(f.roe) +
        '  收入同比 ' +
        pct(f.revenueGrowth) +
        '  归母利润同比 ' +
        pct(f.growth),
    )
  }
  if (d.fund)
    lines.push(
      '',
      '【基金】',
      d.fund.status,
      '合同业绩基准 · ' + (d.fund.benchmark || '未提供'),
      'https://fund.eastmoney.com/' + d.symbol.slice(1) + '.html',
    )
  if (p)
    lines.push(
      p.date + ' · 已披露的 ' + p.stocks.length + ' 只股票合计占净值 ' + pct(p.cover),
      ...p.stocks.map((x) => x.code + '  ' + x.name + '  ' + pct(x.weight)),
      'https://fundf10.eastmoney.com/ccmx_' + d.symbol.slice(1) + '.html',
    )
  if (study.filing) {
    const { url, date, title, check } = study.filing
    lines.push(
      '',
      '【公告原文】',
      date + '  ' + title,
      url,
      check
        ? '第 ' +
            check.profitPage +
            ' 页 · ' +
            (check.discrepancies?.length ? '数据存在差异，请核实原文' : '本期两项累计利润与接口一致')
        : '未自动核对两项累计利润',
    )
    for (const c of check?.discrepancies || [])
      lines.push(
        (c.field === 'profit' ? '归母' : '扣非') +
          ' · 原文 ' +
          num(c.filing) +
          ' 元，接口 ' +
          num(c.feed) +
          ' 元',
      )
  }
  if (study.proof) {
    lines.push('', '【近四季利润复算】', ...proofLines(study.proof))
    for (const r of study.proof.rows)
      if (r.url) lines.push(r.period + ' ' + r.url + (r.page ? '#page=' + r.page : ''))
  }
  const r = study.review
  if (r) {
    lines.push(
      '',
      '【价格形态回看】',
      r.first + ' 至 ' + r.last + ' · ' + r.source,
      '参照 · ' + (r.reference || '暂无'),
      '相似走势 · ' + r.label,
      '分段日 ' + r.split + '，匹配次日收盘起算，未扣费。形态不包含历史财报和申赎状态。',
    )
    for (const [kind, title] of [
      ['windows', '相似走势'],
      ['entry', '建仓价格形态'],
      ['add', '补仓价格形态'],
    ]) {
      for (const w of r[kind])
        lines.push(
          title +
            ' ' +
            w.h +
            ' 日 · ' +
            w.all.n +
            ' 组，正收益占比 ' +
            pct(w.all.positive) +
            '，收益中位数 ' +
            pct(w.all.median) +
            '，最低收益 ' +
            pct(w.all.worst) +
            '，同期参照可比 ' +
            w.all.paired +
            ' 组，超额中位数 ' +
            num(w.all.excess) +
            ' 个百分点 · ' +
            w.status,
        )
    }
  }
  if (answer) lines.push('', '【解读，需独立复核】', answer.replace(/\*\*([^*\n]+)\*\*/g, '$1'))
  lines.push('', '以上为生成时的公开数据及规则结果。历史表现不代表未来，不能据此认定适合个人交易。')
  return lines.join('\n')
}
