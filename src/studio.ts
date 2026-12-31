import { worstText } from '../shared/factors.mjs'
import {
  describeStudy,
  answerWarnings,
  drawdownWarnings,
  multipleWarnings,
} from '../shared/interpret.mjs'
import { conflict, proofLabel } from '../shared/proof.mjs'
import { readStudy, partialStudy, type Study } from './studyData'
import { prepareResearch } from '../shared/research/context.mjs'
import { StudyChanged } from '../shared/research/snapshot.mjs'
import { useState, useRef } from 'react'
import { request, err, type AI, type Quotes, type Workspace } from './data'
import { buildContext } from './research/context'
import type { Dossier, Peer } from './research/types'
import { focusOf, mentions, requestText, identify, recentTurns } from '../shared/conversations.mjs'

export type Candidate = {
  pe?: number | null
  pb?: number | null
  peer?: Peer
  name: string
  symbol: string
  date?: string
  reason?: string
  dd?: number
  near?: { close: number; ma20: number; ma60: number; drawdown60: number }
  action?: string
  score?: number
  stability?: { top: number; ranks: Record<string, number> }
}
type Message = {
  exclusions?: Candidate[]
  worst?: string
  screened?: string
  warnings?: string[]
  candidates?: Candidate[]
  raw?: string
  attached?: boolean
  study?: Study
  dossier?: Dossier
  role: string
  text: string
  summary?: string
  error?: string
  elapsed?: number
  basis?: string
  label?: string
  model?: string
}
type Topic = { id: string; title: string; symbol?: string }
type Room = Topic & {
  messages: Message[]
  context?: string
  session?: string
  started?: number
  stage?: string
  last?: number
}
type Mode = 'quick' | 'deep' | 'local'
type Delta = { stage?: string; delta?: string; summary?: string; error?: string; done?: boolean }
function cancellable<T>(p: Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}
const general = { id: 'general', title: '综合研究' }
export const labelAI = (ai: AI, db?: Workspace) =>
  ai.protocol === 'device'
    ? ai.selection || db?.device?.model || '本机连接'
    : ai.protocol === 'server'
      ? ai.selection || db?.serverModel?.split(' · ').at(-1) || '默认模型'
      : ai.model || '本地摘要'
async function streamAnswer(body: object, signal: AbortSignal, send: (d: Delta) => void) {
  const r = await request('ai/stream', body, signal)
  if (!r.ok || !r.body) throw Error((await r.json().catch(() => null))?.error || '请检查模型连接')
  const reader = r.body.getReader()
  const decoder = new TextDecoder()
  let line = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw Error('回复意外中断，请重试')
      line += decoder.decode(value, { stream: true })
      const rows = line.split('\n')
      line = rows.pop()!
      for (const item of rows) {
        if (!item.trim()) continue
        const d: Delta = JSON.parse(item)
        if (d.error) throw Error(d.error)
        if (d.done) return
        send(d)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
export const topicFor = (symbol: string, name = ''): Topic => ({
  id: symbol,
  symbol,
  title: identify(symbol, name),
})
function sourceTopic(input: string) {
  const a = JSON.parse(input || '{}')
  if (a.lab?.focus === 'changes' && a.lab.changes?.row) {
    const comparison = a.lab.changes,
      row = comparison.row
    return {
      id: ['lab', 'changes', row.symbol, comparison.before, comparison.after, a.viewKey || ''].join(':'),
      title: '换榜 · ' + identify(row.symbol, row.name),
      symbol: row.symbol,
    }
  }
  if (a.lab)
    return {
      id:
        'lab:' +
        a.lab.rule +
        ':' +
        (a.lab.focus || 'overview') +
        ':' +
        (a.lab.period?.date || a.lab.asOf),
      title:
        (a.lab.focus === 'waiting' ? '入场对照' : a.lab.focus === 'forward' ? '前瞻检验' : '策略复核') +
        ' · ' +
        (a.lab.period?.date || a.lab.asOf),
    }
  const s = focusOf(a)
  if (s) return topicFor(s, a.dossier?.name || a.name || a.quote?.name || a.metrics?.name)
  if (a.event)
    return {
      id: 'event:' + JSON.stringify(a.event),
      title: a.event.title,
      symbol: a.event.evidence?.symbol,
    }
  if (a.pulse) return { id: 'macro', title: '宏观与行业' }
  if (a.candidates)
    return {
      id: [a.scope, a.period, a.order, ...a.candidates.map((v: { symbol: string }) => v.symbol)].join(
        '|',
      ),
      title: a.scope + ' · ' + a.period,
    }
  return general
}
export function useStudio(
  ai: AI,
  db: Workspace | undefined,
  q: Quotes,
  brief: string,
  page: string,
  localSummary: (q: string, data: string) => string,
) {
  const rooms = useRef<Map<string, Room>>(new Map([['general', { ...general, messages: [] }]]))
  const jobs = useRef(new Map<string, AbortController>())
  const [current, pick] = useState('general'),
    [sheet, show] = useState(false)
  const [mode, setMode] = useState<Mode>(() => {
    const saved = localStorage.getItem('studio-mode')
    return saved === 'local' || saved === 'deep' ? saved : 'quick'
  })
  const [, rerender] = useState(0)
  function refresh() {
    rerender((n) => n + 1)
  }
  function enter(topic: Topic) {
    const map = rooms.current
    const r = map.get(topic.id) || { ...topic, messages: [] }
    map.delete(r.id)
    map.set(r.id, r)
    pick(r.id)
    return r
  }
  function stop(id = current) {
    jobs.current.get(id)?.abort()
  }
  function clear(id = current) {
    stop(id)
    jobs.current.delete(id)
    const r = rooms.current.get(id)
    if (r) rooms.current.set(id, { id: r.id, symbol: r.symbol, title: r.title, messages: [] })
    refresh()
  }
  function reset() {
    jobs.current.forEach((ctrl) => ctrl.abort())
    jobs.current.clear()
    rooms.current = new Map([['general', { ...general, messages: [] }]])
    pick('general')
    show(false)
    refresh()
  }
  const room = rooms.current.get(current) || rooms.current.get('general')!
  async function send(
    message: string,
    topic: Topic = room,
    raw?: string,
    attach = true,
    fromPage = false,
  ) {
    if (!db || !message.trim()) return
    const codes = mentions(message, topic.symbol),
      code = codes[0]
    if (
      attach &&
      !raw &&
      codes.length === 1 &&
      !topic.symbol &&
      !(code === 'sh510300' && (topic.id.startsWith('lab:') || /策略验证|质量动量/.test(message)))
    )
      topic = topicFor(code)
    const r = enter(topic)
    if (jobs.current.has(r.id)) return
    if (
      fromPage &&
      r.messages.at(-2)?.text === message &&
      r.messages.at(-1)?.raw === raw &&
      !r.messages.at(-1)?.error &&
      Date.now() - (r.last || 0) < 120000
    ) {
      refresh()
      return
    }
    const ctrl = new AbortController()
    jobs.current.set(r.id, ctrl)
    const missingKey = ai.temporaryKey && !ai.key
    const model =
      mode !== 'local' &&
      !missingKey &&
      (ai.protocol === 'device' ? !!db.device?.id : ai.protocol === 'server' ? db.serverAI : !!ai.model)
    const history = attach && !raw ? recentTurns(r.messages) : []
    const output: Message = {
      attached: attach,
      raw,
      role: model ? 'assistant' : 'local',
      text: '',
      model: model ? labelAI(ai, db) : '本地摘要',
    }
    r.messages = [...r.messages.slice(-78), { role: 'user', text: message }, output]
    r.started = Date.now()
    r.stage = attach ? '正在读取研究资料' : '准备提问'
    refresh()
    try {
      if (attach && !raw && codes.length > 1)
        throw Error('检测到多个标的，请使用标的对比页，或一次选择一个标的研判。')
      if (attach && r.symbol && code && code !== r.symbol && !raw)
        throw Error('问题中的代码与当前标的不同，请先切换研究对象。')
      const base =
        (!message.includes('自选') && brief) ||
        JSON.stringify({
          quotes: db.watch
            .map((s) => q[s])
            .filter(Boolean)
            .slice(0, 16),
        })
      const keepComparison =
        r.id.startsWith('lab:changes:') &&
        r.context &&
        JSON.parse(r.context).lab?.focus === 'changes' &&
        !/建仓|入场|补仓|加仓|风险复核|财报核验|定点追踪/.test(message)
      const source = !attach
        ? ''
        : raw ||
          (keepComparison ? r.context : r.symbol ? JSON.stringify({ target: r.symbol }) : undefined)
      let content = await cancellable(
        buildContext(message, source, base, attach && !raw ? r.context || '' : ''),
        ctrl.signal,
      )
      ctrl.signal.throwIfAborted()
      const ev = JSON.parse(content || '{}'),
        d: Dossier | undefined = ev.dossier
      const subject = ev.lab?.focus === 'changes' ? ev.lab.changes?.row?.symbol : d?.symbol
      if (attach && r.symbol && subject !== r.symbol) throw Error('未能核对当前标的，已停止提交。')
      if (attach) r.context = content
      if (d) {
        if (r.symbol && !r.id.startsWith('event:')) r.title = identify(d.symbol, d.name)
        output.label = identify(d.symbol, d.name) + '　' + d.timing.label
        output.basis = [
          d.source + ' · ' + d.timing.date,
          ...d.timing.reasons,
          ...d.timing.checks.map((c) => (c.ok ? '满足' : '未满足') + ' · ' + c.name + '　' + c.detail),
          d.reports[0] ? '报告期 ' + d.reports[0].period + ' · 东方财富' : d.fund?.status,
        ]
          .filter(Boolean)
          .join('\n')
        r.stage = '正在核对原始资料与历史样本'
        refresh()
        output.dossier = d
        const initialStudy = await cancellable(
          readStudy(d).catch((error) => {
            if (error instanceof StudyChanged) throw error
            if (ev.customHurdle || ev.entryOptions?.assumptions)
              throw Error('估值资料未就绪，已停止提交。请稍后重试。')
            return partialStudy(d)
          }),
          ctrl.signal,
        )
        ctrl.signal.throwIfAborted()
        const { study, material } = prepareResearch(
          ev,
          initialStudy,
          message,
          db.pins || [],
          mode === 'deep' || /历史|复盘|回测|相似/.test(message),
        )
        if (study.entry) output.label = identify(d.symbol, d.name) + '　' + study.entry.label
        if (conflict(study)) output.label = identify(d.symbol, d.name) + '　先核对公告'
        if (study.proof) output.basis += '\n' + proofLabel(study.proof)
        if (study.partial) output.warnings = ['未能加载完整公告和历史核验，暂不判断入场条件。']
        output.study = study
        content = material
      } else if (ev.lab) {
        output.label =
          (ev.lab.changes?.row
            ? identify(ev.lab.changes.row.symbol, ev.lab.changes.row.name) + ' · 换榜'
            : ev.lab.forward?.id || (ev.lab.focus === 'waiting' && ev.lab.waiting?.id) || ev.lab.rule) +
          ' · ' +
          ev.lab.status
        output.basis = [ev.lab.forward?.design, ev.lab.design, ev.lab.limits].filter(Boolean).join('\n')
      } else if (ev.candidates) {
        output.label = (ev.scope || '候选池') + ' · ' + ev.candidates.length + ' 个标的'
        if (ev.screen) {
          output.screened = '筛选 ' + ev.screen.pool + ' 个 · 保留 ' + ev.screen.passed + ' 个'
          output.exclusions = ev.screen.examples
        }
        const stats = ev.rankTest?.priceOnly
        output.worst = stats?.offsets?.worstPeriod
          ? '合并查看各起点，' + worstText(stats.offsets.worstPeriod)
          : worstText(stats?.defaultWorst)
        output.candidates = ev.candidates.filter((c: Candidate) => c.symbol && c.name)
      } else if (ev.pulse) output.label = '宏观数据与行业表现'
      else if (ev.event) output.label = '提醒复核'
      else if (ev.quotes?.length) output.label = '自选行情 · ' + ev.quotes.length + ' 个标的'
      if (!model) {
        if (missingKey && mode !== 'local')
          output.warnings = [
            ...(output.warnings || []),
            '临时密钥已清除，本次仅显示本地摘要。可在系统设置重新填写。',
          ]
        const study = output.study
        output.text =
          study && d ? describeStudy(message, d, study, ev.tracking) : localSummary(message, content)
        return
      }
      if (!r.session) r.session = globalThis.crypto?.randomUUID?.()
      r.stage = '正在连接模型'
      refresh()
      const prompt = requestText(message, content, history, mode === 'quick')
      let last = 0
      await streamAnswer(
        { ...ai, mode, session: attach ? r.session : undefined, message: prompt },
        ctrl.signal,
        (delta) => {
          if (delta.stage) r.stage = delta.stage
          if (delta.delta) {
            output.text += delta.delta
            r.stage = '正在生成解读'
          }
          if (delta.summary) output.summary = (output.summary || '') + delta.summary
          if (Date.now() - last > 55 || delta.stage) {
            refresh()
            last = Date.now()
          }
        },
      )
      if (d)
        output.warnings = [
          ...(output.warnings || []),
          ...answerWarnings(output.text, d, output.study),
          ...multipleWarnings(output.text, [d]),
          ...drawdownWarnings(output.text, [
            { name: d.name, symbol: d.symbol, near: { drawdown60: d.timing.dd } },
          ]),
        ]
      else if (output.candidates)
        output.warnings = [
          ...multipleWarnings(output.text, output.candidates),
          ...drawdownWarnings(output.text, [...output.candidates, ...(output.exclusions || [])]),
        ]
    } catch (e) {
      output.error = ctrl.signal.aborted ? '已停止生成' : err(e)
    } finally {
      output.elapsed = (Date.now() - r.started) / 1000
      r.started = undefined
      r.stage = undefined
      r.last = Date.now()
      if (jobs.current.get(r.id) === ctrl) jobs.current.delete(r.id)
      refresh()
    }
  }
  function ask(message: string, raw?: string) {
    const data = raw || brief || undefined
    const topic = data ? sourceTopic(data) : general
    if (page !== 'ai') show(true)
    void send(message, topic, data, true, true)
  }
  return {
    room,
    rooms: [...rooms.current.values()].reverse(),
    general,
    open: sheet,
    show,
    ask,
    send,
    clear,
    stop,
    reset,
    enter,
    mode,
    changeMode: (value: Mode) => {
      setMode(value)
      localStorage.setItem('studio-mode', value)
    },
  }
}
export type Studio = ReturnType<typeof useStudio>
