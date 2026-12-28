export function importedAI(value) {
  const raw = value
    .trim()
    .replace(/^\[https?:\/\/[^\]]+\]\((https?:\/\/[^)]+)\)/i, '$1 ')
    .replace(
      /^(https:\/\/[^\s?#]+?\/(?:v\d+|chat\/completions|messages|responses))((?:[a-z]{1,10}_)?sk[-_][a-z0-9_-]{8,})$/i,
      '$1 $2',
    )
  if (!raw || raw.length > 12000) throw Error('请输入不超过 12 KB 的单个连接配置')
  const clean = (s) => s.replace(/^['"]|['"]$/g, '').trim()
  let obj = Object.create(null)
  if (raw[0] === '{') {
    try {
      obj = JSON.parse(raw)
    } catch {
      throw Error('配置 JSON 格式有误')
    }
  } else {
    for (const line of raw.split(/\r?\n/)) {
      const m = line.trim().match(/^(?:export\s+)?([\w-]+)\s*[=:]\s*(.+)$/i)
      if (/^https?:\/\//i.test(line.trim())) {
        const parts = line.trim().split(/\s+/)
        obj.url = parts[0]
        if (parts.length === 2) obj.key = parts[1]
      } else if (m) obj[m[1]] = clean(m[2])
      else if (/^[\w.-]{8,}$/.test(line.trim())) obj.key = line.trim()
    }
  }
  const data = Object.fromEntries(
    Object.entries(obj)
      .filter(([, v]) => typeof v === 'string')
      .map(([k, v]) => [k.toLowerCase().replace(/[-_]/g, ''), v.trim()]),
  )
  const endpoint =
    data.aiendpoint ||
    data.openaiapibase ||
    data.openaibaseurl ||
    data.baseurl ||
    data.endpoint ||
    data.url
  const key = data.aikey || data.openaiapikey || data.apikey || data.key || ''
  const model = data.aimodel || data.openaimodel || data.model || ''
  const protocol =
    { openai: 'chat', anthropic: 'messages' }[data.aiprotocol || data.protocol] ||
    data.aiprotocol ||
    data.protocol ||
    (/\/responses\/?$/.test(endpoint)
      ? 'responses'
      : /\/messages\/?$/.test(endpoint)
        ? 'messages'
        : /11434/.test(endpoint)
          ? 'ollama'
          : 'chat')
  let parsed
  try {
    parsed = new URL(endpoint)
  } catch {
    throw Error('未找到有效的 API 地址')
  }
  if (!['chat', 'responses', 'messages', 'ollama'].includes(protocol)) throw Error('不支持该连接协议')
  let path
  try {
    path = decodeURIComponent(parsed.pathname)
  } catch {
    throw Error('API 地址编码有误')
  }
  if (
    endpoint.length > 500 ||
    /\s/.test(endpoint) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    /sk[-_]/i.test(path) ||
    !(
      parsed.protocol === 'https:' ||
      (protocol === 'ollama' && /^http:\/\/(localhost|127\.0\.0\.1):11434$/.test(parsed.origin))
    )
  )
    throw Error('请使用不含密钥和查询参数的 HTTPS 地址，或本机 Ollama 地址')
  if (
    key.length > 1024 ||
    (key && endpoint.includes(key)) ||
    (key.length > 6 && model.includes(key)) ||
    /\s/.test(key) ||
    model.length > 120 ||
    (model && model === key)
  )
    throw Error('请核对密钥或模型名称')
  return { protocol, endpoint, model, key }
}
