import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { readInference, extract } from '../server/inference.mjs'
import { focusOf, focusCode, mentions, namedInstrument, requestText } from '../shared/conversations.mjs'
import { importedAI } from '../shared/importAI.mjs'
import { apiUrls, listModels, resolveAI } from '../server/routes-ai.mjs'
import { analyze } from '../server/ai.mjs'
import { installDevice, deviceAccess, deviceInfo, editDevice, savedProfile } from '../server/device.mjs'
import { publicUrl } from '../server/network.mjs'
const question = '这个股票什么时候值得加仓或者建仓？'
const dossier = {
  symbol: 'sz000525',
  name: '红太阳',
  reports: [{ adjusted: -10 }],
  timing: { label: '风险复核', eligibility: '扣非须为正', checks: [{ name: '趋势', ok: true }] },
}
test('a selected instrument remains the first thing in the prompt, and hidden or failed turns are ignored', () => {
  const input = JSON.stringify({ dossier, verification: { date: '2026-12-25' } })
  const out = requestText(
    question,
    input,
    [
      { role: 'user', text: '第一问' },
      { role: 'assistant', text: '失败内容', error: '已停止' },
      { role: 'internal', text: '内部草稿' },
    ],
    true,
  )
  assert.ok(out.startsWith('本轮唯一研究对象为证券「红太阳 · 000525」（sz000525）'))
  assert.match(out, /第一问/)
  assert.ok(!out.includes('内部草稿') && !out.includes('失败内容'))
  assert.equal(
    JSON.parse(out.split('研究资料\n')[1].split('\n本轮问题')[0]).ruleBook.finance,
    '扣非须为正',
  )
  assert.ok(out.endsWith(question))
  assert.equal(focusOf({ dossier, quote: { symbol: 'other' } }), 'sz000525')
  assert.equal(focusOf({ code: '110022' }), 'f110022')
  assert.equal(focusOf({ target: 'sh600519' }), 'sh600519')
  assert.equal(focusOf({ candidates: [{ symbol: 'sh600519' }] }), '')
  assert.equal(requestText('单独问题', '', [], true), '本轮问题\n单独问题')
})
test('large materials keep the subject and either contain whole JSON or fail explicitly', () => {
  const out = requestText('分析', JSON.stringify({ dossier, pulse: { x: 'x'.repeat(11000) } }), [], true)
  assert.ok(!out.includes('"pulse"') && out.includes('红太阳'))
  assert.throws(
    () => requestText('a', JSON.stringify({ dossier, x: 'x'.repeat(13000) }), [], true),
    /过长/,
  )
})
test('Chinese name and fund disambiguation never treats a date or a second symbol as the focus', () => {
  assert.equal(namedInstrument('请分析一下红太阳什么时候适合建仓？'), '红太阳')
  assert.equal(namedInstrument(question), '')
  assert.equal(focusCode('这个基金 000001'), 'f000001')
  assert.equal(focusCode('股票 000001'), 'sz000001')
  assert.equal(focusCode('截止到 20261225 为止'), '')
  assert.deepEqual(mentions('000001 的回撤', 'f000001'), ['f000001'])
  assert.deepEqual(mentions('sz000525 和 600519'), ['sz000525', 'sh600519'])
  assert.deepEqual(mentions('US:AAPL 与 hk00700 如何？'), ['usAAPL', 'hk00700'])
})
test('custom imports accept pasted lines, safe environment aliases, links, JSON and local Ollama', () => {
  const url = 'https://ai.example.org/v1'
  const key = 'sk-fake-test-only'
  for (const raw of [
    url + '\n' + key,
    url + ' ' + key,
    url + key,
    '[' + url + '](' + url + ')' + key,
    'OPENAI_BASE_URL=' + url + '\nOPENAI_API_KEY="' + key + '"',
    JSON.stringify({ baseURL: url, api_key: key }),
  ]) {
    assert.deepEqual(importedAI(raw), { protocol: 'chat', model: '', endpoint: url, key })
  }
  assert.equal(importedAI('http://127.0.0.1:11434/api/chat').protocol, 'ollama')
  for (const bad of [
    'http://127.0.0.1:12000',
    'https://api.example.org/?key=abc',
    'https://abc:abc@api.example.org/v1',
    'https://api.example.org/v1/sk-secret',
    'https://api.example.org/v1/%73k-key',
    '{}',
    '{bad',
  ]) {
    assert.throws(() => importedAI(bad))
  }
})
test('catalog paths stay on the selected origin and plan, avoid appending chat paths more than once', () => {
  assert.deepEqual(apiUrls('https://api.example.org/v1', 'chat'), {
    url: 'https://api.example.org/v1/chat/completions',
    models: 'https://api.example.org/v1/models',
  })
  assert.equal(
    apiUrls('https://example.org/api/', 'chat').url,
    'https://example.org/api/chat/completions',
  )
  assert.equal(
    apiUrls('https://api.example.org/v1/chat/completions/', 'chat').models,
    'https://api.example.org/v1/models',
  )
  assert.equal(apiUrls('https://example.org', 'responses').url, 'https://example.org/v1/responses')
  assert.equal(
    apiUrls('https://opencode.ai/inference/go/openai/v1', 'chat').models,
    'https://opencode.ai/inference/go/v1/models',
  )
  assert.equal(
    apiUrls('https://opencode.ai/inference/openai/v1', 'chat').models,
    'https://opencode.ai/inference/v1/models',
  )
  assert.equal(
    apiUrls('http://localhost:11434/api/chat', 'ollama').models,
    'http://localhost:11434/api/tags',
  )
  assert.equal(apiUrls('https://example.org/v1', 'messages').url, 'https://example.org/v1/messages')
  assert.throws(() => apiUrls('https://a:pass@example.org/v1', 'chat'))
  assert.throws(() => resolveAI({ endpoint: 'https://example.org/v1?k=x', protocol: 'chat' }))
  assert.throws(() => publicUrl('https://192.168.1.1/v1'))
})
test('paged model list deduplicates IDs, retains only chat candidates and never follows arbitrary next URLs', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    return calls.length === 1
      ? Response.json({
          data: [{ id: 'zeta' }, { id: 'alpha' }],
          last_id: 'alpha',
          has_more: true,
          next: 'https://unknown.example/',
        })
      : Response.json({
          data: [
            { id: 'private-value' },
            { id: 'zeta' },
            { id: 'embed', type: 'embedding' },
            { id: 'beta' },
          ],
          has_more: false,
        })
  })
  Object.assign(process.env, {
    AI_PROTOCOL: 'messages',
    AI_ENDPOINT: 'https://example.org/v1',
    AI_MODEL: 'beta',
    AI_KEY: 'private-value',
  })
  const input = { protocol: 'server', endpoint: 'https://different.example/', key: 'unused' }
  assert.deepEqual(await listModels(input), ['alpha', 'beta', 'zeta'])
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url, 'https://example.org/v1/models?after_id=alpha')
  assert.equal(calls[0].options.redirect, 'error')
  assert.equal(calls[0].options.headers['x-api-key'], 'private-value')
  await assert.rejects(analyze({ ...input, selection: 'missing', message: 'test' }), /目录/)
  assert.equal(calls.length, 2)
})
const asChunks = (text) => Array.from(Buffer.from(text), (v) => Buffer.from([v]))
test('fragmented UTF-8 streams expose provider summary and public text, no raw reasoning', async () => {
  const packets = [
    { choices: [{ delta: { reasoning_content: 'private' } }] },
    { type: 'response.reasoning_summary_text.delta', delta: '公开摘要' },
    { choices: [{ delta: { content: '<thi' } }] },
    { choices: [{ delta: { content: 'nk>不要显示</th' } }] },
    { choices: [{ delta: { content: 'ink>红太阳' } }] },
    { choices: [{ delta: { content: '的财报' }, finish_reason: 'stop' }] },
  ]
  const payload =
    packets.map((x) => 'data: ' + JSON.stringify(x) + '\r\n\r\n').join('') + 'data: [DONE]\n\n'
  const seen = []
  assert.equal(
    await readInference(asChunks(payload), 'application/octet-stream', (d) => seen.push(d)),
    '红太阳的财报',
  )
  assert.equal(seen.filter((d) => d.stage).length, 1)
  assert.equal(seen.find((d) => d.summary).summary, '公开摘要')
  assert.ok(!/private|不要显示|<think/.test(JSON.stringify(seen)))
})
test('plain JSON, Responses, Messages and Ollama end correctly, unexpected EOF and upstream diagnostics fail safely', async () => {
  const run = (text, t = 'text/event-stream') => readInference(asChunks(text), t, () => {})
  assert.equal(
    await run(JSON.stringify({ choices: [{ message: { content: '测试' } }] }), 'application/json'),
    '测试',
  )
  assert.equal(
    await run(
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"A"}\n\ndata: {"type":"response.completed"}\n',
    ),
    'A',
  )
  assert.equal(
    await run('data: {"delta":{"type":"text_delta","text":"B"}}\n\ndata: {"type":"message_stop"}\n'),
    'B',
  )
  assert.equal(await run('{"message":{"content":"C"},"done":true}\n', 'application/x-ndjson'), 'C')
  await assert.rejects(run('data: {"choices":[{"delta":{"content":"not done"}}]}\n'), /中断/)
  await assert.rejects(
    run('data: {"error":"diagnostic-secret"}\n'),
    (e) => !e.message.includes('diagnostic-secret'),
  )
  assert.equal(
    extract({
      content: [
        { type: 'thinking', text: 'hidden' },
        { type: 'text', text: '可展示' },
      ],
    }),
    '可展示',
  )
})
test('encrypted desktop profile requires a desktop capability and is bound to the stored host', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qd-vault-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const secrets = new Map()
  const fake = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (v) => {
      secrets.set('slot', v)
      return Buffer.from('slot')
    },
    decryptStringAsync: async (v) => ({ result: secrets.get(v.toString()) }),
  }
  await installDevice(fake, dir, 'capability')
  assert.equal(deviceAccess({ get: () => '' }), false)
  assert.equal(deviceAccess({ get: () => 'capability' }), true)
  const profile = {
    action: 'save',
    endpoint: 'https://example.org/v1',
    model: 'sample',
    key: 'fixture-key',
    protocol: 'chat',
  }
  await editDevice(profile)
  const id = deviceInfo().id
  assert.ok(id)
  assert.equal(deviceInfo().key, undefined)
  await installDevice(fake, dir, 'new')
  assert.equal(savedProfile().key, profile.key)
  assert.equal(
    resolveAI({ protocol: 'device', deviceId: id, endpoint: 'https://bad.example' }).url,
    'https://example.org/v1/chat/completions',
  )
  await assert.rejects(editDevice({ ...profile, endpoint: 'https://127.0.0.1/v1' }))
  await editDevice({ ...profile, model: 'new' })
  assert.throws(() => resolveAI({ protocol: 'device', deviceId: id }))
  await editDevice({ action: 'forget' })
  assert.throws(() => savedProfile())
})
import { describeStudy, answerWarnings } from '../shared/interpret.mjs'
import { noteText } from '../shared/notebook.mjs'
test('public claims use the correct quarter, units, signs and day; contradictory text is explicitly marked', () => {
  const d = {
    ...dossier,
    timing: { ...dossier.timing, state: 'risk', date: '2026-12-25' },
    reports: [{ adjusted: -88989332.81, profit: 61578206.29 }],
    bridge: { quarterly: { adjusted: -51052036.04 }, ttm: { adjusted: -239500000 } },
  }
  assert.deepEqual(
    answerWarnings(
      '红太阳 观察日 2026-12-25。累计扣非亏损 8,898.93 万元，单季扣非净利润 -5,105.20 万元，TTM 扣非约 -2.40 亿元。不建议立即建仓。',
      d,
    ),
    [],
  )
  const bad = answerWarnings('红太阳 观察日 2026-12-24。累计扣非净利润 8898.93 万元。建议立即建仓。', d)
  assert.equal(bad.length, 3)
  assert.match(answerWarnings('有六只候选。', d)[0], /未写明当前标的/)
})
test('local answer targets price checks and report export omits credentials and private metadata', () => {
  const d = {
    symbol: 'sz000525',
    source: 'fixture',
    name: '红太阳',
    reports: [],
    timing: {
      label: '继续观察',
      state: 'wait',
      date: '2026-12-25',
      dd: -4,
      ma20: 100,
      ma60: 98,
      price: 99,
      checks: [],
      reasons: ['没有站上均线。'],
    },
    levels: { next20: { value: 101 }, risk: { value: 90 } },
  }
  const study = {
    outline: { headline: '等待', supporting: [], opposing: ['风险'], next: ['等披露。'], caveats: [] },
    secret: 'hidden',
    providerKey: 'internal',
  }
  const txt = describeStudy('什么时候建仓', d, study)
  assert.match(txt, /101/)
  assert.match(describeStudy('历史形态呢', d, study), /没有构成完整窗口/)
  const note = noteText(d, study, txt)
  assert.match(note, /红太阳/)
  assert.ok(!/hidden|internal/.test(note))
})
import { screenIntent } from '../shared/conversations.mjs'
test('conversational screening routes by market and fund class without applying domestic fundamentals to other markets', () => {
  const a = screenIntent('给我找出最有投资价值的科技股')
  assert.ok(a.requested && a.mode === '成长' && a.theme === '科技成长')
  assert.equal(screenIntent('推荐一些稳健的混合基金').scope, 'hh')
  assert.equal(screenIntent('寻找美股低估值机会').mode, '价值')
  assert.equal(screenIntent('选基金，想控制回撤').mode, '稳健')
  assert.ok(!screenIntent('这个股票什么时候值得加仓或者建仓？').requested)
  assert.ok(screenIntent('筛选建仓和补仓观察').timing)
})

test('a new evidence card starts a fresh prompt, then ordinary follow-ups keep that context', async () => {
  const { recentTurns } = await import('../shared/conversations.mjs')
  const pair = (q, a, raw) => [
    { role: 'user', text: q },
    { role: 'assistant', text: a, raw, attached: true },
  ]
  const entries = [
    ...pair('5年假设', '12%', '{"customHurdle":{}}'),
    ...pair('入场条件', '11.22', '{"entryOptions":{}}'),
    ...pair('等多久', '仍需数据'),
  ]
  assert.deepEqual(
    recentTurns(entries).map((r) => r.text),
    ['入场条件', '11.22', '等多久', '仍需数据'],
  )
  entries.push(...pair('新条件', '失败', '{}'))
  entries.at(-1).error = '无法连接'
  assert.deepEqual(recentTurns(entries), [])
})

test('a late keychain reply cannot overwrite settings or store plaintext after timeout', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qd-slow-'))
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }))
  const file = path.join(dir, 'ai-connection.bin')
  let late, unlock, stored
  const fake = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (data) => {
      stored = data
      return Buffer.from('encrypted')
    },
    decryptStringAsync: async () => ({ result: stored }),
  }
  const fixture = {
    action: 'save',
    endpoint: 'https://example.org/v1',
    model: 'initial',
    key: 'fixture-key',
    protocol: 'chat',
  }
  await installDevice(fake, dir, 'token', 40)
  await editDevice(fixture)
  const original = deviceInfo().id
  fake.encryptStringAsync = () =>
    new Promise((r) => {
      late = r
    })
  await assert.rejects(editDevice({ ...fixture, model: 'second' }), /超时/)
  assert.equal(deviceInfo().id, original)
  assert.deepEqual(fs.readdirSync(dir), ['ai-connection.bin'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'encrypted')
  await editDevice({ action: 'forget' })
  late(Buffer.from('delayed'))
  await new Promise((r) => setImmediate(r))
  assert.equal(fs.existsSync(file), false)
  fs.writeFileSync(file, 'encrypted')
  fake.decryptStringAsync = () =>
    new Promise((r) => {
      unlock = r
    })
  await installDevice(fake, dir, 'new', 30)
  assert.equal(deviceInfo().blocked, true)
  assert.throws(() => savedProfile())
  unlock({ result: stored })
  await new Promise((r) => setImmediate(r))
  assert.equal(deviceInfo().blocked, true)
  fake.decryptStringAsync = async () => ({ result: stored })
  await editDevice({ action: 'unlock' })
  assert.equal(deviceInfo().id, original)
  assert.equal(savedProfile().model, 'initial')
  assert.equal(fs.readFileSync(file, 'utf8'), 'encrypted')
  await editDevice({ action: 'forget' })
})
