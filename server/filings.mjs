import { agentHeaders, memo } from './network.mjs'

const origin = 'https://www.cninfo.com.cn/'
const years = {
  '03-31': ['category_yjdbg_szsh', '(?:第?一|1)季(?:度)?报告'],
  '06-30': ['category_bndbg_szsh', '半年度报告'],
  '09-30': ['category_sjdbg_szsh', '(?:第?三|3)季(?:度)?报告'],
  '12-31': ['category_ndbg_szsh', '年度报告'],
}
const publicURL = /^finalpage\/(\d{4}-\d{2}-\d{2})\/\d+\.pdf$/i
async function post(endpoint, data, signal) {
  const r = await fetch(origin + endpoint, {
    method: 'POST',
    headers: { ...agentHeaders, Referer: origin },
    body: new URLSearchParams(data),
    redirect: 'error',
    signal,
  })
  if (!r.ok) throw Error('暂无法连接巨潮资讯')
  return r.json()
}
export function matchReport(items, code, period, today) {
  const pattern = years[period.slice(5)]?.[1]
  if (!pattern || !Array.isArray(items)) return null
  const re = new RegExp(period.slice(0, 4) + '年' + pattern)
  for (const a of items) {
    const title = (a.announcementTitle || '').replace(/<[^>]+>|\s/g, '')
    const date = a.adjunctUrl?.match(publicURL)?.[1]
    if (
      !date ||
      date > today ||
      date < period ||
      a.secCode !== code ||
      !re.test(title) ||
      /摘要|说明|提示|审议|意见|英文|取消|更正公告|问询|关于|[HＢB]股|境外|海外|港交所|公告书/.test(
        title,
      )
    )
      continue
    return { url: 'https://static.cninfo.com.cn/' + a.adjunctUrl, title, date }
  }
  return null
}
const number = /-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}/g
function amounts(t) {
  return [...t.matchAll(number)].map((m) => Number(m[0].replaceAll(',', '')))
}
const scales = { 亿元: 100000000, 百万元: 1000000, 万元: 10000, 千元: 1000, 元: 1 }
function tablePair(text, quarter) {
  const clean = text
    .replace(/[−－]/g, '-')
    .split('|')
    .map((x) => x.replace(/\s/g, ''))
    .filter(Boolean)
  const numeric = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/
  const tableUnit = clean.join('').match(/单位[：:](?:人民币)?(千元|万元|百万元|元)/)?.[1]
  const result = {}
  let label = ''
  for (let i = 0; i < clean.length; i++) {
    const value = clean[i]
    if (!numeric.test(value)) {
      label = (label + value).slice(-90)
      continue
    }
    const row = label.match(
      /归属于上市公司股东的(扣除非经常性损益的)?净利润(?:[（(](千元|万元|元)[）)])?$/,
    )
    label = ''
    if (!row || !(row[2] || tableUnit)) continue
    const pos = quarter === '09-30' ? i + 2 : i
    if (!numeric.test(clean[pos]) || !/^[-+]?\d+(?:\.\d+)?%?$|不适用|^[-—]+$/.test(clean[pos + 1]))
      continue
    if (pos !== i && !/^[-+]?\d+(?:\.\d+)?%?$|不适用|^[-—]+$/.test(clean[i + 1])) continue
    const k = row[1] ? 'adjusted' : 'profit'
    result[k] = Number((Number(clean[pos].replaceAll(',', '')) * scales[row[2] || tableUnit]).toFixed(2))
  }
  return Number.isFinite(result.adjusted) && Number.isFinite(result.profit) ? result : null
}
export function reconcile(pages, code, report) {
  const texts = pages.map((s) => s.replace(/[\s|]/g, '').replace(/[−－]/g, '-'))
  if (!texts.slice(0, 3).some((t) => new RegExp('(?:证券|股票)代码[：:]?' + code).test(t))) return null
  if (!Number.isFinite(report.profit) || !Number.isFinite(report.adjusted)) return null
  const rows = pages.map((t) => tablePair(t, report.period.slice(5)))
  const profitPage = rows.findIndex(Boolean)
  if (profitPage < 0) return null
  const source = rows[profitPage]
  const match = { profitPage: profitPage + 1 }
  const mismatches = ['profit', 'adjusted'].filter((k) => Math.abs(source[k] - report[k]) >= 0.005)
  if (mismatches.length)
    return {
      ...match,
      discrepancies: mismatches.map((k) => ({ field: k, filing: source[k], feed: report[k] })),
    }
  const gap = report.profit - report.adjusted
  const extraPage = texts.findIndex(
    (t) =>
      t.includes('非经常性损益') &&
      /单位[：:]元/.test(t) &&
      t.includes('合计') &&
      amounts(t.substring(t.indexOf('合计'), t.indexOf('合计') + 60)).some(
        (v) => Math.abs(v - gap) < 0.005,
      ),
  )
  if (extraPage < 0) return match
  match.totalPage = extraPage + 1
  // Only accept the cumulative column of an unambiguous Q1 or Q3 table in yuan.
  const quarter = report.period.slice(5)
  const t = texts[extraPage]
  if (!['03-31', '09-30'].includes(quarter) || !t.includes('非经常性损益项目') || !/单位[：:]元/.test(t))
    return match
  const row = t.match(/债务重组损益([-\d,.]+)/)?.[1]
  if (row) {
    const items = amounts(row)
    if (items.length === (quarter === '09-30' ? 2 : 1) && row.replace(number, '') === '')
      match.debtRestructuring = items.at(-1)
  }
  return match
}
async function verifyFile(url, code, report, signal) {
  const response = await fetch(url, { headers: agentHeaders, redirect: 'error', signal })
  if (!response.ok || !response.body) return null
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 6 * 1024 * 1024) return null
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  if (bytes.subarray(0, 5).toString() !== '%PDF-') return null
  const { getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  })
  try {
    const pages = []
    for (let i = 1; i <= Math.min(pdf.numPages, 12); i++) {
      signal.throwIfAborted()
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      pages.push(content.items.map((v) => v.str).join('|'))
      page.cleanup()
      if (i >= 3 && reconcile(pages, code, report)?.totalPage) break
    }
    return reconcile(pages, code, report)
  } finally {
    await pdf.loadingTask.destroy()
  }
}
export async function filing(symbol, report) {
  if (!report || !/^(sh|sz|bj)\d{6}$/.test(symbol) || !years[report.period.slice(5)]) return null
  const code = symbol.slice(2)
  const key = ['filing', symbol, report.period, report.notice, report.profit, report.adjusted].join(':')
  return memo(key, 6 * 3600000, async () => {
    const signal = AbortSignal.timeout(6500)
    const list = await post('new/information/topSearch/query', { keyWord: code, maxNum: 10 }, signal)
    const org = list.find((item) => item.code === code)?.orgId
    if (!org) return null
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
    const response = await post(
      'new/hisAnnouncement/query',
      {
        stock: code + ',' + org,
        tabName: 'fulltext',
        column: { sh: 'sse', sz: 'szse', bj: 'bj' }[symbol.slice(0, 2)],
        category: years[report.period.slice(5)][0] + ';',
        pageNum: '1',
        pageSize: '18',
        seDate: report.period + '~' + today,
        isHLtitle: 'true',
      },
      signal,
    )
    const doc = matchReport(response.announcements, code, report.period, today)
    if (!doc) return null
    const check = await verifyFile(doc.url, code, report, signal).catch(() => null)
    return { ...doc, check }
  })
}
