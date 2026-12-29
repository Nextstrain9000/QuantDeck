import { createHash, randomUUID } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import { existsSync, readFileSync, mkdirSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { agentHeaders } from '../network.mjs'
export const fingerprint = (data) =>
  createHash('sha256')
    .update(typeof data === 'string' ? data : JSON.stringify(data))
    .digest('hex')
export const labDir = () => join(process.env.DATA_DIR || 'data', 'lab-v1')
export const validDigest = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const fileKey = (s) => {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(s) || s.startsWith('.')) throw Error('资料编号无效')
  return s
}
export function atomic(dir, name, content) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const dest = join(dir, fileKey(name)),
    tmp = dest + '.' + randomUUID() + '.part'
  try {
    writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' })
    renameSync(tmp, dest)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
}
export function readObject(filename) {
  const buf = readFileSync(filename)
  return JSON.parse(
    filename.endsWith('.gz') ? gunzipSync(buf, { maxOutputLength: 128 * 1024 * 1024 }) : buf,
  )
}
export function createArchive(dir = labDir(), frozen = null) {
  const objects = join(dir, 'objects'),
    refs = join(dir, 'refs')
  const used = {}
  function read(digest) {
    if (!validDigest(digest)) throw Error('原始资料摘要无效')
    const value = readObject(join(objects, digest + '.json.gz'))
    if (fingerprint(value) !== digest) throw Error('研究资料校验失败')
    return value
  }
  function previous(key) {
    try {
      const ref = readObject(join(refs, fileKey(key) + '.json'))
      return { ref, value: read(ref.hash) }
    } catch {
      return null
    }
  }
  function publish(key, date, value) {
    const hash = fingerprint(value)
    const name = hash + '.json.gz'
    let good = false
    if (existsSync(join(objects, name))) {
      try {
        read(hash)
        good = true
      } catch {}
    }
    if (!good) atomic(objects, name, gzipSync(JSON.stringify(value), { level: 4 }))
    const ref = { date, hash, seen: new Date().toISOString() }
    used[key] = ref
    atomic(refs, fileKey(key) + '.json', JSON.stringify(ref))
    return value
  }
  async function use(key, date, get) {
    if (frozen) {
      const ref = frozen[key]
      if (!ref) throw Error('缺少归档 ' + key)
      used[key] = ref
      return read(ref.hash)
    }
    const old = previous(key)
    if (old?.ref.date === date) {
      used[key] = old.ref
      return old.value
    }
    const value = await get(old)
    return publish(key, date, value)
  }
  return { use, previous, publish, read, used }
}

const blocked = new Map()
export async function fetchSource(
  url,
  { text = false, signal, timeout = 18000, limit = 3_000_000 } = {},
) {
  const host = new URL(url).hostname
  for (let i = 0; i < 3; i++) {
    signal?.throwIfAborted()
    if ((blocked.get(host) || 0) > Date.now()) throw Error(host + ' 暂停请求，请稍后重试')
    try {
      const deadline = AbortSignal.timeout(timeout)
      const response = await fetch(url, {
        redirect: 'error',
        headers: agentHeaders,
        signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
      })
      if (!response.ok) {
        if ([403, 429].includes(response.status))
          blocked.set(
            host,
            Date.now() + Math.max(120, Number(response.headers.get('Retry-After')) || 0) * 1000,
          )
        await response.body?.cancel()
        throw Error('数据源 ' + host + ' 返回 ' + response.status)
      }
      let n = 0
      const chunks = []
      for await (const b of response.body) {
        n += b.length
        if (n > limit) throw Error('数据量异常')
        chunks.push(b)
      }
      const raw = Buffer.concat(chunks).toString('utf8')
      return text ? raw : JSON.parse(raw)
    } catch (e) {
      if (i === 2 || blocked.get(host) > Date.now() || signal?.aborted) throw e
      await pause(700 * (i + 1), undefined, { signal })
    }
  }
}
export async function eachLimit(items, limit, handler, signal) {
  let idx = 0,
    failed = false
  const work = async () => {
    while (!failed && idx < items.length) {
      signal?.throwIfAborted()
      const i = idx++
      try {
        await handler(items[i], i)
      } catch (e) {
        failed = true
        throw e
      }
    }
  }
  const results = await Promise.allSettled(Array.from({ length: limit }, work))
  const err = results.find((x) => x.status === 'rejected')
  if (err) throw err.reason
}
