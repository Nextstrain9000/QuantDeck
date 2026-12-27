import { signal } from '../shared/insight.mjs'
import { financials } from './fundamentals.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { history, quotes, completed, fundHistory } from './markets.mjs'
import { constituents } from './constituents.mjs'
import { agentHeaders } from './network.mjs'
import { isStock, universes, summarize } from '../shared/rank.mjs'
const pools = {
  us: 'AAPL MSFT NVDA AMZN META GOOGL AVGO AMD INTC TSLA COST JPM V MA LLY UNH KO PEP WMT XOM CVX MCD HD IBM ORCL CRM NFLX QCOM ADBE DIS NKE SBUX CAT GE TSM CSCO TXN MU GS PG'
    .split(' ')
    .map((c) => 'us' + c),
  hk: '00700 09988 03690 01810 00941 00939 01398 00005 00388 01299 02318 00883 00857 00386 03988 00981 01211 00285 02015 09866 09618 09999 09888 00016 00001 00002 00003 00011 00027 00669 00823 01024 01177 02020 02319 02382 02628 06618 09626 03692'
    .split(' ')
    .map((c) => 'hk' + c),
}
const dir = path.join(process.env.DATA_DIR || 'data', 'rank-v2')
const file = (k) => path.join(dir, k + '-signals.json')
const map = new Map()
const expires = 6 * 3600000
export function parseRank(text) {
  const raw = text.match(/datas\s*:\s*(\[[\s\S]*?\])\s*,/)?.[1]
  if (!raw) throw Error('基金排行格式改变')
  return JSON.parse(raw)
    .map((row) => row.split(','))
    .filter((a) => /^\d{6}$/.test(a[0]) && a[1] && a[11] !== '' && Number.isFinite(+a[11]))
}
async function fundPool(group) {
  const url =
    'https://fund.eastmoney.com/data/rankhandler.aspx?op=ph&dt=kf&ft=' +
    group +
    '&gs=0&sc=1nzf&st=desc&qdii=&tabSubtype=,,,,,&pi=1&pn=240&dx=1'
  const r = await fetch(url, {
    headers: { ...agentHeaders, Referer: 'https://fund.eastmoney.com/data/fundranking.html' },
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw Error('无法读取基金榜')
  const rows = parseRank(await r.text())
  const seen = new Set(),
    list = []
  for (const [code, name] of rows) {
    const simple = name.replace(/[A-IKRY](类|份额)?$/, '')
    if (seen.has(simple)) continue
    seen.add(simple)
    list.push({ symbol: 'f' + code, name })
    if (list.length === 60) break
  }
  return list
}
const active = new Set()
async function limited(fn) {
  while (active.size >= 3) await Promise.race(active)
  let done
  const promise = new Promise((resolve) => {
    done = resolve
  })
  active.add(promise)
  try {
    return await fn()
  } finally {
    await sleep(530)
    active.delete(promise)
    done()
  }
}
async function run(key, entry) {
  const stock = isStock(key)
  const index = key === 'cn' ? await constituents() : null
  const names = stock
    ? (index?.symbols || pools[key]).map((symbol) => ({ symbol }))
    : await fundPool(key)
  if (!entry.updated) entry.indexDate = index?.date
  if (!names.length) throw Error('未读取到候选')
  entry.total = names.length
  const financial = key === 'cn' ? financials(index.symbols).catch(() => ({})) : Promise.resolve({})
  const q = {}
  if (stock)
    for (let i = 0; i < names.length; i += 60)
      Object.assign(q, await quotes(names.slice(i, i + 60).map((n) => n.symbol)))
  let cursor = 0
  const data = []
  const recent = new Map()
  const processOne = async () => {
    while (cursor < names.length) {
      const { symbol, name } = names[cursor++]
      try {
        if (stock && !q[symbol]) continue
        const bars = await limited(() => (stock ? history(symbol) : fundHistory(symbol.slice(1))))
        const full = stock ? completed(symbol, bars) : bars
        const summary = summarize(full)
        recent.set(symbol, full.slice(-70))
        if (!summary || Date.now() - Date.parse(summary.date) > 12 * 86400000) continue
        data.push({
          symbol,
          source: bars.at(-1)?.source ?? '天天基金',
          name: name || q[symbol].name,
          pe: q[symbol]?.pe ?? null,
          pb: q[symbol]?.pb ?? null,
          quoteDate: q[symbol]?.asOf?.slice(0, 10) ?? null,
          ...summary,
        })
      } catch {
      } finally {
        entry.done++
        if (!entry.updated) entry.rows = data
      }
    }
  }
  await Promise.all(Array.from({ length: 3 }, processOne))
  const details = await financial
  for (const row of data) {
    if (key === 'cn') row.fin = details[row.symbol]?.[0] || null
    const t = signal(recent.get(row.symbol), { fin: row.fin, requiresReport: key === 'cn' })
    row.action = t.label
  }
  if (
    key === 'cn' &&
    entry.updated &&
    entry.rows.filter((r) => r.fin).length > 210 &&
    data.filter((r) => r.fin).length < 210
  )
    throw Error('财报覆盖率不足')
  if (data.length < names.length * 0.7 || data.length < entry.rows.length * 0.7)
    throw Error('本轮有效数据不足，请稍后更新')
  entry.indexDate = index?.date
  entry.updated = Date.now()
  entry.rows = data
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(
    file(key) + '.tmp',
    JSON.stringify({
      indexDate: entry.indexDate,
      rows: data,
      updated: entry.updated,
      done: entry.done,
      total: entry.total,
    }),
  )
  fs.renameSync(file(key) + '.tmp', file(key))
}
export function discover(key, force = false) {
  if (!Object.hasOwn(universes, key)) throw Error('未知筛选范围')
  if (!map.has(key)) {
    let saved
    try {
      saved = JSON.parse(fs.readFileSync(file(key), 'utf8'))
    } catch {}
    map.set(key, {
      rows: [],
      updated: 0,
      busy: false,
      done: 0,
      total: 0,
      error: '',
      started: 0,
      ...saved,
    })
  }
  const item = map.get(key)
  const age = Date.now() - item.started
  if (
    !item.busy &&
    ((force && age > (item.error ? 15000 : 900000)) ||
      (Date.now() - item.updated > expires && age > 180000))
  ) {
    Object.assign(item, { busy: true, done: 0, error: '', started: Date.now() })
    run(key, item)
      .catch(() => {
        if (!item.updated) item.rows = []
        item.error = '本轮数据不足。' + (item.updated ? '已保留上一次结果。' : '请在 15 秒后重试。')
      })
      .finally(() => {
        item.busy = false
      })
  }
  return item
}
