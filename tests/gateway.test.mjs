import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analyze, connection, loadAIConfig, serverModel } from '../server/ai.mjs'
test('server AI configuration uses only its pinned address, key and model', async (t) => {
  let seen
  const stub = createServer(async (req, res) => {
    let data = ''
    for await (const chunk of req) data += chunk
    seen = { auth: req.headers.authorization, path: req.url, body: JSON.parse(data) }
    res.end(JSON.stringify({ choices: [{ message: { content: '测试成功' } }] }))
  })
  stub.listen(0, '127.0.0.1')
  await once(stub, 'listening')
  t.after(() => stub.close())
  Object.assign(process.env, {
    AI_PROTOCOL: 'chat',
    AI_MODEL: 'mock-model',
    AI_KEY: 'fake-for-test',
    AI_ENDPOINT: 'http://127.0.0.1:' + stub.address().port + '/v1/chat/completions',
  })
  const text = await analyze({
    protocol: 'server',
    model: 'ignored',
    endpoint: 'http://127.0.0.1:1/',
    key: 'ignored',
    message: 'test question',
  })
  assert.equal(seen.path, '/v1/chat/completions')
  assert.equal(seen.auth, 'Bearer fake-for-test')
  assert.equal(seen.body.model, 'mock-model')
  assert.equal(seen.body.messages.at(-1).content, 'test question')
  assert.equal(text, '测试成功')
})

test('OpenCode base URLs select their own route and preserve the billing plan', () => {
  const base = 'https://opencode.ai/inference/'
  assert.deepEqual(connection(base + 'go/openai/v1/', 'chat'), {
    endpoint: base + 'go/openai/v1/chat/completions',
    provider: 'OpenCode Go',
  })
  assert.equal(connection(base + 'openai/v1', 'responses').endpoint, base + 'openai/v1/responses')
  const address = base + 'go/openai/v1/chat/completions'
  assert.equal(connection(address, 'chat').endpoint, address)
  const other = 'https://opencode.ai.example.org/inference/go/openai/v1'
  assert.deepEqual(connection(other, 'chat'), { endpoint: other })
})

test('Go keeps a conversation ID without forwarding it to unrelated services', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, session: opts.headers['x-opencode-session'] })
    return Response.json({ choices: [{ message: { content: 'ok' } }] })
  })
  Object.assign(process.env, {
    AI_PROTOCOL: 'chat',
    AI_MODEL: 'sample',
    AI_ENDPOINT: 'https://opencode.ai/inference/go/openai/v1',
    AI_KEY: 'fake',
  })
  assert.equal(serverModel(), 'OpenCode Go · sample')
  const input = { protocol: 'server', message: 'hi', session: randomUUID() }
  await analyze(input)
  await analyze(input)
  await analyze({ ...input, session: undefined })
  assert.equal(calls[0].url, 'https://opencode.ai/inference/go/openai/v1/chat/completions')
  assert.match(calls[0].session, /^ses_[a-f0-9]{32}$/)
  assert.equal(calls[0].session, calls[1].session)
  assert.notEqual(calls[0].session, calls[2].session)
  process.env.AI_ENDPOINT = 'https://example.org/chat'
  await analyze(input)
  assert.equal(calls[3].session, undefined)
})

test('quota errors never retry on a different billing route or include upstream details', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('sensitive diagnostic', { status: 402 }),
  )
  Object.assign(process.env, {
    AI_ENDPOINT: 'https://opencode.ai/inference/openai/v1',
    AI_MODEL: 'sample',
    AI_PROTOCOL: 'chat',
    AI_KEY: 'fake',
  })
  await assert.rejects(
    analyze({ protocol: 'server', message: 'hello' }),
    (e) => e.message.includes('按量付费') && !e.message.includes('sensitive'),
  )
  assert.equal(fetch.mock.callCount(), 1)
})

test('shared config imports only AI fields, refusing mixed credentials', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'quantdeck-config-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'private.env')
  writeFileSync(
    file,
    'AI_ENDPOINT=https://example.org\nAI_MODEL=mock\nAI_KEY=fake\nPORT=8888\nACCESS_PASSWORD=secret\n',
  )
  const env = { AI_CONFIG_FILE: file }
  loadAIConfig(env)
  assert.deepEqual(env, {
    AI_CONFIG_FILE: file,
    AI_ENDPOINT: 'https://example.org',
    AI_MODEL: 'mock',
    AI_KEY: 'fake',
  })
  assert.throws(() => loadAIConfig({ AI_CONFIG_FILE: file, AI_KEY: 'do-not-mix' }), /混用/)
})
