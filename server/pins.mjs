import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { checkPin, createPin, pinBrief, pinComplete } from '../shared/pin.mjs'
import { marketDay } from '../shared/review.mjs'
import { research } from './research.mjs'
import { study } from './study.mjs'
import { history, completed } from './markets.mjs'

export const pinSchema = (symbol) =>
  z
    .object({
      type: z.literal('pin'),
      symbol,
      date: z.string().regex(/^\d{4}-\d\d-\d\d$/),
      mode: z.enum(['entry', 'add']),
      window: z.union([z.literal(10), z.literal(20), z.literal(60)]),
      limit: z.number().min(0.0001).max(1e8).nullable(),
      renew: z.string().uuid().optional(),
      assumptions: z
        .object({
          years: z.union([z.literal(1), z.literal(3), z.literal(5)]),
          hurdle: z.number().min(0).max(0.3),
          buffer: z.number().min(0).max(0.4),
          growth: z.number().min(-0.2).max(0.3),
          exit: z.enum(['low', 'median']),
        })
        .strict()
        .optional(),
    })
    .strict()

async function read(symbol) {
  const [d, s, bars] = await Promise.all([research(symbol), study(symbol), history(symbol)])
  return { d, study: s, bars: d.fund ? bars : completed(symbol, bars) }
}
export async function beginPin(db, options, reader = read, at) {
  const { d, study } = await reader(options.symbol)
  if (d.symbol !== options.symbol) throw Error('追踪标的发生变化')
  const fresh = createPin(d, study, options, randomUUID(), at)
  const past = db.pins.find((p) => p.symbol === options.symbol && !p.archived)
  if (past?.id !== options.renew) throw Error('追踪记录已变化，请刷新后查看')
  if (!past && db.pins.filter((p) => !p.archived).length >= 30) throw Error('最多同时追踪 30 个标的')
  if (db.pins.length >= 100) throw Error('已保留 100 份追踪记录，导出后可清理历史')
  if (past) {
    past.archived = true
    past.enabled = false
    past.archivedAt = fresh.at
  }
  db.pins.unshift(fresh)
}
export function togglePin(p, enabled, at = Date.now()) {
  if (p.archived || pinComplete(p)) throw Error('这轮记录已结束，请从详情重新追踪')
  if (enabled === p.enabled) return
  p.enabled = enabled
  p.interrupted = true
  p.checked = 0
  p.resumed = marketDay(p.symbol, at)
  p.generation = (p.generation || 0) + 1
  p.changes = [
    {
      date: p.resumed,
      time: at,
      title: enabled ? '恢复追踪' : '暂停追踪',
      detail: '中断期间不会追补信号，期限不顺延。',
    },
    ...p.changes,
  ].slice(0, 36)
}
export function pinService(db, event, save, reader = read, clock = Date.now) {
  let pending
  async function scan(force) {
    const queue = db.pins.filter(
      (p) => p.enabled && !p.archived && !pinComplete(p) && (force || clock() - p.checked >= 15 * 60000),
    )
    async function once() {
      for (let p; (p = queue.shift());) {
        const generation = p.generation
        const active = () =>
          p.enabled && !p.archived && p.generation === generation && db.pins.includes(p)
        if (!active()) continue
        try {
          const { d, study, bars } = await reader(p.symbol)
          if (!active()) continue
          const { pin, alerts } = checkPin(p, d, study, bars, clock())
          const previous = p.latest
          Object.assign(p, pin)
          for (const a of alerts) {
            event(p.name + ' · ' + a.title, a.date + ' · ' + pin.latest.rule + ' · ' + a.detail, {
              symbol: p.symbol,
              point: pinBrief(p),
              previous: { raw: previous.raw, date: previous.date, issues: previous.issues },
              timing: d.timing,
              issues: p.latest.issues,
              notes: p.latest.notes,
            })
          }
        } catch {
          if (!active()) continue
          p.error = '价格、报告或日线衔接暂不可核实，保留上次结果'
          p.checked = clock()
        }
        save()
      }
    }
    await Promise.all([once(), once()])
  }
  return function verify(force = false) {
    if (!pending)
      pending = scan(force).finally(() => {
        pending = null
      })
    return pending
  }
}
