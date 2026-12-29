import https from 'node:https'
import { lookup } from 'node:dns/promises'
import ipaddr from 'ipaddr.js'

export const agentHeaders = { 'User-Agent': 'Mozilla/5.0 QuantDeck/0.5', Accept: '*/*' }
export async function get(url, encoding = 'utf-8') {
  const r = await fetch(url, {
    headers: agentHeaders,
    signal: AbortSignal.timeout(11000),
    redirect: 'error',
  })
  if (!r.ok) throw Error('上游数据服务返回 ' + r.status)
  return new TextDecoder(encoding).decode(await r.arrayBuffer())
}
export const json = async (url) => JSON.parse(await get(url))
export function publicUrl(value) {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hostname.includes(':') ||
    url.hostname.endsWith('.local') ||
    url.hostname === 'localhost'
  )
    throw Error('请输入公开的 HTTPS 地址，端口为 443')
  if (ipaddr.isValid(url.hostname) && ipaddr.process(url.hostname).range() !== 'unicast')
    throw Error('不允许内网地址')
  return url
}
// Resolve once and pin the public address so a change in DNS cannot redirect to local services.
export async function external(value, body, headers = {}, hops = 0, ai = null) {
  const url = publicUrl(value)
  const addrs = await lookup(url.hostname, { all: true })
  const addr = addrs.find((a) => a.family === 4 && ipaddr.process(a.address).range() === 'unicast')
  if (!addr) throw Error('域名没有可用的公网 IPv4 地址')
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        headers: { ...agentHeaders, ...headers },
        method: body ? 'POST' : 'GET',
        family: 4,
        agent: false,
        lookup: (_, opts, cb) => (opts.all ? cb(null, [addr]) : cb(null, addr.address, 4)),
        signal: ai?.signal || AbortSignal.timeout(body ? 65000 : 11000),
      },
      (res) => {
        if (ai) {
          resolve(res)
          return
        }
        if (
          !body &&
          hops < 3 &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location
        ) {
          res.resume()
          try {
            resolve(external(new URL(res.headers.location, url).href, undefined, {}, hops + 1))
          } catch (e) {
            reject(e)
          }
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          reject(Error('远端返回 HTTP ' + res.statusCode + '，请检查网址与认证信息'))
          return
        }
        let size = 0
        const chunks = []
        res.on('data', (chunk) => {
          size += chunk.length
          if (size > 3000000) {
            res.destroy(Error('远端响应过大'))
            return
          }
          chunks.push(chunk)
        })
        res.on('error', reject)
        res.on('end', () => resolve(Buffer.concat(chunks).toString()))
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}
const cache = new Map()
export function memo(key, ttl, fn) {
  const item = cache.get(key)
  if (item && item.expiry > Date.now()) return item.data
  const data = Promise.resolve()
    .then(fn)
    .catch((e) => {
      cache.delete(key)
      throw e
    })
  if (cache.size >= 400) cache.delete(cache.keys().next().value)
  cache.set(key, { expiry: Date.now() + ttl, data })
  return data
}
