import { deliver } from './delivery.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { norm, currency, indexes } from '../shared/symbol.mjs'
import { initBook, step, matchRule, signal, strategies, operators } from '../shared/engine.mjs'
import { completed, history, quotes } from './markets.mjs'
import { publicUrl } from './network.mjs'
const dir = process.env.DATA_DIR || 'data'
const file = path.join(dir, 'quantdeck.json')
const id = () => randomUUID()
export const initial = () => ({
  watch: ['sh600519', 'hk00700', 'sz300750', 'usAAPL', 'usNVDA', 'sh510300', 'sz000858', 'sh601318'],
  positions: [],
  cash: 0,
  demo: true,
  feeds: [
    { name: '中新网财经', url: 'https://www.chinanews.com.cn/rss/finance.xml', enabled: true },
    { name: '36氪', url: 'https://www.36kr.com/feed', enabled: true },
    { name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', enabled: false },
    { name: 'IT之家', url: 'https://www.ithome.com/rss/', enabled: false },
  ],
  alerts: [],
  jobs: [],
  events: [],
  checked: null,
})
export const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : initial()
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
const positive = z.number().positive().max(1e10)
const config = z
  .object({
    kind: z.enum(Object.keys(strategies)),
    fast: z.int().min(2).max(120),
    slow: z.int().min(3).max(200),
    capital: positive,
    fee: z.number().min(0).max(500),
    allocation: z.number().min(1).max(100),
    stop: z.number().min(0).max(99),
    days: z.int().min(10).max(500),
  })
  .refine((c) => c.fast < c.slow)
const edit = z.discriminatedUnion('type', [
  z.object({ type: z.literal('watch'), symbol, add: z.boolean() }),
  z.object({ type: z.literal('mode'), demo: z.boolean() }),
  z.object({ type: z.literal('cash'), cash: z.number().min(0).max(1e12) }),
  z.object({
    type: z.literal('position'),
    symbol,
    qty: positive,
    cost: positive,
    category: z.enum(['股票', '场内基金', '场外基金', '债券基金', '其他']),
  }),
  z.object({
    type: z.literal('alert'),
    symbol,
    op: z.enum(Object.keys(operators)),
    threshold: z.number().min(-1e9).max(1e9),
  }),
  z.object({ type: z.literal('job'), symbol, config }),
  z.object({
    type: z.literal('feed'),
    url: z.string().max(512),
    name: z.string().trim().min(1).max(26),
  }),
  z.object({
    type: z.literal('remove'),
    list: z.enum(['jobs', 'alerts', 'feeds', 'positions']),
    id: z.string(),
  }),
  z.object({
    type: z.literal('switch'),
    list: z.enum(['jobs', 'alerts', 'feeds']),
    id: z.string(),
    enabled: z.boolean(),
  }),
  z.object({ type: z.literal('read') }),
])
export async function change(body) {
  const a = edit.parse(body)
  const s = a.symbol
  if (['alert', 'position', 'job'].includes(a.type) || (a.type === 'watch' && a.add)) {
    const q = (await quotes([s]))[s]
    if (!q) throw Error('未查到该代码的行情，未保存。请检查代码或稍后重试')
    if (q.cash && ['alert', 'position'].includes(a.type))
      throw Error('货币基金仅支持研究与自选，价格不代表万份收益')
  }
  switch (a.type) {
    case 'watch':
      if (a.add && db.watch.length >= 40 && !db.watch.includes(s))
        throw Error('最多保留 40 个自选，请先移除不再需要的标的。')
      db.watch = db.watch.filter((w) => w !== s)
      if (a.add) db.watch = [s, ...db.watch].slice(0, 40)
      break
    case 'mode':
      db.demo = a.demo
      break
    case 'cash':
      db.cash = a.cash
      db.demo = false
      break
    case 'position':
      if (currency(s) !== 'CNY' || indexes.includes(s))
        throw Error('组合仅汇总人民币股票、ETF 与场外基金')
      if (db.positions.length >= 20 && !db.positions.some((p) => p.symbol === s))
        throw Error('最多记录 20 项持仓')
      db.positions = [
        { symbol: s, cost: a.cost, qty: a.qty, category: a.category },
        ...db.positions.filter((p) => p.symbol !== s),
      ]
      db.demo = false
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
    case 'job': {
      if (s.startsWith('f')) throw Error('场外基金暂不支持自动模拟交易')
      const bars = completed(s, await history(s))
      if (bars.length <= a.config.slow) throw Error('历史样本不足')
      if (db.jobs.length >= 12) throw Error('最多运行 12 个策略')
      const book = initBook(a.config.capital)
      book.date = bars.at(-1).date
      book.action = signal(
        bars.map((b) => b.price),
        a.config,
      )
      db.jobs.unshift({
        id: id(),
        symbol: s,
        config: a.config,
        enabled: true,
        book,
        created: Date.now(),
      })
      event('已开启自动模拟', s + ' · ' + strategies[a.config.kind] + '，从下一根完整日线开始记账。')
      break
    }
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
      if (a.list === 'jobs' && a.enabled) {
        const bars = completed(item.symbol, await history(item.symbol))
        if (!bars.length) throw Error('暂无收盘数据')
        item.book.date = bars.at(-1).date
        item.book.value = item.book.cash + item.book.qty * bars.at(-1).price
        item.book.action = signal(
          bars.map((b) => b.price),
          item.config,
          item.book.entry,
        )
      }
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
  await Promise.all(
    db.jobs
      .filter((j) => j.enabled)
      .map(async (j) => {
        try {
          const bars = completed(j.symbol, await history(j.symbol))
          if (!j.enabled || !db.jobs.includes(j)) return
          const start = bars.findIndex((b) => b.date === j.book.date)
          if (start < j.config.slow) throw Error('日线有缺口，请暂停并核实数据')
          for (let i = start + 1; i < bars.length; i++) {
            const count = j.book.trades.length
            step(
              j.book,
              j.config,
              bars.slice(0, i).map((b) => b.price),
              bars[i],
            )
            if (j.book.trades.length > count)
              event(
                j.symbol + ' · 模拟' + (j.book.qty ? '买入' : '卖出'),
                strategies[j.config.kind] + ' · ' + bars[i].date + ' · ' + bars[i].price,
              )
          }
          j.book.trades = j.book.trades.slice(-300)
          j.error = ''
        } catch {
          j.error = '日线暂不可用或数据有缺口，未执行'
        }
      }),
  )
  db.checked = Date.now()
  save()
}
