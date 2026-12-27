import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { analyze } from '../server/ai.mjs'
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
