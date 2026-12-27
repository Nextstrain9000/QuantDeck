import { financials, managerHistory, periodReturns, teamPeers, macro } from '../server/fundamentals.mjs'
import { search, quotes, history, fund } from '../server/markets.mjs'
import { constituents } from '../server/constituents.mjs'
import { news } from '../server/feeds.mjs'
import assert from 'node:assert/strict'
const codes = ['sh600519', 'hk00700', 'usAAPL', 'sh000300']
const probes = {
  三表与行业: async () => {
    const r = await financials(['sz300750', 'sh600919'])
    const f = r.sz300750?.[0],
      bank = r.sh600919?.[0]
    assert.ok(f?.sector && [f.roe, f.profit, f.operating, f.debt, f.free].every(Number.isFinite))
    assert.ok(bank?.bank && bank.free === null)
    return f.period + ' · ' + f.sector + ' / ' + bank.sector
  },
  经理团队: async () => {
    const teams = await managerHistory('110022'),
      d = await periodReturns('110022')
    const current = teams.find((t) => !t.end)
    assert.ok(current?.team && d?.date && d.rows.length)
    return current.team + ' · 同类窗口 ' + teamPeers(current, d).length
  },
  宏观数据: async () => {
    const result = await macro()
    assert.equal(result.length, 4)
    assert.ok(result.every((x) => Number.isFinite(x.value)))
    return result.map((m) => m.label + ' ' + m.period).join(' / ')
  },
  沪深300官方成分: async () => {
    const c = await constituents()
    assert.equal(c.symbols.length, 300)
    return c.date + ' · 300 个唯一代码'
  },
  行情快照: async () => {
    const rows = await quotes(codes)
    for (const code of codes) assert.ok(rows[code]?.price > 0, code)
    return codes.join(', ')
  },
  中文搜索: async () => {
    const r = await search('美的')
    assert.ok(r.some((x) => x.symbol === 'sz000333'))
    return r[0].name
  },
  基金检索: async () => {
    const r = await search('易方达', true)
    assert.ok(r.length)
    return r[0].name
  },
  资讯订阅: async () => {
    const r = await news([
      { url: 'https://www.chinanews.com.cn/rss/finance.xml', name: '中新网', enabled: true },
    ])
    assert.ok(r.items.length)
    return r.items.length + ' 条'
  },
}
for (const code of codes)
  probes[code] = async () => {
    const rows = await history(code)
    assert.ok(rows.length > 80)
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].date > rows[i - 1].date && rows[i].price > 0)
    return rows.length + ' 根日线 · ' + rows.at(-1).date
  }
for (const code of ['110022', '000198', '000171', '161725', '005827', '270042'])
  probes[code] = async () => {
    const f = await fund(code)
    assert.equal(f.code, code)
    assert.ok(f.bars.length > 50)
    assert.ok(f.bars.every((b) => Number.isFinite(b.price) && b.price > 0))
    assert.ok(f.tags && !f.tags.includes('待核实'), '申赎状态不可用')
    return f.name + ' · ' + f.tags
  }
for (const [name, probe] of Object.entries(probes)) {
  try {
    console.log('✓', name, await probe())
  } catch (e) {
    console.log('✗', name, e.message)
    process.exitCode = 1
  }
}
