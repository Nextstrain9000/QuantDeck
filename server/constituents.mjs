import { read, utils } from '@e965/xlsx'
import { agentHeaders } from './network.mjs'

export const indexUrl =
  'https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000300cons.xls'

export function parseConstituents(buffer, now = Date.now()) {
  const sheet = read(buffer, {
    type: 'buffer',
    sheets: 0,
    sheetRows: 304,
    cellHTML: false,
    cellFormula: false,
  })
  const [header, ...rows] = utils.sheet_to_json(sheet.Sheets[sheet.SheetNames[0]], {
    header: 1,
    raw: false,
  })
  if (!header?.[4]?.includes('Constituent Code') || rows.length !== 300)
    throw Error('中证指数成分表结构变化')
  const day = rows[0][0]
  if (!/^\d{8}$/.test(day)) throw Error('成分表日期格式未知')
  const date = day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6)
  const lag = now - Date.parse(date + 'T00:00:00+08:00')
  if (!Number.isFinite(lag) || lag < 0 || lag > 15 * 86400000) throw Error('成分表超出有效期')
  const symbols = rows.map((row) => {
    const market = { 上海证券交易所: 'sh', 深圳证券交易所: 'sz' }[row[7]]
    if (!market || row[0] !== day || row[1] !== '000300' || !/^\d{6}$/.test(row[4]))
      throw Error('中证指数成分行无效')
    return market + row[4]
  })
  if (new Set(symbols).size !== 300) throw Error('中证指数成分重复')
  return { symbols, date }
}

export async function constituents() {
  const r = await fetch(indexUrl, {
    headers: agentHeaders,
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  if (!r.ok) throw Error('中证指数文件不可用')
  const data = []
  let size = 0
  for await (const chunk of r.body) {
    size += chunk.length
    if (size > 1500000) throw Error('成分表文件异常')
    data.push(chunk)
  }
  return parseConstituents(Buffer.concat(data))
}
