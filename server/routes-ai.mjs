import { savedProfile } from './device.mjs'
import { external } from './network.mjs'
const routes = {
  chat: 'chat/completions',
  responses: 'responses',
  messages: 'messages',
  ollama: 'api/chat',
}
export function apiUrls(address, protocol) {
  const a = new URL(address)
  if (!Object.hasOwn(routes, protocol) || a.password || a.username || a.hash)
    throw Error('请检查 AI 地址和协议')
  const basePath = a.pathname.endsWith('/')
  const path = a.pathname.replace(/\/+$/, '')
  if (protocol === 'ollama') {
    a.pathname = path.endsWith('/api/chat') ? path : path.replace(/\/api$/, '') + '/api/chat'
  } else if (!path || /\/v\d+(?:beta)?$/i.test(path)) {
    a.pathname = (path || '/v1') + '/' + routes[protocol]
  } else if (
    !/\/(?:chat\/completions|responses|messages)$/.test(path) &&
    !path.includes('/deployments/')
  ) {
    // Explicit trailing slash denotes a custom base URL. Preserve
    // non-versioned full inference paths exactly as provided.
    a.pathname = basePath ? path + '/' + routes[protocol] : path
  } else a.pathname = path
  const list = new URL(a)
  const openCode = a.origin === 'https://opencode.ai' && a.pathname.startsWith('/inference/')
  if (openCode)
    list.pathname = '/inference/' + (a.pathname.startsWith('/inference/go/') ? 'go/' : '') + 'v1/models'
  else if (protocol === 'ollama') list.pathname = a.pathname.replace(/\/chat$/, '/tags')
  else
    list.pathname =
      a.pathname.replace(/\/?(?:chat\/completions|responses|messages)\/?$/, '').replace(/\/$/, '') +
      '/models'
  return { url: a.href, models: list.href }
}
export function resolveAI(input) {
  const device = input.protocol === 'device'
  if (device) {
    const stored = savedProfile()
    if (input.deviceId !== stored.id) throw Error('已保存的连接已变更，请重新选择')
    return { ...resolveAI(stored), pinned: true, deviceId: stored.id }
  }
  const pinned = input.protocol === 'server'
  const protocol = pinned ? process.env.AI_PROTOCOL || 'chat' : input.protocol
  const address = pinned ? process.env.AI_ENDPOINT : input.endpoint
  const key = pinned ? process.env.AI_KEY : input.key
  const model = pinned ? process.env.AI_MODEL : input.model
  if (!address) throw Error('请填写 API 地址')
  const parsed = new URL(address)
  if (!pinned && (parsed.search || parsed.hash || /sk[-_]/i.test(parsed.pathname)))
    throw Error('请勿在地址中包含密钥或查询参数')
  const { url, models } = apiUrls(address, protocol)
  const local = protocol === 'ollama' && /^http:\/\/(127\.0\.0\.1|localhost):11434\/api\/chat$/.test(url)
  return { pinned, protocol, key, model, url, models, direct: pinned || local }
}
export async function upstream(config, url, headers, signal, body) {
  if (config.direct) {
    const r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers,
      body,
      redirect: 'error',
      signal,
    })
    return {
      status: r.status,
      source: r.body,
      type: r.headers.get('content-type') || '',
      close: () => r.body?.cancel(),
    }
  }
  const r = await external(url, body, headers, 0, { signal })
  return {
    status: r.statusCode,
    source: r,
    type: r.headers['content-type'] || '',
    close: () => r.destroy(),
  }
}
let cached
export async function listModels(input, refresh = true) {
  const config = resolveAI(input)
  const { models, key, protocol, pinned } = config
  if (
    pinned &&
    !refresh &&
    cached?.url === models &&
    cached.deviceId === config.deviceId &&
    cached.expires > Date.now()
  )
    return cached.result
  const headers = { Accept: 'application/json' }
  if (protocol === 'messages') {
    headers['anthropic-version'] = '2023-06-01'
    if (key) headers['x-api-key'] = key
  } else if (key) headers.Authorization = 'Bearer ' + key
  const deadline = AbortSignal.timeout(14000)
  const url = new URL(models)
  const ids = new Set()
  let size = 0
  const seen = new Set()
  for (let page = 0; page < 20; page++) {
    const r = await upstream(config, url.href, headers, deadline)
    if (r.status !== 200) {
      await r.close()
      throw Error('获取模型失败（HTTP ' + r.status + '），请核对地址、密钥或手动填写模型')
    }
    if (!r.source) throw Error('模型列表为空')
    const chunks = []
    for await (const b of r.source) {
      if ((size += b.length) > 6_000_000) throw Error('模型列表过大，请手动填写模型')
      chunks.push(b)
    }
    const data = JSON.parse(Buffer.concat(chunks).toString())
    const rows = data.data || data.models || data
    if (!Array.isArray(rows)) throw Error('此接口未提供模型列表，可手动填写模型')
    for (const m of rows) {
      if (
        ['embedding', 'image', 'speech', 'video', 'audio', 'rerank', 'transcription'].includes(m?.type)
      )
        continue
      const id = typeof m === 'string' ? m : m?.id || m?.model || m?.name
      if (
        typeof id !== 'string' ||
        !/^[a-zA-Z0-9_./:@+-]{1,120}$/.test(id) ||
        id === key ||
        (key && key.length > 6 && id.includes(key))
      )
        continue
      ids.add(id)
    }
    if (data.has_more !== true) break
    const next = data.last_id || rows.at(-1)?.id
    if (typeof next !== 'string' || next.length > 160 || seen.has(next) || page === 19)
      throw Error('模型分页格式异常，请手动填写模型')
    // Follow only a cursor on the exact same URL, never a provider-supplied link.
    seen.add(next)
    url.searchParams.set(protocol === 'messages' ? 'after_id' : 'after', next)
  }
  const result = [...ids].sort()
  if (!result.length) throw Error('没有可用的对话模型，请手动填写')
  if (pinned) cached = { url: models, deviceId: config.deviceId, expires: Date.now() + 600000, result }
  return result
}
