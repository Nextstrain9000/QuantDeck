import { entryDecision, supported } from './entry-window.mjs'
import { priceRequirements, observationCap, capExplanation } from './expectations.mjs'
import { pinBrief } from './pin.mjs'
import { plans } from './waiting.mjs'

export const wantsTiming = (question) =>
  /建仓|补仓|加仓|入场|买|时点|择时|跟踪|追踪|触发|等多久|什么时候|均线|错过|企稳|确认信号/.test(
    question,
  )
// A question from a card may change the scenario but never the actual saved plan.
// Do not reuse notes from another instrument or accept client-calculated outcomes.
export function decisionContext(d, study, question, options = {}, pins = []) {
  const { entryOptions } = options
  const customHurdle = options.customHurdle ?? entryOptions?.assumptions
  const result = { ...study }
  const assumptions = entryOptions?.assumptions || customHurdle
  if (assumptions?.exit && study.lens) {
    const cap = observationCap(study.lens, assumptions)
    if (cap && (!entryOptions || cap.limit === entryOptions.limit)) result.capLine = capExplanation(cap)
  }
  if (customHurdle && study.lens && !study.lens.error) {
    const { years, hurdle } = customHurdle
    result.lens = { ...study.lens, defaults: priceRequirements(study.lens, years, hurdle) }
  }
  if (!supported(d) || !d.anchor) return result
  const explicit = options.point?.symbol === d.symbol ? options.point : undefined
  const current = pins.find((p) => p.symbol === d.symbol && !p.archived)
  const active = pinBrief(current)?.monitoring ? current : null
  const wants = !!explicit || !!entryOptions || wantsTiming(question)
  if (!wants) return result
  const saved = explicit || pinBrief(current)
  const historical = explicit && (!explicit.active || explicit.monitoring === false)
  const mode =
    entryOptions?.mode ||
    (/加仓|补仓|回撤企稳/.test(question)
      ? 'add'
      : /站回均线|建仓/.test(question)
        ? 'entry'
        : (explicit ? Object.keys(plans).find((k) => plans[k] === explicit.rule) : active?.mode) ||
          'entry')
  if (!Object.hasOwn(plans, mode)) throw Error('请重新选择追踪条件')
  const limit = entryOptions
    ? (entryOptions.limit ?? null)
    : explicit
      ? historical
        ? null
        : (explicit.priceCap ?? null)
      : (active?.limit ?? null)
  const view = entryDecision(d, study, { mode, limit })
  result.entry = {
    ...view,
    draft: !!entryOptions && (mode !== active?.mode || limit !== active?.limit),
    incomplete: !!study.partial,
  }
  if (result.entry.incomplete) {
    result.entry.state = 'paused'
    result.entry.label = '暂停判断'
    result.entry.next = '未完成资料核对，请稍后重试。'
  }
  if (saved) result.pin = saved
  return result
}
export function entryBrief(study) {
  const v = study?.entry
  if (!v) return
  return {
    date: v.date,
    unit: v.unit,
    raw: v.raw,
    rule: v.rule,
    cap: v.limit,
    capOK: v.atLimit,
    current: v.label,
    draft: v.draft,
    shape: v.shape,
    trend: v.trend,
    next: v.next,
    blockers: v.issues,
    review: v.notes,
    invalidate: v.fail,
    priceComparison: v.wait,
  }
}
export function entryLines(view) {
  if (!view) return []
  const w = view.wait
  return [
    view.date +
      ' · ' +
      view.rule +
      ' · ' +
      view.label +
      '。' +
      (view.limit != null
        ? (view.draft ? '当前假设上限 ' : '上限 ') +
          view.limit +
          '，' +
          view.unit +
          ' ' +
          view.raw +
          '。'
        : ''),
    view.next || view.issues[0],
    ...view.issues.filter((s, j) => j > 0 && s !== view.next),
    view.state !== 'paused' && view.fail,
    w?.sample
      ? w.from +
        ' 至 ' +
        w.through +
        '，自身相似行情 ' +
        w.sample +
        ' 组，' +
        w.reached +
        ' 组等到信号。直接观察和等待的平均毛收益为 ' +
        w.meanImmediatePct +
        '% 与 ' +
        w.meanWaitingPct +
        '%。未等到时错过 ' +
        w.missedRallies +
        ' 次上涨，避开 ' +
        w.avoidedLosses +
        ' 次下跌。' +
        w.verdict +
        '。' +
        w.method
      : '',
    ...view.notes,
  ].filter(Boolean)
}
export function pinLines(p) {
  if (!p) return []
  return [
    p.created +
      ' 开启，' +
      p.rule +
      '，期限 ' +
      p.window +
      ' 次。' +
      (p.active ? p.status : '当前未启用') +
      '。' +
      (p.trigger
        ? '首次观察到全部条件的时间为 ' + p.trigger.observed + '，对应 ' + p.trigger.signal + ' 的数据。'
        : '没有已记录的触发。'),
    ...p.results.map(
      (x) =>
        x.end +
        ' 共 ' +
        x.h +
        ' 次，直接观察 ' +
        x.immediate.roi +
        '%，等待 ' +
        x.waited.roi +
        '%，相差 ' +
        x.difference +
        ' 个百分点。',
    ),
    p.method,
    p.interrupted || p.missedChecks ? '存在中断，不重建未检查的信号。' : '',
  ].filter(Boolean)
}
