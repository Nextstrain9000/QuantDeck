import { conflict, proofLabel } from './proof.mjs'
import { observationCap, capExplanation } from './expectations.mjs'
import { entryDecision, supported } from './entry-window.mjs'
import { marketDay } from './review.mjs'
import { plans } from './waiting.mjs'
import { validSeries } from './events.mjs'
import { drawdown, pct } from './lab/stats.mjs'

const day = 86400000
export const pinWindows = [10, 20, 60]
export const pinState = {
  watch: '跟踪中',
  price: '已触价，待确认',
  triggered: '观察条件满足',
  invalid: '条件已失效',
  expired: '已到期',
  blocked: '暂缓，先核实风险',
  suspended: '需要重设上限',
}
const finalState = (status) => ['expired', 'invalid', 'suspended'].includes(status)
const waitingStatus = (x) =>
  x.state === 'blocked' ? 'blocked' : x.limit != null && x.atLimit ? 'price' : 'watch'
const dated = (d, n) => new Date(Date.parse(d) + day * n).toISOString().slice(0, 10)
function record(pin, title, detail, time, date) {
  pin.changes = [{ title, detail, time, date }, ...pin.changes].slice(0, 36)
}
function validate(d, study, options, at) {
  if (!supported(d) || !pinWindows.includes(options.window) || !Object.hasOwn(plans, options.mode))
    throw Error('不支持该标的或期限')
  const view = entryDecision(d, study, { ...options, now: at })
  if (view.state === 'paused') throw Error(view.issues[0])
  if (!study || view.date !== options.date) throw Error('资料已变化，请刷新判断后再开始')
  return view
}
export function createPin(d, study, options, id, at = Date.now()) {
  const x = validate(d, study, options, at)
  const created = marketDay(d.symbol, at)
  const scenario = options.assumptions ? observationCap(study.lens, options.assumptions) : null
  if (
    options.assumptions &&
    (!scenario || scenario.date !== x.date || scenario.period !== x.report || scenario.limit !== x.limit)
  )
    throw Error('观察价依据已变，请重新计算上限')
  const result = {
    scenario,
    version: 1,
    id,
    symbol: d.symbol,
    name: d.name,
    fund: !!d.fund,
    currency: d.currency || 'CNY',
    at,
    created,
    mode: options.mode,
    window: options.window,
    expires: dated(created, 3 * options.window),
    limit: options.limit ?? null,
    origin: x,
    latest: x,
    enabled: true,
    status: waitingStatus(x),
    checked: at,
    observations: 0,
    missedChecks: 0,
    interrupted: false,
    results: [],
    changes: [],
    awaitingProof: conflict(study),
    criteria: d.checkpoints?.slice(0, 3) || [],
    baseline: {
      period: x.report,
      wait: x.wait?.verdict,
      team: x.team,
      quote: d.quoteDate,
      ma20: d.timing.ma20,
      ma60: d.timing.ma60,
      dd: d.timing.dd,
      source: d.source,
      adjusted: d.bridge?.ttm?.adjusted,
      operating: d.bridge?.ttm?.operating,
      pe: d.pe,
      pb: d.pb,
      diligence: study.proof
        ? proofLabel(study.proof)
        : study.filing?.check?.discrepancies?.length
          ? '有差异'
          : study.filing?.check
            ? '已核对'
            : '未交叉核对',
    },
  }
  record(
    result,
    '开始定点追踪',
    x.rule + ' · ' + x.label + '。采用新披露数据，不补发旧提醒。',
    at,
    x.date,
  )
  return result
}
function pathStats(rows, start, end) {
  if (start < 0 || start >= end) return { roi: 0, dd: 0, start: null }
  const path = rows.slice(start, end + 1).map((r) => r.price / rows[start].price)
  return { roi: pct(path.at(-1) - 1, 4), dd: pct(drawdown(path).worst, 4), start: rows[start].date }
}
// Compare monitoring immediately vs waiting for a real, previously recorded alert.
// Both branches end on the same observation, even if no alert ever arrived.
export function forwardPairs(pin, rows, asOf) {
  const valid = rows.filter((b) => b.date <= asOf)
  if (!validSeries(valid) || !valid.some((b) => b.date === pin.origin.date))
    throw Error('无法衔接创建日价格，保留复核结果')
  const path = valid.filter((b) => b.date > pin.created)
  if (!path.length) return { results: pin.results }
  if (pin.start && pin.start !== path[0].date) throw Error('首个观察日已被修订，保留旧记录')
  const live = pin.hit ? path.findIndex((x) => x.date > pin.hit.seen) : -1
  if (pin.waitStart && pin.waitStart !== path[live]?.date) throw Error('触发后首日已被修订，保留旧记录')
  const results = pin.results.slice()
  for (const h of [5, 20, 60]) {
    const saved = results.find((x) => x.h === h)
    if (saved && saved.end !== path[h]?.date) throw Error('复核日期改变，先核实历史数据')
    if (!path[h] || saved) continue
    const immediate = pathStats(path, 0, h)
    const waited = pathStats(path, live, h)
    const gap = path
      .slice(0, h + 1)
      .some((r, i) => Date.parse(r.date) - Date.parse(i ? path[i - 1].date : pin.created) > 21 * day)
    results.push({
      h,
      end: path[h].date,
      immediate,
      waited,
      difference: +(waited.roi - immediate.roi).toFixed(4),
      partial: !!(gap || pin.interrupted || pin.missedChecks),
      source: path[h].source || '天天基金',
    })
  }
  return {
    results,
    start: path[0].date,
    waitStart: live < 0 ? null : path[live].date,
    progress: path.length - 1,
  }
}
export function pinComplete(p) {
  return finalState(p.status) && p.results.length === 3
}
function needsReset(pin, history) {
  if (pin.limit == null || history.length < 2) return false
  const origin = history[0],
    last = history.at(-1)
  const v = (x) => x.nav ?? x.rawClose ?? x.price
  // A front-adjusted series can rewrite its earlier level following a split.
  const basis = v(origin) / pin.origin.raw
  const normalized = last.price / origin.price / (v(last) / v(origin))
  return Math.abs(basis - 1) > 0.005 || Math.abs(normalized - 1) > 0.005
}
export function checkPin(pin, d, study, bars, at = Date.now()) {
  if (pin.symbol !== d.symbol || pin.version !== 1) throw Error('追踪对象或版本不符')
  if (!pin.enabled || pinComplete(pin)) return { pin, alerts: [] }
  const now = marketDay(pin.symbol, at)
  const update = { ...pin, checked: at, error: '' }
  const alerts = []
  const emit = (title, detail, date = d.timing.date) => {
    alerts.push({ title, detail, date })
    record(update, title, detail, at, date)
  }
  const current = entryDecision(d, study, { mode: pin.mode, limit: pin.limit, now: at })
  const previous = pin.latest
  const date = current.date
  if (
    !study ||
    current.state === 'paused' ||
    !date ||
    date < previous.date ||
    (previous.report && (!current.report || current.report < previous.report)) ||
    (previous.team && (!current.team || current.team < previous.team))
  ) {
    update.error = '数据未齐、过期或倒退，暂停判断并保留原记录'
    return { pin: update, alerts }
  }
  // A transient failure to read a PDF must not erase a known discrepancy.
  if (conflict(study)) update.awaitingProof = true
  else if (study.proof?.state === 'verified') update.awaitingProof = false
  else if (pin.awaitingProof) {
    current.state = 'blocked'
    current.label = '先复核风险'
    current.next = '之前的公告问题尚未完成复核，暂停判断'
    current.issues = [current.next, ...current.issues]
  }
  const history = bars.filter((b) => b.date >= pin.origin.date && b.date <= date)
  if (
    !validSeries(history) ||
    history[0]?.date !== pin.origin.date ||
    history.at(-1).date !== date ||
    !history.some((x) => x.date === previous.date)
  )
    throw Error('追踪日线缺失，请核对原记录')
  const eligible = history.filter((b) => b.date > pin.origin.date && b.date >= pin.created)
  const fresh = date > previous.date && date >= pin.created && (!pin.resumed || date > pin.resumed)
  const jumped = eligible.filter((b) => b.date > previous.date).length
  if (fresh) update.missedChecks += Math.max(0, jumped - 1)
  if (eligible.length < pin.observations) throw Error('观察日数量减少，保留原记录')
  const allowed = eligible.length <= pin.window && now <= pin.expires
  update.latest = current
  update.observations = eligible.length
  const fact = current.unit + ' ' + current.raw + '。' + (current.next || current.issues[0] || '')
  const changedTeam = !!(previous.team && current.team && previous.team !== current.team)
  if (!finalState(pin.status)) {
    if (!allowed) {
      update.status = 'expired'
      emit(
        '追踪窗口结束',
        pin.hit
          ? '已记录首次触发，继续完成后续对照。'
          : '本轮没有观察到全部条件同时成立，保留等待期间的价格对照。',
      )
    } else if (
      pin.scenario &&
      (current.report !== pin.scenario.period ||
        (pin.scenario.metric === 'PE' &&
          Number.isFinite(d.bridge?.ttm?.adjusted) &&
          Number.isFinite(d.bridge?.ttm?.profit) &&
          Math.abs(Math.min(d.bridge.ttm.profit, d.bridge.ttm.adjusted) / pin.scenario.base - 1) >
            0.005))
    ) {
      update.status = 'suspended'
      emit('估值依据已变化', '新财报或历史利润修订可能改变观察价。旧上限已冻结，请重新计算。')
    } else if (needsReset(pin, history)) {
      update.status = 'suspended'
      emit(
        '请重设价格上限',
        '检测到除权、分红、折算或历史价格修订，原上限可能失效。请核实资料后开启新一轮。',
      )
    } else if (pin.hit) {
      if (
        changedTeam ||
        current.state === 'blocked' ||
        !current.trend ||
        !current.above ||
        !current.atLimit
      ) {
        update.status = 'invalid'
        const why = changedTeam
          ? '基金团队发生变化'
          : current.issues[0] ||
            (!current.atLimit
              ? '已超出锁定上限'
              : !current.trend
                ? '中期趋势转弱'
                : '未保持在 20 日线上方')
        emit(
          '原入场条件已失效',
          why + '。' + current.unit + ' ' + current.raw + '。保留原信号继续复核。',
        )
      }
    } else if (changedTeam) {
      update.status = 'invalid'
      emit('原追踪依据已变化', '基金管理团队发生变化，复查任期与风格后再决定是否重设。')
    } else if (fresh && current.state === 'confirmed') {
      update.status = 'triggered'
      update.hit = { date, at, seen: now, view: current }
      emit('入场观察条件满足', current.rule + '。' + fact + ' 仅为条件提醒，不保证后续收益。')
    } else {
      update.status = waitingStatus(current)
      if (fresh && pin.limit != null && !previous.atLimit && current.atLimit)
        emit('已触价，入场条件未齐', '不高于 ' + pin.limit + '。' + fact)
      else if (current.state === 'blocked' && previous.state !== 'blocked')
        emit('定点追踪出现风险', fact)
      else if (previous.state === 'blocked' && current.state !== 'blocked')
        emit('风险约束已解除', '仍须观察新的确认信号。' + fact)
      if (fresh && eligible.length === pin.window) {
        update.status = 'expired'
        emit('本轮未等到确认', '完整观察窗口已结束，保留本轮数据供复盘。')
      }
    }
  }
  Object.assign(update, forwardPairs(update, history, date))
  return { pin: update, alerts }
}
export function pinBrief(p) {
  if (!p) return
  return {
    symbol: p.symbol,
    rule: plans[p.mode],
    created: p.created,
    expires: p.expires,
    window: p.window,
    priceCap: p.limit,
    scenario: capExplanation(p.scenario) || undefined,
    status: pinState[p.status],
    active: p.enabled && !p.archived,
    monitoring: !!(p.enabled && !p.archived && !finalState(p.status) && !p.error),
    checked: p.checked,
    interrupted: p.interrupted,
    missedChecks: p.missedChecks,
    observations: p.observations,
    original: { date: p.origin.date, raw: p.origin.raw, issues: p.origin.issues },
    latest: { date: p.latest.date, raw: p.latest.raw, issues: p.latest.issues },
    trigger: p.hit ? { signal: p.hit.date, observed: p.hit.seen, close: p.hit.view.raw } : null,
    results: p.results,
    lastChanges: p.changes.slice(0, 3),
    method:
      '从创建后首个观察值起计，等待组从实际提醒后的下一未知观察值起计。共同终点，未触发按零，毛回报，不代表实际成交。',
  }
}
