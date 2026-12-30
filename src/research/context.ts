import { selectResearch, screenExplanation } from '../../shared/selection.mjs'
import { auditBrief, type Audit } from './audit'
import { sensitivity, drivers } from '../../shared/factors.mjs'
import { rank, universes } from '../../shared/rank.mjs'
import { focusOf, focusCode, screenIntent } from '../../shared/conversations.mjs'

import { api } from '../data'
import type { Dossier, Peer, Financial, PulseData, MacroPoint } from './types'
import { instrumentContext } from '../../shared/research/context.mjs'
export async function buildContext(
  message: string,
  raw: string | undefined,
  base: string,
  previous: string,
) {
  if (raw === '') return ''
  const explicit = JSON.parse(raw || '{}')
  const last = JSON.parse(previous || '{}')
  const code = focusCode(message)
  if (explicit.lab) return JSON.stringify({ lab: explicit.lab })
  if (
    !raw &&
    !last.dossier &&
    (!code || code === 'sh510300') &&
    (last.lab || /策略验证|质量动量|策略回放|扣.*成本.*(等权|策略)|QD-QVM-01/i.test(message))
  )
    return JSON.stringify({ lab: last.lab || (await api('lab/brief')) })
  let target =
    focusOf(explicit) ||
    explicit.event?.evidence?.symbol ||
    (!raw && code) ||
    (!raw && last.dossier?.symbol)
  const cyc = /康波|宏观|经济周期|PMI|通胀|通缩|周期情景/i.test(message)
  const { scope, theme, mode, requested, timing: screening, stock, domestic } = screenIntent(message)
  const technology = theme === '科技成长'
  if (
    !raw &&
    !target &&
    !cyc &&
    !requested &&
    /财报|建仓|补仓|现金流|估值|走势|股票|ROE|分析|风险/i.test(message)
  ) {
    const pool = await api<{ rows: { name: string; symbol: string }[] }>('discover/cn')
    const matching = pool.rows.filter((r) => r.name && message.includes(r.name))
    if (matching.length === 1) target = matching[0].symbol
  }
  const listQuery =
    !raw && !target && (requested || (/榜单/.test(message) && !JSON.parse(base).candidates))
  if (target || explicit.dossier) {
    const d: Dossier = explicit.dossier || (await api<Dossier>('research/' + encodeURIComponent(target)))
    const pulse = cyc
      ? await api<PulseData>('pulse')
          .then((p) => ({ ...p, economic: p.economic.map(({ values, ...m }) => m) }))
          .catch(() => undefined)
      : undefined
    return JSON.stringify(instrumentContext(target, d, explicit, last, pulse))
  }
  const tape = cyc || technology || explicit.pulse
  const pulse = tape
    ? explicit.pulse || (await api<PulseData>('pulse').catch(() => undefined))
    : undefined
  const minimal = pulse
    ? { ...pulse, economic: pulse.economic.map(({ values, ...m }: MacroPoint) => m) }
    : undefined
  if (listQuery) {
    type ScreenRow = {
      near?: { close: number; ma20: number; ma60: number; drawdown60: number }
      quoteDate?: string
      peer?: Peer
      purchase?: string
      reason?: string
      financeOK?: boolean
      name: string
      symbol: string
      fin?: Financial
      pe: number | null
      pb: number | null
      date: string
      action: string
      grades: number[]
      roi: number
      sharpe: number
      dd: number
      score: number
    }
    const data = await api<{
      rows: ScreenRow[]
      audit?: Audit
      total: number
      updated: number
      busy: boolean
      error?: string
    }>('discover/' + scope)
    const title = universes[scope as keyof typeof universes]
    const all: ScreenRow[] = rank(data.rows, 12, mode, stock, domestic)
    const book = sensitivity(all, scope)
    if (!data.updated || data.total === 0 || all.length < data.total * 0.7)
      throw Error(
        data.busy
          ? '正在扫描' + title + '。待本轮数据完整后点击重试。'
          : '当前有效样本不足，请检查榜单覆盖率。',
      )
    if (domestic && all.filter((r) => r.fin && !r.fin.stale).length < data.total * 0.7)
      throw Error('可核实财报的股票不足七成，本轮暂不比较。')
    const {
      picks,
      screen,
    }: { picks: ScreenRow[]; screen: ReturnType<typeof selectResearch>['screen'] } = selectResearch(
      all,
      { theme, domestic, stock, timing: screening },
      message,
    )
    if (!picks.length)
      throw Error(
        '在' +
          title +
          (theme ? ' · ' + theme : '') +
          '内暂无符合条件的标的。' +
          screenExplanation(screen),
      )
    return JSON.stringify({
      scope: title + (theme ? ' · ' + theme : '') + (screening ? ' · 择时观察' : ''),
      period: '近1年',
      order: mode + '模型' + (domestic ? ' · 行业轮选' : ''),
      screen,
      completed: !data.busy && !data.error,
      available: picks.length,
      universe: stock
        ? domestic
          ? '沪深 300 当期成分，限有效财报'
          : '固定港股或美股样本，未核对财报'
        : '天天基金同类近一年榜前 240 条去重后取前 60 只，存在预筛偏差，需单独核实申购和经理',
      pulse: minimal,
      rankTest: auditBrief(data.audit, mode),
      candidates: picks.slice(0, 6).map((row) => {
        const { name, symbol, fin, action, pe, pb, roi, sharpe, dd, score, date } = row
        const info = book.get(symbol)
        return {
          name,
          symbol,
          action,
          reason: row.reason,
          near: row.near,
          purchase: row.purchase,
          quoteDate: row.quoteDate,
          peer: row.peer,
          pe,
          pb,
          roi,
          sharpe,
          dd,
          score,
          date,
          sector: fin?.sector,
          report: fin?.period,
          roe: fin?.roe,
          profitYoY: fin?.growth,
          revenueYoY: fin?.revenueGrowth,
          adjustedCNY: fin?.adjusted,
          operatingCashCNY: fin?.operating,
          freeCashCNY: fin?.free,
          drivers: drivers(row, mode, scope),
          stability: { ranks: info?.ranks, top: info?.top, total: book.size },
        }
      }),
    })
  }
  if (!raw && cyc) {
    if (!minimal?.economic?.length) throw Error('宏观数据暂不可用，请稍后再试')
    return JSON.stringify({ pulse: minimal })
  }
  if (raw) return JSON.stringify({ ...explicit, pulse: minimal })
  if (!last.dossier && /这只|这个股|该股|这支|这家|这款|这一个|什么时候.*[建补加]仓/.test(message))
    throw Error('请先选择要研究的股票或基金，再发送问题。')
  if (
    previous &&
    !/榜单|自选/.test(message) &&
    (last.dossier || last.candidates || last.pulse || last.event)
  )
    return previous
  return base
}
