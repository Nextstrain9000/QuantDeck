import { describeChange } from './change-brief.mjs'
import { pct, round } from './stats.mjs'
export function labBrief(info, record) {
  const check = info.check,
    primary = check.stats.primary
  const summary = (section) => ({
    from: section.stats.primary.first,
    to: section.stats.primary.last,
    months: section.stats.primary.count,
    cumulativePct: Object.fromEntries(
      [
        'primary',
        'equal',
        'tracker',
        'index',
        'simple',
        'quality',
        'doubled',
        'gross',
        'delayed',
        'matched',
      ].map((k) => [k, pct(section.stats[k]?.total)]),
    ),
    dailyMaxDrawdownPct: pct(section.stats.primary.drawdown),
    beatEqualMonthsPct: pct(section.stats.primary.win),
    monthlyMeanExcessPoints: pct(section.checks.meanExcess, 3),
    interval95Points: section.checks.ci?.map((x) => pct(x, 3)),
    badDataMonths: section.checks.bad,
  })
  const worst = info.periods.find((p) => p.signalDate === check.checks.worst)
  const p = info.protocol
  const key = record && record.date !== info.asOf ? record.date : null
  return {
    waiting: info.waiting
      ? {
          id: info.waiting.protocol.id,
          primary: info.waiting.entry.check,
          comparisonOnly: info.waiting.add.check,
          matchedMethod: info.waiting.entry.check.matched
            ? 'matched.effects 按未入场、入场日期、风格分布、同日同风格选股分解整批净回报差，ci 仅为最后一项的区间。perFill 只对实际计入者取平均。事后解释，不能更改检验结论。'
            : undefined,
          method:
            '同批下一收盘计入与等待站回均线、回撤企稳对照，最多等十天，始终未触发记零。毛差 gross，净差 difference 已计单边 15 基点。各月独立，均为小数，转换百分比需乘 100。',
        }
      : undefined,
    rule: p.id,
    asOf: info.asOf,
    stale: info.stale ?? false,
    question: p.hypothesis,
    status: info.verdict.summary,
    failed: info.verdict.tests.filter((x) => !x.pass).map((x) => x.label),
    design:
      '沪深 300 历史成分，月末信号，下一交易日收盘起算。20 只等权，同风格最多 4 只。买入 15、卖出 25 个基点。tracker 为 510300，equal 为同期成分股等权。双倍费用仅压力测试主策略。',
    early: summary(info.early),
    holdout: summary(check),
    all: summary(info.all),
    relativeToEqualPoints: pct(primary.total - check.stats.equal.total),
    breakEvenCostMultiplier: {
      againstTracker: round(info.levels.tracker, 3),
      againstEqual: round(info.levels.equal, 3),
    },
    attributionMonthlyPoints: Object.fromEntries(
      Object.entries(check.attribution).map(([k, v]) => [k, pct(v, 3)]),
    ),
    worst: worst && {
      signal: worst.signalDate,
      entry: worst.start,
      end: worst.stop,
      netPct: pct(worst.gains.primary),
      equalPct: pct(worst.gains.equal),
      gapPoints: pct(worst.gains.primary - worst.gains.equal),
    },
    period: record
      ? {
          date: record.date,
          cutoff: record.cut,
          preview: record.preview,
          entry: record.entry,
          stop: record.stop,
          netPct: pct(record.net),
          equalPct: pct(record.equal),
          eligible: record.quality.eligible,
          highlight: key ? '所选历史截面' : '盘后预览',
          examples: record.rows
            .filter((x) => x.selected)
            .slice(0, 5)
            .map((r) => ({
              symbol: r.symbol,
              name: r.name,
              style: r.group,
              score: round(r.score * 100, 1),
              rank: r.rank,
              realizedContributionPoints: pct(r.contribution, 3),
            })),
        }
      : undefined,
    limits:
      '汇总数据为历史重建，历史估值可能修订。风格按过去联动识别。未通过、预览、过期数据仅供解释，不可据此声称可买或可加仓。',
  }
}
const fmt = (n) => (n == null ? '—' : Number(n).toFixed(2))
export function describeLab(lab) {
  if (lab.focus === 'changes' && lab.changes?.row) return describeChange(lab)
  const h = lab.holdout,
    c = h.cumulativePct,
    a = lab.attributionMonthlyPoints,
    p = lab.period,
    w = lab.worst
  const blocks = [
    '**' +
      lab.rule +
      ' · ' +
      lab.status +
      '**\n' +
      (lab.failed.length
        ? '未通过的条件包括' + lab.failed.join('、') + '。'
        : '历史条件通过后仍须独立跟踪。') +
      (lab.stale ? '数据已滞后。' : ''),
    '**扣掉成本后还剩多少**\n' +
      h.from +
      ' 至 ' +
      h.to +
      '，共 ' +
      h.months +
      ' 个月，策略累计 ' +
      fmt(c.primary) +
      '%，当期等权 ' +
      fmt(c.equal) +
      '%，沪深 300 ETF ' +
      fmt(c.tracker) +
      '%。双倍交易成本下为 ' +
      fmt(c.doubled) +
      '%。' +
      (h.interval95Points
        ? '平均月超额的 95% 区间为 ' +
          fmt(h.interval95Points[0]) +
          ' 至 ' +
          fmt(h.interval95Points[1]) +
          ' 个百分点。'
        : ''),
    '**收益从哪里来**\n相对等权，选股、风格配置和额外交易成本分别贡献月均 ' +
      fmt(a.selection) +
      '、' +
      fmt(a.allocation) +
      '、' +
      fmt(a.costs) +
      ' 个百分点。留后段的结果不能代替全期。全期策略累计 ' +
      fmt(lab.all.cumulativePct.primary) +
      '%，等权 ' +
      fmt(lab.all.cumulativePct.equal) +
      '%。',
  ]
  if (lab.forward && lab.focus === 'forward') {
    const f = lab.forward,
      latest = f.latest
    const lines = f.aggregate.map(
      (x) =>
        x.days +
        ' 日' +
        (x.days === 20 ? '（主窗口）' : '') +
        ' · ' +
        (x.n
          ? x.n +
            ' 批到期，平均相对等权 ' +
            fmt(x.meanExcessPoints) +
            ' 个百分点，胜出 ' +
            x.wins +
            ' 批。' +
            (x.underReview ? '其中 ' + x.underReview + ' 批待复核，汇总保留原值。' : '')
          : '暂无到期批次。'),
    )
    blocks.unshift(
      [
        '**前瞻检验 · ' + f.count + ' 批登记**',
        latest
          ? latest.date + ' 登记的一批' + latest.review + '。' + latest.assessment + '。'
          : '没有登记名单，无法据历史结果推测前瞻表现。',
        ...lines,
        ...(latest?.revisions || []).map(
          (r) =>
            r.days +
            ' 日复核 · ' +
            r.changedSeries +
            ' 条行情变化，' +
            (r.resultChanged
              ? '新资料复算相对等权 ' + fmt(r.newExcessPoints) + ' 个百分点。'
              : '汇总结果未变。'),
        ),
        ...(f.unverified ? [f.unverified + ' 批校验异常，未纳入汇总。'] : []),
        '以下历史重建独立展示，前瞻结果不会自动放行策略。',
      ].join('\n'),
    )
  }
  if (lab.waiting && lab.focus === 'waiting') {
    const t = lab.waiting.primary
    if (t.matched) {
      const a = t.matched,
        e = a.effects
      const point = (x) => pct(x, 3) + ' 个百分点'
      blocks.unshift(
        '**同日对照**\n按整批观察，留空贡献 ' +
          point(e.cash) +
          '，入场日期 ' +
          point(e.date) +
          '，风格分布 ' +
          point(e.style) +
          '，同风格选股 ' +
          point(e.selection) +
          '。' +
          a.statement +
          '。仅作事后分解。',
      )
    }
    blocks.unshift(
      '**入场对照 · ' +
        lab.waiting.id +
        '**\n' +
        t.from +
        ' 至 ' +
        t.to +
        '，共 ' +
        t.pairs +
        ' 组。直接观察、等五天和等均线确认的月度批次平均回报为 ' +
        fmt(pct(t.now)) +
        '%、' +
        fmt(pct(t.fixed)) +
        '%、' +
        fmt(pct(t.wait)) +
        '%。未等到按零，错过 ' +
        t.missed +
        ' 次上涨，避开 ' +
        t.avoided +
        ' 次下跌。' +
        (t.passed ? '历史条件通过，仍需跟踪。' : '未通过检验，不足以断定等待更好。'),
    )
  }
  if (w)
    blocks.push(
      '**一个反例**\n' +
        w.entry +
        ' 至 ' +
        w.end +
        '，策略 ' +
        fmt(w.netPct) +
        '%，等权 ' +
        fmt(w.equalPct) +
        '%，相差 ' +
        fmt(w.gapPoints) +
        ' 个百分点。',
    )
  if (p)
    blocks.push(
      '**' +
        p.date +
        ' · ' +
        p.highlight +
        '**\n' +
        p.eligible +
        ' 只满足评分条件。前列有' +
        p.examples.map((x) => x.name + '（' + x.style + '）').join('、') +
        '。' +
        (p.stop
          ? '本期净收益 ' + fmt(p.netPct) + '%，等权 ' + fmt(p.equalPct) + '%。'
          : '这一期尚无完整结果。'),
    )
  return blocks.join('\n\n') + '\n\n' + lab.limits
}

export function forwardBrief(report) {
  if (!report) return null
  const last = report.records[0]
  return {
    id: 'QD-FWD-01',
    design:
      '用户主动登记，每月最多一批。登记后下一交易日收盘起算，20 日为主，5、60 日为辅助。名单和当时有报价的成分等权均计买入 15 基点，期末按收盘估值。相对等权用百分点。各批可能重叠，未到期没有收益。汇总保留首次记录，underReview 是其中待复核批次数。必须指出修订差异，不得将其作为已验证证据。',
    count: report.records.length,
    unverified: report.broken.length,
    aggregate: report.aggregate.map((a) => ({
      days: a.h,
      n: a.count,
      underReview: a.underReview || 0,
      wins: a.wins,
      meanExcessPoints: pct(a.mean, 3),
    })),
    latest: last
      ? {
          date: last.lock.value.day,
          assessment: last.lock.value.verdict,
          review: firstStatus(last),
          revisions: last.progress?.reviews?.map((r) => ({
            days: r.h,
            changedSeries: r.symbols.length,
            resultChanged: r.resultChanged,
            newExcessPoints: pct(r.recomputed.relative, 4),
          })),
          settled: last.marks.map(({ value: r }) => ({
            days: r.h,
            start: r.start,
            end: r.stop,
            netPct: pct(r.gain),
            equalPct: pct(r.equal),
            etfPct: pct(r.tracker),
            totalReturnIndexPct: pct(r.index),
          })),
        }
      : null,
  }
}
function firstStatus(batch) {
  return batch.progress?.error
    ? '数据待核对'
    : batch.marks.length === 3
      ? '全部到期'
      : batch.progress
        ? '仍在观察'
        : '等待起算'
}
