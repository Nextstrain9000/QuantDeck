import { ruleName, universes, modes, scanTop, isStock } from '../shared/rank.mjs'
import { discover } from './discovery.mjs'
import { deliver } from './delivery.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { norm } from '../shared/symbol.mjs'
import { matchRule, operators } from '../shared/engine.mjs'
import { quotes } from './markets.mjs'
import { publicUrl } from './network.mjs'
const dir = process.env.DATA_DIR || 'data'
const file = path.join(dir, 'research.json')
const legacy = path.join(dir, 'quantdeck.json')
const id = () => randomUUID()
export const initial = () => ({
  watch: ['sh600519', 'hk00700', 'sz300750', 'usAAPL', 'usNVDA', 'sh510300', 'sz000858', 'sh601318'],
  feeds: [
    { name: '中新网财经', url: 'https://www.chinanews.com.cn/rss/finance.xml', enabled: true },
    { name: '36氪', url: 'https://www.36kr.com/feed', enabled: true },
    { name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', enabled: false },
    { name: 'IT之家', url: 'https://www.ithome.com/rss/', enabled: false },
  ],
  alerts: [],
  subscriptions: [],
  events: [],
  checked: null,
})
function loadState() {
  if (fs.existsSync(file)) return { ...initial(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }
  const db = initial()
  if (fs.existsSync(legacy)) {
    const old = JSON.parse(fs.readFileSync(legacy, 'utf8'))
    for (const key of ['watch', 'feeds', 'alerts']) if (Array.isArray(old[key])) db[key] = old[key]
  }
  return db
}
export const db = loadState()
function save() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 2), { mode: 0o600 })
  fs.renameSync(file + '.tmp', file)
}
function event(title, body) {
  const record = { id: id(), time: Date.now(), title, body, read: false }
  db.events.unshift(record)
  if (process.env.ALERT_WEBHOOK) {
    record.delivery = '投递中'
    deliver(record)
      .then(
        () => (record.delivery = '已投递'),
        () => (record.delivery = '投递失败'),
      )
      .then(() => save())
      .catch(() => console.warn('通知状态写入失败'))
  }
  db.events = db.events.slice(0, 200)
}
const symbol = z
  .string()
  .min(2)
  .max(16)
  .refine((v) => norm(v) === v)
const edit = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('subscribe'),
    scope: z.enum(Object.keys(universes)),
    months: z.union([z.literal(3), z.literal(6), z.literal(12)]),
    mode: z.enum(modes),
    filters: z.object({
      pe: z.number().positive().nullable(),
      sharpe: z.number().nullable(),
      roi: z.number().nullable(),
      dd: z.number().nonnegative().nullable(),
    }),
  }),
  z.object({ type: z.literal('watch'), symbol, add: z.boolean() }),
  z.object({
    type: z.literal('alert'),
    symbol,
    op: z.enum(Object.keys(operators)),
    threshold: z.number().min(-1e9).max(1e9),
  }),

  z.object({
    type: z.literal('feed'),
    url: z.string().max(512),
    name: z.string().trim().min(1).max(26),
  }),
  z.object({
    type: z.literal('remove'),
    list: z.enum(['alerts', 'feeds', 'subscriptions']),
    id: z.string(),
  }),
  z.object({
    type: z.literal('switch'),
    list: z.enum(['alerts', 'feeds', 'subscriptions']),
    id: z.string(),
    enabled: z.boolean(),
  }),
  z.object({ type: z.literal('read') }),
])
export async function change(body) {
  const a = edit.parse(body)
  const s = a.symbol
  if (a.type === 'alert' || (a.type === 'watch' && a.add)) {
    const q = (await quotes([s]))[s]
    if (!q) throw Error('未查到该代码的行情，未保存。请检查代码或稍后重试')
    if (q.cash && a.type === 'alert') throw Error('货币基金仅支持研究与自选，价格不代表万份收益')
  }
  switch (a.type) {
    case 'subscribe': {
      if (!isStock(a.scope) && (a.mode === '价值' || a.filters.pe != null))
        throw Error('基金筛选不支持股票估值')
      if (db.subscriptions.length >= 12) throw Error('最多订阅 12 个榜单')
      const title = ruleName(a)
      if (db.subscriptions.some((x) => x.title === title)) throw Error('已订阅，可在智能提醒中管理')
      const rule = {
        id: id(),
        enabled: true,
        title,
        scope: a.scope,
        months: a.months,
        mode: a.mode,
        filters: a.filters,
        scanned: 0,
        members: [],
      }
      const initialList = scanTop(rule, discover(rule.scope))
      if (!initialList) throw Error('请等待榜单扫描完成，且有效样本比例至少达到 70%')
      rule.members = initialList.members
      rule.scanned = initialList.scanned
      db.subscriptions.push(rule)
      break
    }
    case 'watch':
      if (a.add && db.watch.length >= 40 && !db.watch.includes(s))
        throw Error('最多保留 40 个自选，请先移除不再需要的标的。')
      db.watch = db.watch.filter((w) => w !== s)
      if (a.add) db.watch = [s, ...db.watch].slice(0, 40)
      break
    case 'alert':
      if (db.alerts.length >= 40) throw Error('最多 40 条提醒')
      db.alerts.unshift({
        id: id(),
        symbol: s,
        op: a.op,
        threshold: a.threshold,
        enabled: true,
        hit: false,
      })
      break
    case 'feed':
      publicUrl(a.url)
      if (db.feeds.some((f) => f.url === a.url || f.name === a.name)) throw Error('订阅名称或地址已存在')
      if (db.feeds.length >= 12) throw Error('最多添加 12 个订阅源')
      db.feeds.push({ name: a.name, url: a.url, enabled: true })
      break
    case 'remove':
      db[a.list] = db[a.list].filter((v) => (v.id ?? v.url ?? v.symbol) !== a.id)
      break
    case 'switch': {
      const item = db[a.list].find((v) => (v.id ?? v.url) === a.id)
      if (!item) throw Error('未找到该项，请刷新')
      if (a.list === 'alerts') item.hit = false
      if (a.list === 'subscriptions' && a.enabled && !item.enabled) item.scanned = 0
      item.enabled = a.enabled
      break
    }
    case 'read':
      db.events.forEach((e) => (e.read = true))
      break
  }
  save()
}
let pending
export async function check() {
  if (pending) return pending
  pending = monitor().finally(() => (pending = null))
  return pending
}
async function monitor() {
  for (const rule of db.subscriptions) {
    if (!rule.enabled) continue
    const batch = discover(rule.scope)
    const result = scanTop(rule, batch)
    rule.status = batch.busy
      ? '扫描中'
      : batch.error
        ? '数据源不可用，保留上次名单'
        : batch.updated > rule.scanned && !result
          ? '有效样本不足 70%，保留上次名单'
          : '监测中'
    if (!result) continue
    rule.scanned = result.scanned
    rule.members = result.members
    if (result.entrants.length) {
      const changes = result.entrants.map(
        (r) => r.name + ' (' + r.symbol + ') ' + r.score.toFixed(1) + ' 分 · ' + r.date,
      )
      event('新进前五 · ' + rule.title, changes.join('，') + '。历史评分，仅供复核。')
    }
  }
  const rules = db.alerts.filter((a) => a.enabled)
  const data = await quotes(rules.map((a) => a.symbol))
  for (const rule of rules) {
    if (!rule.enabled || !db.alerts.includes(rule)) continue
    const q = data[rule.symbol]
    if (!q || q.change === null) {
      rule.error = '行情暂不可用'
      continue
    }
    rule.error = ''
    rule.asOf = q.asOf
    const hit = matchRule(rule, q)
    if (hit && !rule.hit) {
      event(
        q.name + ' 达到提醒条件',
        operators[rule.op] +
          ' ' +
          rule.threshold +
          ' · 最新价 ' +
          q.price +
          '，涨跌 ' +
          q.change +
          '% · ' +
          q.asOf,
      )
      rule.last = Date.now()
    }
    rule.hit = hit
  }
  db.checked = Date.now()
  save()
}
