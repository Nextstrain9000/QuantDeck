import { XMLParser } from 'fast-xml-parser'
import { external, memo } from './network.mjs'
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '_',
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
})
function plain(v) {
  return String(v?.['#text'] ?? v ?? '')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
export function parseFeed(xml, source) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('不支持该订阅格式')
  const root = parser.parse(xml)
  const entries = root.rss?.channel?.item || root.feed?.entry || []
  const items = [entries]
    .flat()
    .slice(0, 60)
    .map((item) => {
      const link = [item.link].flat().find((v) => !v?._rel || v?._rel === 'alternate')
      return {
        source,
        title: plain(item.title).slice(0, 230),
        url: plain(link?._href ?? link),
        time: Date.parse(item.pubDate || item.published || item.updated || '') || 0,
        intro: plain(item.description || item.summary).slice(0, 170),
      }
    })
    .filter((it) => it.title && /^https?:\/\//i.test(it.url))
  if (!items.length) throw Error('未识别到 RSS / Atom 文章')
  return items
}
export async function news(feeds) {
  const list = feeds.filter((f) => f.enabled)
  const res = await Promise.allSettled(
    list.map((f) =>
      memo('rss' + f.url + f.name, 300000, async () => parseFeed(await external(f.url), f.name)),
    ),
  )
  const items = res
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .sort((a, b) => b.time - a.time)
  return {
    items: [...new Map(items.map((i) => [i.url, i])).values()],
    failed: res.flatMap((r, i) => {
      if (r.status === 'fulfilled') return []
      const e = r.reason
      return [
        list[i].name +
          '（' +
          (e.code || e.name === 'TimeoutError' ? '连接失败或超时' : e.message.slice(0, 60)) +
          '）',
      ]
    }),
  }
}
