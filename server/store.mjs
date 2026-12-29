import { nativeAlert, nativeInfo } from './native-alerts.mjs'
import { beginPin, pinSchema, pinService, togglePin } from './pins.mjs'
import { study } from './study.mjs'
import { evidencePoint, evidenceChanges, watchText } from '../shared/decision-watch.mjs'
import { alertMaterial } from '../shared/conversations.mjs'
import { deviceInfo } from './device.mjs'
import { briefing, due } from './briefing.mjs'
import { research, nextState, changes } from './research.mjs'
import { analyze } from './ai.mjs'
import { ruleName, universes, modes, scanTop, isStock } from '../shared/rank.mjs'
import { discover } from './discovery.mjs'
import { deliver } from './delivery.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { norm } from '../shared/symbol.mjs'
import { matchRule, operators } from '../shared/engine.mjs'
import { quotes, completed, history } from './markets.mjs'
import { benchmarkFor } from './longseries.mjs'
import { createReview, advanceReview } from '../shared/review.mjs'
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
  smart: [],
  pins: [],
  desktopMode: 'off',
  automatedAI: false,
  daily: false,
  lastDaily: '',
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
for (const e of db.events)
  if (e.analysis === '正在生成 AI 解读…') e.analysis = '服务重启中断了解读，请手动复核。'
for (const r of db.subscriptions)
  if (r.scope === 'cn' && !r.version) {
    r.scanned = 0
    r.version = 3
  }
function save() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 2), { mode: 0o600 })
  fs.renameSync(file + '.tmp', file)
}
let explanations = Promise.resolve()
function event(title, body, evidence = null) {
  const record = { id: id(), time: Date.now(), title, body, read: false }
  if (evidence) record.evidence = evidence
  db.events.unshift(record)
  nativeAlert(record, db.desktopMode)
  const idAtCreation = db.autoDeviceId
  if (
    db.automatedAI &&
    (idAtCreation ? idAtCreation === deviceInfo().id : process.env.AI_ENDPOINT && process.env.AI_MODEL)
  ) {
    record.analysis = '正在生成 AI 解读…'
    explanations = explanations
      .then(async () => {
        if (!db.automatedAI || db.autoDeviceId !== idAtCreation || !db.events.includes(record)) {
          record.analysis = '自动解读已关闭'
          save()
          return
        }
        try {
          const text = await analyze({
            protocol: idAtCreation ? 'device' : 'server',
            deviceId: idAtCreation,
            mode: 'quick',
            message:
              '根据以下提醒和证据，简述触发原因、一个反例及下一项核验条件。限 180 字，禁止交易指令。' +
              alertMaterial(title, body, evidence),
          })
          record.analysis = text.slice(0, 700)
        } catch {
          record.analysis = '自动解读未完成，请在系统设置检查模型连接。'
        }
        save()
      })
      .catch(() => console.warn('自动解读记录未能保存'))
  }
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
  pinSchema(symbol),
  z.object({ type: z.literal('native'), mode: z.enum(['off', 'private', 'full', 'test']) }).strict(),
  z.object({ type: z.literal('smart'), symbol }),
  z.object({ type: z.literal('daily'), enabled: z.boolean() }),
  z.object({
    type: z.literal('automatedAI'),
    enabled: z.boolean(),
    deviceId: z.string().uuid().optional(),
  }),
  z.object({
    type: z.literal('subscribe'),
    scope: z.enum(Object.keys(universes)),
    months: z.union([z.literal(3), z.literal(6), z.literal(12)]),
    mode: z.enum(modes),
    filters: z.object({
      action: z.enum(['', '建仓观察', '补仓观察', '风险复核', '继续观察']).optional(),
      sector: z.string().max(35).optional(),
      theme: z
        .enum(['', '科技成长', '新能源', '医药医疗', '消费', '先进制造', '资源周期', '金融'])
        .optional(),
      diverse: z.boolean().optional(),
      roe: z.number().nullable().optional(),
      growth: z.number().nullable().optional(),
      positive: z.boolean().optional(),
      open: z.boolean().optional(),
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
    list: z.enum(['alerts', 'feeds', 'subscriptions', 'smart', 'pins']),
    id: z.string(),
  }),
  z.object({
    type: z.literal('switch'),
    list: z.enum(['alerts', 'feeds', 'subscriptions', 'smart', 'pins']),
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
    case 'daily':
      db.daily = a.enabled
      break
    case 'automatedAI':
      if (
        a.enabled &&
        (a.deviceId
          ? a.deviceId !== deviceInfo().id
          : !(process.env.AI_ENDPOINT && process.env.AI_MODEL))
      )
        throw Error('请先配置默认模型或保存本机连接')
      db.autoDeviceId = a.enabled ? a.deviceId : undefined
      db.automatedAI = a.enabled
      break
    case 'native':
      if (a.mode !== 'off' && !nativeInfo(db.desktopMode)?.available)
        throw Error('当前系统暂不支持桌面通知')
      if (a.mode === 'test') {
        if (!['private', 'full'].includes(db.desktopMode)) throw Error('请先开启桌面通知')
        nativeAlert(
          { id: id(), title: 'QuantDeck · 通知测试', body: '桌面通知测试，点击返回智能提醒。' },
          db.desktopMode,
        )
      } else db.desktopMode = a.mode
      break
    case 'pin':
      await beginPin(db, a)
      break
    case 'smart': {
      const d = await research(s)
      if (d.fund?.cash) throw Error('货币基金不适用均线提醒')
      const evidence = await observe(d)
      if (db.smart.length >= 20) throw Error('最多监测 20 个标的')
      if (db.smart.some((r) => r.symbol === s)) throw Error('已监测此标的')
      db.smart.push({
        id: id(),
        symbol: s,
        name: d.name,
        enabled: true,
        checked: Date.now(),
        snapshot: evidence?.proof?.blocked
          ? { ...nextState(d), label: '先复核公告', reason: evidence.proof.label }
          : nextState(d),
        evidence,
        review: createReview(d, benchmarkFor(s, d.fund)),
      })
      break
    }
    case 'subscribe': {
      if (
        a.scope !== 'cn' &&
        (['成长', '质量'].includes(a.mode) ||
          a.filters.theme ||
          a.filters.sector ||
          a.filters.diverse ||
          a.filters.positive ||
          a.filters.roe != null ||
          a.filters.growth != null)
      )
        throw Error('该条件仅适用于沪深 300')
      if (isStock(a.scope) && a.filters.open) throw Error('申购条件仅适用于基金')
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
        version: 3,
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
      if (a.list === 'pins') togglePin(item, a.enabled)
      if (a.list === 'alerts') item.hit = false
      if (a.list === 'subscriptions' && a.enabled && !item.enabled) item.scanned = 0
      if (a.list === 'smart' && a.enabled && !item.enabled) {
        item.checked = 0
        item.snapshot = null
        item.evidence = null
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
export const checkPins = pinService(db, event, save)
let lastAttempt = 0
let pending
let checkingSmart = false
async function observe(d) {
  if (!d.fund && !d.reports?.length) return null
  try {
    const data = await study(d.symbol)
    if (data.symbol !== d.symbol || data.date !== d.timing.date || data.report !== d.reports[0]?.period)
      return null
    return evidencePoint(d, data)
  } catch {
    return null
  }
}
export async function checkSmart(force = false) {
  if (checkingSmart) return
  checkingSmart = true
  try {
    for (const rule of [...db.smart]) {
      if (
        !rule.enabled ||
        !db.smart.includes(rule) ||
        (!force && Date.now() - rule.checked < 15 * 60000)
      )
        continue
      try {
        const d = await research(rule.symbol)
        if (!rule.enabled || !db.smart.includes(rule)) continue
        const current = nextState(d)
        if (rule.snapshot?.date && current.date && current.date < rule.snapshot.date)
          throw Error('观察日回退')
        if (rule.snapshot?.period && current.period && current.period < rule.snapshot.period)
          throw Error('报告期回退')
        if (rule.snapshot?.team && current.team && current.team < rule.snapshot.team)
          throw Error('管理记录回退')
        // Old monitors acquire a forward-only baseline at upgrade, never
        // invented from revised historical financial statements.
        if (!rule.review) rule.review = createReview(d, benchmarkFor(rule.symbol, d.fund))
        const book = rule.review
        if (
          book &&
          (book.results.length < 3 ||
            (book.reference && book.results.some((x) => x.comparison == null))) &&
          current.state !== 'paused' &&
          current.date > book.created &&
          (!book.last ||
            current.date > book.last ||
            book.warning ||
            (book.reference && book.results.some((x) => x.comparison == null)))
        ) {
          try {
            const asset = await history(rule.symbol)
            const bars = d.fund ? asset : completed(rule.symbol, asset)
            const ref = book.reference?.id
            const prices = ref
              ? await history(ref)
                  .then((x) => completed(ref, x))
                  .catch(() => [])
              : []
            if (!rule.enabled || !db.smart.includes(rule)) continue
            rule.review = advanceReview(book, bars, prices, current.date)
          } catch {
            book.warning = '复盘数据暂时不可用，稍后重试'
          }
        }
        let diff = changes(rule.snapshot, current)
        const past = rule.evidence
        const extra =
          current.state !== 'paused' &&
          (!past ||
            past.date !== current.date ||
            (current.period && past.value?.period !== current.period) ||
            force)
            ? await observe(d)
            : null
        if (!rule.enabled || !db.smart.includes(rule)) continue
        if (extra) {
          const change = evidenceChanges(past, extra)
          rule.evidence = change.saved
          diff.push(...change.changes)
        }
        const proofRisk = rule.evidence?.proof?.blocked
        if (proofRisk) {
          diff = diff.filter((x) => x !== current.label || !['entry', 'add'].includes(current.state))
          if (['entry', 'add'].includes(current.state)) {
            current.label = '先复核公告'
            current.reason = rule.evidence.proof.label
          }
        }
        if (diff.length) {
          if (rule.review) {
            rule.review.changes = [
              { date: current.date, items: diff, at: Date.now() },
              ...rule.review.changes,
            ].slice(0, 20)
          }
          const t = proofRisk
            ? { ...d.timing, label: '先复核公告', state: 'paused', reasons: [rule.evidence.proof.label] }
            : d.timing
          const info = [
            t.date,
            t.label,
            ...t.reasons,
            t.ma20 ? 'MA20 ' + t.ma20 + ' · MA60 ' + t.ma60 + ' · 回撤 ' + t.dd + '%' : '',
            ...d.notes.slice(0, 2),
            ...watchText(rule.evidence),
            d.team?.current.team,
          ].filter(Boolean)
          event(rule.name + ' · ' + diff.join(' / '), info.join('　'), {
            symbol: d.symbol,
            previous: rule.snapshot,
            changed: diff,
            checks: rule.evidence,
            timing: t,
            fin: d.reports[0],
            peer: d.peer,
            team: d.team?.current,
          })
        }
        if (current.state !== 'paused') {
          if (!current.period && rule.snapshot?.period)
            for (const k of ['adjusted', 'roe', 'growth', 'operating', 'bank', 'stale'])
              current[k] = rule.snapshot[k]
          rule.snapshot = {
            ...current,
            period: current.period || rule.snapshot?.period || '',
            team: current.team || rule.snapshot?.team || '',
            manager: current.manager || rule.snapshot?.manager || '',
          }
        }
        rule.error = current.state === 'paused' ? current.reason : ''
      } catch {
        rule.error = '数据暂不可用，保留上次状态'
      }
      rule.checked = Date.now()
      save()
    }
  } finally {
    checkingSmart = false
  }
}
export async function check() {
  if (pending) return pending
  pending = monitor().finally(() => (pending = null))
  return pending
}
async function monitor() {
  if (db.daily && due(Date.now(), db.lastDaily)) {
    const current = discover('cn')
    if (!current.busy && !current.error) {
      const report = briefing(current, Date.now())
      if (report) {
        db.lastDaily = report.date
        event(report.title, report.body, report.evidence)
      } else if (Date.now() - current.updated > 15 * 60000 && Date.now() - lastAttempt > 3600000) {
        lastAttempt = Date.now()
        discover('cn', true)
      }
    }
  }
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
      event('新进前五 · ' + rule.title, changes.join('，') + '。历史评分，仅供复核。', {
        entrants: result.entrants.map(({ symbol, name, action, fin, score, roi, sharpe, dd, near }) => ({
          symbol,
          name,
          action,
          fin,
          score,
          roi,
          sharpe,
          near,
          periodMaxDrawdownPct: dd,
        })),
      })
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
        { symbol: q.symbol, price: q.price, change: q.change, asOf: q.asOf },
      )
      rule.last = Date.now()
    }
    rule.hit = hit
  }
  db.checked = Date.now()
  save()
}
