import { conflict, proofBrief, proofLabel } from './proof.mjs'
import { entryBrief } from './decision-context.mjs'
import { valuationBrief } from './expectations.mjs'
import { styleBrief } from './style-analysis.mjs'
import { compactPositions } from './positions.mjs'
// All empirical claims here are computed before any model is contacted.
const pct = (n) => (n > 0 ? '+' : '') + n.toFixed(2) + '%'
const amount = (n) =>
  Math.abs(n) >= 1e8 ? (n / 1e8).toFixed(2) + ' 亿元' : (n / 1e4).toFixed(2) + ' 万元'
const points = (n) => (n > 0 ? '+' : '') + n.toFixed(2) + ' 个百分点'
export function evaluateCase(
  d,
  review = null,
  filing = null,
  archive = null,
  positions = null,
  proof = null,
) {
  const supporting = [],
    opposing = [],
    next = [],
    caveats = []
  const t = d.timing,
    f = d.reports[0],
    b = d.bridge
  const item = (condition, text) => (condition ? supporting : opposing).push(text)
  let headline = t.label
  const disputed = conflict({ filing, proof })
  if (proof?.state === 'later') {
    opposing.push('公告发布时间晚于行情观察日，旧收盘价未必反映披露的信息。')
    next.push('待下一份已收盘行情可用后重新核验。')
    headline = proofLabel(proof)
  } else if (disputed) {
    opposing.push('公告和财报接口的利润数字不一致，须回原文核对。')
    next.push('先核对报表单位、原始披露与修订记录，暂缓依赖盈利数字的结论。')
    headline = '利润数据存在差异，先核对原文'
  }
  if (f && !f.stale && b) {
    if (f.adjusted != null && !disputed) {
      if (f.profit > 0 && f.adjusted <= 0) {
        headline = '归母盈利，扣非后仍亏损'
        opposing.push(
          '累计归母 ' +
            amount(f.profit) +
            '，扣非 ' +
            amount(f.adjusted) +
            '，两者相差 ' +
            amount(b.nonRecurring) +
            '。',
        )
      } else if (f.profit != null)
        item(
          f.adjusted > 0 && f.profit > 0,
          '累计扣非 ' + amount(f.adjusted) + '，归母 ' + amount(f.profit) + '。',
        )
      if (b.quarterly.adjusted != null)
        item(
          b.quarterly.adjusted > 0,
          '第 ' +
            b.quarter +
            ' 季度单季扣非 ' +
            amount(b.quarterly.adjusted) +
            (b.quarterly.profit != null ? '，单季归母 ' + amount(b.quarterly.profit) : '') +
            '。',
        )
      if (b.ttm.adjusted <= 0 && b.ttm.adjusted != null)
        opposing.push('滚动四季扣非合计 ' + amount(b.ttm.adjusted) + '，不能把扭亏增速外推为持续增长。')
      const hurdle = b.nextReport?.adjustedQuarterForPositiveTTM
      if (hurdle != null && hurdle >= 0)
        next.push(
          '若报表不追溯调整，下一期（' +
            b.nextReport.period +
            '）单季扣非需超过 ' +
            amount(hurdle) +
            '，滚动四季扣非才转正。此为盈亏平衡测算。',
        )
      if (b.marginChange != null && Math.abs(b.marginChange) >= 0.1)
        item(b.marginChange > 0, '扣非净利率同比变化 ' + points(b.marginChange) + '。')
    }
    if (f.revenueGrowth != null) item(f.revenueGrowth > 0, '累计收入同比 ' + pct(f.revenueGrowth) + '。')
    if (!f.bank && f.free != null && f.operating != null)
      item(
        f.free > 0,
        '经营现金流 ' + amount(f.operating) + '，扣除长期资产购建支出后 ' + amount(f.free) + '。',
      )
    if (f.roeChange != null && Math.abs(f.roeChange) > 0.1)
      item(f.roeChange > 0, '加权 ROE 较上年同期变化 ' + points(f.roeChange) + '。')
    if (filing?.check?.debtRestructuring != null)
      opposing.push(
        '报告列示债务重组损益 ' + amount(filing.check.debtRestructuring) + '，需从可持续盈利中区分。',
      )
    if (archive?.profitPeriods >= 3) {
      caveats.push(
        '最近 ' +
          archive.profitPeriods +
          ' 个可比同期中，' +
          archive.profitable +
          ' 期扣非为正。仅作同季比较，历史报表可能已修订。',
      )
      if (archive.typicalROE != null && f.roe != null)
        item(
          f.roe > archive.typicalROE,
          '本期 ROE ' + f.roe.toFixed(2) + '%，此前同期中位数 ' + archive.typicalROE.toFixed(2) + '%。',
        )
    }
    if (d.valuation?.note && !disputed) caveats.push(d.valuation.note)
    if (!disputed && d.valuation?.hurdle != null) {
      const v = d.valuation
      caveats.push(
        '若 ' +
          v.metric +
          ' 回到同行中位数 ' +
          v.peer.toFixed(2) +
          ' 倍，维持现价对应的' +
          v.basis +
          '变动为 ' +
          pct(v.hurdle) +
          '。',
      )
    }
    if (proof?.state === 'partial') caveats.push(proofLabel(proof) + '，请核对原文、期间和表格单位。')
    else if (!filing?.check) caveats.push('本次未自动核对公告原文中的两项利润。')
    if (!disputed) next.push(...(d.checkpoints || []))
  } else if (d.fund) {
    headline = d.fund.cash ? '货币基金不使用均线择时' : '先核对团队任期与申购约束'
    if (positions) {
      const p = positions,
        sector = p.sectors[0]
      caveats.push(
        p.date +
          ' 披露的 ' +
          p.stocks.length +
          ' 只重仓股合占净值 ' +
          p.cover.toFixed(2) +
          '%，未覆盖其余资产。',
      )
      if (p.old) caveats.push('持仓披露已超过 180 天，不能解释近期净值变化。')
      if (sector && sector.weight >= 20)
        opposing.push(
          '仅已披露的' +
            sector.name +
            '股票已占净值 ' +
            sector.weight.toFixed(2) +
            '%。若它们同时下跌 10%、其余不动，净值静态影响约为 ' +
            (-sector.weight * 0.1).toFixed(2) +
            '%。',
        )
      if (p.prior)
        next.push(
          '前十合计权重较 ' +
            p.prior.date +
            ' 变化 ' +
            points(p.prior.diff) +
            '。下一期核对集中度是否延续，权重变化也可能来自价格。',
        )
    }
    const m = d.team
    if (m) {
      const peer = m.comparison?.at(-1)
      if (peer && Number.isFinite(peer.edge))
        item(
          peer.edge > 0,
          '当前团队覆盖的' + peer.label + '窗口，较同类平均 ' + points(peer.edge) + '。',
        )
      if (m.dd != null && m.dd < 0) opposing.push('本届团队可见净值窗口内，最大回撤 ' + pct(m.dd) + '。')
      if (m.current.days < 365) caveats.push('当前管理团队任期不足一年。')
      if (m.notes?.length) caveats.push(...m.notes.slice(0, 2))
    } else caveats.push('缺少可靠的经理任期数据。')
    if (!/^开放申购/.test(d.fund.status)) opposing.push('申购状态需核实 · ' + d.fund.status + '。')
    next.push('核对销售渠道的申购限制与费用，团队变化后重新评价同类超额。')
  } else if (t.reasons.some((s) => s.includes('财报')))
    caveats.push('缺少当期有效财报，只能评估价格风险。')
  if (t.checks[0] && t.ma20 != null)
    item(
      t.checks[0].ok,
      '20 日均线 ' +
        t.ma20 +
        '，60 日均线 ' +
        t.ma60 +
        '，中期趋势' +
        (t.checks[0].ok ? '通过。' : '未确认。'),
    )
  if (t.dd <= -12) opposing.push('距 60 日高点 ' + pct(t.dd) + '，已超出补仓观察范围。')
  if (t.state === 'risk' || t.state === 'paused') opposing.push(...t.reasons.slice(0, 2))
  if (d.levels && !d.fund?.cash) {
    const l = d.levels
    if (!l.hasCrossBase) next.push('最近 3 次均收在 20 日线上方，下一次观察无法满足“重新站上”条件。')
    else
      next.push('下一次收盘超过 ' + l.next20.value + ' 才高于滚动 20 日线。仅满足这一项仍不足以入场。')
    next.push('若下次收盘不高于 ' + l.risk.value + '，将达到距 60 日高点回撤 15% 的风险线。')
  }
  const w = review?.windows.find((w) => w.h === 20)
  if (w) {
    const r = w.all
    if (w.status === '样本不足') caveats.push('相似走势的分段样本不足，不能将频率当作未来概率。')
    else if (w.status === '方向不明确') caveats.push('至少一个分段的中位收益为零，方向不明确。')
    else if (w.status === '两段方向相反')
      caveats.push('前后两段的 20 日收益中位数方向相反，规律不稳定。')
    else if (r.paired >= 10)
      item(
        r.excess > 0,
        '相似走势后 20 日相对 ' +
          review.reference +
          ' 的超额中位数为 ' +
          points(r.excess) +
          '，共 ' +
          r.paired +
          ' 组同期样本。',
      )
    if (r.n) caveats.push('历史只匹配价格形态，不代表当时财务和行业环境相同。')
    if (d.fund && review.n > mWindow(d)) caveats.push('全基金历史可能覆盖多届团队，不能归因于现任经理。')
  }
  const unique = (list) => Array.from(new Set(list))
  return {
    headline,
    supporting: unique(supporting),
    opposing: unique(opposing),
    next: unique(next),
    caveats: unique(caveats),
  }
}
function mWindow(d) {
  return d.team?.n ?? 0
}

export function modelReview(study, deep = false) {
  if (!study) return
  const { outline, filing, review, archive } = study
  const notes = { headline: outline.headline }
  for (const k of ['supporting', 'opposing', 'next', 'caveats'])
    notes[k] = outline[k].slice(0, deep ? 6 : 3)
  return {
    incomplete: study.partial || undefined,
    proof: proofBrief(study.proof),
    entryPlan: entryBrief(study),
    priceCeilingAssumptions: study.capLine,
    point: study.pin,
    reverseValuation: study.lens ? valuationBrief(study.lens) : undefined,
    styleCheck: study.style ? styleBrief(study.style) : undefined,
    strategyReview: study.strategy || undefined,
    disclosedPositions: compactPositions(study.positions),
    fiscalConsistency: archive
      ? {
          from: archive.series.at(-1).period,
          to: archive.series[0].period,
          comparablePeriods: archive.profitPeriods,
          positiveAdjustedProfit: archive.profitable,
          priorMedianROE: archive.typicalROE,
          positiveFreeCash: archive.positiveFCF,
          cashPeriods: archive.fcfPeriods,
        }
      : null,
    evidence: notes,
    filing: filing ? { title: filing.title, date: filing.date, check: filing.check } : null,
    technicalOnly: review
      ? ['entry', 'add'].map((key) => {
          const w = review[key][1]
          return {
            shape: key === 'entry' ? '建仓价格形态' : '补仓价格形态',
            days: 20,
            status: w.status,
            observations: w.all.n,
            median: w.all.median,
            excessMedianPoints: w.all.excess,
            limits: '不含历史财报与申赎限制，仅形态，不能解除当前风险状态',
          }
        })
      : null,
    analog: review
      ? {
          condition: review.label,
          from: review.first,
          to: review.last,
          split: review.split,
          benchmark: review.reference,
          rule: '仅走势匹配，次日收盘起算，互不重叠，未计成本。中位数与频率均是历史样本统计。',
          window: review.windows
            .filter((w) => deep || w.h === 20)
            .map((w) => ({
              days: w.h,
              status: w.status,
              observations: w.all.n,
              positivePercent: w.all.positive,
              medianReturn: w.all.median,
              medianBaseline: w.base.median,
              quartiles: [w.all.p25, w.all.p75],
              excessMedianPoints: w.all.excess,
              paired: w.all.paired,
              worstDrawdown: w.all.maxDrawdown,
              earlier: { n: w.early.n, median: w.early.median },
              recent: { n: w.later.n, median: w.later.median },
            })),
          relativeRisk: review.risk,
          currentTeamRisk: review.teamRisk,
        }
      : null,
  }
}
