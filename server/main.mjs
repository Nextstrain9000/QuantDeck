import { nativeInfo } from './native-alerts.mjs'
import { deviceAccess, deviceInfo, editDevice } from './device.mjs'
import fs from 'node:fs'
import { listModels } from './routes-ai.mjs'
import express from 'express'
import { fileURLToPath } from 'node:url'
const webRoot = fileURLToPath(new URL('../dist/', import.meta.url))
import { z } from 'zod'
import { norm } from '../shared/symbol.mjs'
if (fs.existsSync('.env')) process.loadEnvFile('.env')
const { analyze, loadAIConfig, serverModel } = await import('./ai.mjs')
loadAIConfig()
const { db, check, change, checkSmart, checkPins } = await import('./store.mjs')
const { news } = await import('./feeds.mjs')
const { history, quotes, fund, search, completed } = await import('./markets.mjs')
const { discover } = await import('./discovery.mjs')
const { research, pulse } = await import('./research.mjs')
const { holdings } = await import('./holdings.mjs')
const { study } = await import('./study.mjs')
const { mountLab } = await import('./lab/routes.mjs')
const app = express()
const dev = process.argv.includes('--dev'),
  host = process.env.HOST || '127.0.0.1',
  port = Number(process.env.PORT || 4173)
const pass = process.env.ACCESS_PASSWORD
const local = ['localhost', '127.0.0.1', '::1'].includes(host)
if (!local && (dev || !pass || pass.length < 16))
  throw Error('远程访问需生产模式与至少 16 位 ACCESS_PASSWORD')
const state = (req) => ({
  device: deviceAccess(req) ? deviceInfo() : undefined,
  ...db,
  desktopMode: undefined,
  desktop: deviceAccess(req) ? nativeInfo(db.desktopMode) : undefined,
  webhook: !!process.env.ALERT_WEBHOOK,
  serverAI: !!(process.env.AI_ENDPOINT && process.env.AI_MODEL),
  serverModel: serverModel(),
})
app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  })
  if (!dev)
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'",
    )
  if (local && !pass && !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname))
    return res.sendStatus(403)
  next()
})
const attempts = new Map()
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      req.get('x-quantdeck') !== '1' ||
      (req.get('origin') && new URL(req.get('origin')).host !== req.get('host'))
    )
      return res.sendStatus(403)
    if (pass && (attempts.get(req.ip) || 0) > 15)
      return res.status(429).json({ error: '尝试次数过多，请一分钟后重试' })
    if (pass && req.get('authorization') !== 'Bearer ' + encodeURIComponent(pass)) {
      const count = (attempts.get(req.ip) || 0) + 1
      attempts.set(req.ip, count)
      return res.status(count > 15 ? 429 : 401).json({ error: '请验证访问口令' })
    }
    next()
  },
  express.json({ limit: '70kb' }),
  (req, res, next) => {
    if (
      (req.body?.deviceId ||
        req.body?.protocol === 'device' ||
        req.path === '/ai/device' ||
        req.body?.type === 'native') &&
      !deviceAccess(req)
    )
      return res.status(403).json({ error: '此连接仅限本机客户端使用' })
    next()
  },
)
setInterval(() => attempts.clear(), 60000).unref()
mountLab(app)
app.get('/api/holdings/:s', async (req, res) => res.json(await holdings(norm(req.params.s))))
app.get('/api/study/:s', async (req, res) => res.json(await study(norm(req.params.s))))
app.get('/api/research/:s', async (req, res) => res.json(await research(norm(req.params.s))))
app.get('/api/pulse', async (req, res) => res.json(await pulse()))
app.get('/api/discover/:key', (req, res) =>
  res.json(discover(req.params.key, req.query.refresh === '1')),
)
app.get('/api/state', (req, res) => res.json(state(req)))
app.post('/api/change', async (req, res) => {
  await change(req.body)
  if (req.body.type === 'alert') await check()
  res.json(state(req))
})
app.post('/api/check', async (_, res) => {
  await Promise.all([check(), checkSmart(true), checkPins(true)])
  res.json(state(req))
})
app.get('/api/search', async (req, res) =>
  res.json(await search(req.query.q, req.query.type === 'fund')),
)
app.get('/api/quotes', async (req, res) =>
  res.json(await quotes(String(req.query.s).split(',').slice(0, 108))),
)
app.get('/api/history/:s', async (req, res) => {
  const s = norm(req.params.s)
  const bars = await history(s)
  res.json(s.startsWith('f') ? bars : completed(s, bars))
})
app.get('/api/fund/:code', async (req, res) => res.json(await fund(req.params.code)))
app.get('/api/news', async (_, res) => res.json(await news(db.feeds)))
const aiConnection = z.object({
  protocol: z.enum(['chat', 'responses', 'messages', 'ollama', 'server', 'device']),
  deviceId: z.string().uuid().optional(),
  endpoint: z.string().max(500),
  model: z.string().max(120),
  key: z.string().max(1024),
  selection: z.string().max(120).optional(),
})
const aiSchema = aiConnection.extend({
  session: z.string().uuid().optional(),
  mode: z.enum(['quick', 'deep', 'standard']).optional(),
  stream: z.boolean().optional(),
  message: z.string().min(1).max(16000),
})
app.post('/api/ai/device', async (req, res) => {
  if (!deviceAccess(req)) return res.sendStatus(403)
  await editDevice(req.body)
  if (db.autoDeviceId && req.body.action !== 'unlock')
    await change({ type: 'automatedAI', enabled: false })
  res.json(state(req))
})
app.post('/api/ai/models', async (req, res) =>
  res.json({ models: await listModels(aiConnection.parse(req.body)) }),
)
app.post('/api/ai/stream', async (req, res) => {
  const input = aiSchema.parse(req.body)
  const control = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) control.abort()
  })
  res.set({
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'X-Accel-Buffering': 'no',
    'Cache-Control': 'no-store, no-transform',
  })
  res.flushHeaders()
  const send = (item) => {
    if (!res.destroyed) res.write(JSON.stringify(item) + '\n')
  }
  try {
    send({ stage: '已提交资料，等待模型响应' })
    await analyze(input, send, control.signal)
    send({ done: true })
  } catch (e) {
    send({
      error:
        e.name === 'TimeoutError'
          ? '模型响应超时，可切换快速模式或更换模型'
          : e instanceof TypeError || e instanceof SyntaxError || e.code
            ? '连接中断，请检查模型服务和协议'
            : e.message,
    })
  } finally {
    res.end()
  }
})
app.post('/api/ai', async (req, res) => res.json({ text: await analyze(aiSchema.parse(req.body)) }))
app.use('/api', (_, res) => res.sendStatus(404))
app.use((err, req, res, next) => {
  const msg =
    err instanceof z.ZodError
      ? '请核对输入范围、证券代码和参数'
      : err instanceof SyntaxError || err instanceof TypeError || err.code || err.name === 'TimeoutError'
        ? '请求失败，请检查网络、上游数据或 API 服务'
        : err.message
  res.status(400).json({ error: msg })
})
if (dev) {
  const vite = await import('vite')
  const client = await vite.createServer({
    server: { middlewareMode: true, hmr: { host: '127.0.0.1' } },
    appType: 'spa',
  })
  app.use(client.middlewares)
} else {
  if (!fs.existsSync(webRoot + 'index.html')) throw Error('请先执行 npm run build')
  app.use(express.static(webRoot))
  app.get('/{*path}', (_, res) => res.sendFile('index.html', { root: webRoot }))
}
export const server = app.listen(port, host, () =>
  console.log('QuantDeck http://' + host + ':' + server.address().port),
)
const tick = () => {
  if (db.pins.some((p) => p.enabled)) checkPins().catch(() => console.warn('定点追踪未完成'))
  if (db.smart.some((r) => r.enabled)) checkSmart().catch(() => console.warn('智能扫描未完成'))
  if (db.daily || db.alerts.some((a) => a.enabled) || db.subscriptions.some((a) => a.enabled))
    check().catch(() => console.warn('监控未完成'))
}
setInterval(tick, 60000).unref()
tick()
