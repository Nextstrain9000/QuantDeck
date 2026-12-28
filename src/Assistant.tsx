import { relativeMultiple } from '../shared/interpret.mjs'
import { Evidence } from './Evidence'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  Copy,
  Expand,
  History,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
  ChartNoAxesCombined,
  ClipboardList,
  Scale,
  FileSearch,
  Check,
} from 'lucide-react'
import { namedInstrument } from '../shared/conversations.mjs'
import { norm, ticker } from '../shared/symbol.mjs'
import { api, err, fmt, pct } from './data'
import { useApp, Button, Icon } from './ui'
import { labelAI, topicFor, type Candidate } from './studio'
import { SmartButton } from './Insights'
type Hit = { symbol: string; name: string }

export function ReadingSheet() {
  const { studio, setPage } = useApp()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label="当前页面解读"
      className="readingSheet"
      ref={dialog}
      onCancel={() => studio.show(false)}
      onClick={(e) => {
        if (e.target === dialog.current) studio.show(false)
      }}
    >
      <div className="readingFrame">
        <header>
          <b>
            <Sparkles size={17} /> AI 解读
          </b>
          <span />
          <Icon label="展开为完整对话" onClick={() => setPage('ai')}>
            <Expand />
          </Icon>
          <Icon label="返回原页面" onClick={() => studio.show(false)}>
            <X />
          </Icon>
        </header>
        <Assistant side />
      </div>
    </dialog>
  )
}
function Progress({ start, stage }: { start: number; stage?: string }) {
  const [now, time] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => time(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="liveStep" role="status">
      <i />
      {stage}
      <small>{Math.max(0, Math.floor((now - start) / 1000))} 秒</small>
    </div>
  )
}
function ResponseText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n+/).map((row, i) => {
        const parts = row.replace(/^#{1,5}\s+/, '').split(/(\*\*[^*]+\*\*)/g)
        return row.trim() ? (
          <p key={i} className={/^#{1,5}\s/.test(row) ? 'answerTitle' : undefined}>
            {parts.map((v, j) => (j % 2 ? <strong key={j}>{v.slice(2, -2)}</strong> : v))}
          </p>
        ) : null
      })}
    </>
  )
}
function CopyText({ text }: { text: string }) {
  const [copied, set] = useState(false)
  const { toast } = useApp()
  return (
    <Icon
      label={copied ? '已复制' : '复制回答'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set(true)
          setTimeout(() => set(false), 1500)
        } catch {
          toast('请选中正文后手动复制')
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Icon>
  )
}
function ScreenProof({
  rows,
  rejected,
  screened,
  worst,
}: {
  rows: Candidate[]
  rejected?: Candidate[]
  screened?: string
  worst?: string
}) {
  const present = [...rows, ...(rejected || [])].filter((x) => x.near)
  if (!present.length && !worst) return null
  return (
    <details className="evidence candidateProof">
      <summary>
        {screened || '观察状态与价格'}
        <span>
          核对数据 <ChevronDown size={14} />
        </span>
      </summary>
      {!!present.length && (
        <>
          <p>
            当前回撤按最近 60 日最高收盘值计算。区间最大回撤看整段历史中从高到低的最深跌幅。风险门槛为
            15%。
          </p>
          <div className="windowScroll">
            <table>
              <thead>
                <tr>
                  {[
                    '标的',
                    '当前回撤',
                    '区间最大回撤',
                    '收盘或收益指数',
                    '20 日线',
                    '60 日线',
                    '日期',
                    '同行估值对照',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {present.map((r) => (
                  <tr key={r.symbol}>
                    <td>
                      {r.name}
                      {rejected?.includes(r) ? ' · 排除' : ''}
                    </td>
                    <td>{pct(r.near!.drawdown60)}</td>
                    <td>{pct(r.dd)}</td>
                    <td>{fmt(r.near!.close, 4)}</td>
                    <td>{fmt(r.near!.ma20, 4)}</td>
                    <td>{fmt(r.near!.ma60, 4)}</td>
                    <td>{r.date}</td>
                    <td>{relativeMultiple(r)?.statement || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rejected?.map((x) => (
            <p key={x.symbol}>
              排除 · {x.name} {x.reason}
            </p>
          ))}
        </>
      )}
      {worst && <p>价格检验 · {worst} 仅含价格因素和当前成分。</p>}
    </details>
  )
}
const cards = [
  ['寻找科技股机会', '比较行业成长与估值', ChartNoAxesCombined],
  ['筛选建仓和补仓观察', '核对条件与失效风险', ClipboardList],
  ['康波与宏观周期', '核实行业与经济数据', Scale],
  ['比较榜单前三名', '拆解收益与回撤差异', FileSearch],
] as const
const single = [
  ['什么时候值得建仓或补仓？', '当前条件、差距和失效风险', ClipboardList],
  ['历史上类似走势后来怎样？', '对照同期基准和下行区间', ChartNoAxesCombined],
  ['有哪些反对这项判断的证据？', '检查最容易忽略的风险', Scale],
  ['哪些数据值得继续跟踪？', '下一项关键变化', FileSearch],
] as const
export function Assistant({ side = false }: { side?: boolean }) {
  const { studio, db, ai, setPage, inspect } = useApp()
  const { room, rooms, clear, send, enter, mode, changeMode, stop } = studio
  const [draft, setDraft] = useState(''),
    [kind, choose] = useState('股票'),
    [input, type] = useState(''),
    [matches, found] = useState<Hit[]>([]),
    [notice, report] = useState(''),
    [looking, wait] = useState(false)
  const [attach, include] = useState(true),
    [away, setAway] = useState(false),
    follow = useRef(true)
  const feed = useRef<HTMLDivElement>(null),
    editor = useRef<HTMLTextAreaElement>(null)
  const busy = !!room.started
  const token = useRef(0)
  const field = input.trim()
  function change(v: string) {
    token.current++
    type(v)
    found([])
    report('')
    wait(false)
  }
  function switchRoom(id: string) {
    const target = rooms.find((r) => r.id === id)
    if (target) enter(target)
    change('')
    setDraft('')
    include(true)
  }
  function select(hit: Hit) {
    change('')
    enter(topicFor(hit.symbol, hit.name))
    include(true)
    // Warm only public data for a confirmed pick while the user types.
    // The research endpoint shares the pending request and its result.
    void api('study/' + encodeURIComponent(hit.symbol)).catch(() => {})
    editor.current?.focus()
  }
  async function find(text: string) {
    const fund = kind === '基金'
    const symbol = fund ? (/^\d{6}$/.test(text) ? 'f' + text : '') : norm(text)
    if (symbol && fund === symbol.startsWith('f')) return [{ symbol, name: '' }]
    return api<Hit[]>('search?q=' + encodeURIComponent(text) + (fund ? '&type=fund' : ''))
  }
  useEffect(() => {
    if (!field) return
    const seq = token.current
    const timer = setTimeout(async () => {
      try {
        const result = await find(field)
        if (seq === token.current && result[0]?.name) found(result.slice(0, 5))
      } catch {
        /* Submit reports lookup errors. */
      }
    }, 260)
    return () => clearTimeout(timer)
  }, [field, kind])
  useEffect(
    () => () => {
      token.current++
    },
    [],
  )
  function scroll() {
    follow.current = true
    setAway(false)
    const el = feed.current
    if (el) el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(() => {
    scroll()
  }, [room.id, room.messages.length])
  const last = room.messages.at(-1)
  useLayoutEffect(() => {
    if (follow.current) scroll()
  }, [last?.text, last?.basis, room.stage, busy, last?.error])
  async function submit(text: string, quick = false) {
    if (!text.trim() || looking || busy) return
    let topic = room
    const version = ++token.current
    const name = !field && !room.symbol && attach && !quick ? namedInstrument(text) : ''
    if (name) {
      wait(true)
      try {
        const hits = await api<Hit[]>(
          'search?q=' + encodeURIComponent(name) + (text.includes('基金') ? '&type=fund' : ''),
        )
        if (version !== token.current) return
        const exact = hits.filter((h) => h.name.replace(/^\*?ST/i, '') === name || h.name === name)
        if (exact.length === 1) topic = { ...topicFor(exact[0].symbol, exact[0].name), messages: [] }
        else if (exact.length > 1 || (hits.length && /这只|这支|这个股|什么时候|何时/.test(text))) {
          report('有多个相近标的，请先确认名称或代码。')
          found(hits.slice(0, 5))
          return
        }
      } catch {
        /* The main request below handles missing context. */
      } finally {
        if (version === token.current) wait(false)
      }
    }
    if (field) {
      wait(true)
      try {
        const options = await find(field)
        if (version !== token.current) return
        const item =
          options.find((o) => o.name === field) || (options.length === 1 ? options[0] : undefined)
        if (!item) {
          report(options.length ? '请选择具体标的，或填写完整代码。' : '未找到该标的，已保留问题。')
          found(options.slice(0, 5))
          return
        }
        topic = { ...topicFor(item.symbol, item.name), messages: [] }
        change('')
        include(true)
      } catch (e) {
        if (version === token.current) report(err(e))
        return
      } finally {
        if (version === token.current) wait(false)
      }
    }
    setDraft('')
    scroll()
    void send(text.trim(), topic, undefined, quick || !!field || attach)
  }
  const recent = rooms.filter((r) => r.id !== 'general')
  const asset = !!(room.symbol || field)
  const askNow = () =>
    submit(draft.trim() || '结合当前资料研判，列出支持与反对证据，复核建仓、补仓条件和风险。', true)
  const model = mode === 'local' ? '本地摘要' : labelAI(ai, db)
  return (
    <section className={'studio' + (side ? ' sideStudio' : '')} aria-label="投研对话">
      <div className="studyTop">
        <div className="studyGroup">
          <label className="topicMenu" title={room.title}>
            <History size={16} />
            <strong>{room.title}</strong>
            <ChevronDown size={14} />
            <select
              aria-label="切换研究会话"
              value={room.id}
              onChange={(e) => switchRoom(e.target.value)}
            >
              <option value="general">综合研究</option>
              {recent.map((r) => (
                <option value={r.id} key={r.id}>
                  {r.title}
                  {r.started ? ' · 生成中' : ''}
                </option>
              ))}
            </select>
          </label>
          {room.id !== 'general' && (
            <Icon label="回到综合研究" onClick={() => switchRoom('general')}>
              <X />
            </Icon>
          )}
        </div>
        <div className="studyOptions">
          <button className="modelTag" title="配置模型" onClick={() => setPage('settings')}>
            <Settings2 size={15} />
            <span>{model}</span>
          </button>
          <Icon label="清空当前对话" disabled={busy || !room.messages.length} onClick={() => clear()}>
            <Trash2 />
          </Icon>
        </div>
      </div>
      {!side && (
        <div className="pickZone">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              askNow()
            }}
            className="pickForm"
          >
            <div className="focusInput">
              <select
                aria-label="研究类型"
                value={kind}
                onChange={(e) => {
                  choose(e.target.value)
                  change('')
                }}
              >
                <option>股票</option>
                <option>基金</option>
              </select>
              <Search size={16} />
              <input
                aria-label="研究代码"
                value={input}
                autoComplete="off"
                onChange={(e) => change(e.target.value)}
                maxLength={28}
                placeholder={room.symbol ? '切换名称或代码' : '输入名称或代码，选定研究对象'}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') change('')
                }}
              />
              {field && (
                <Icon label="取消搜索" type="button" onClick={() => change('')}>
                  <X />
                </Icon>
              )}
            </div>
            <Button className="primary" disabled={busy || looking || !asset}>
              {looking ? '查找中' : '研判'}
            </Button>
          </form>
          {!!matches.length && (
            <div className="hitList">
              {matches.map((hit) => (
                <button key={hit.symbol} type="button" onClick={() => select(hit)}>
                  <span>{hit.name}</span>
                  <small>{ticker(hit.symbol)}</small>
                </button>
              ))}
            </div>
          )}
          {notice && (
            <p role="status" className="fieldNote">
              {notice}
            </p>
          )}
        </div>
      )}
      <div className="transcript">
        <div
          ref={feed}
          className="reader"
          onScroll={(e) => {
            const el = e.currentTarget
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 68
            setAway(!follow.current)
          }}
        >
          {!room.messages.length ? (
            <div className="welcome">
              <div className="orb">
                <Sparkles size={26} />
              </div>
              <h2>{asset ? '研究 ' + (field || room.title) : '今天想研究什么？'}</h2>
              <p>
                {asset
                  ? '围绕当前标的追问，切换标的会保留本次对话。'
                  : '选择股票或基金深入研究，也可以从下方问题开始。'}
              </p>
              <div className="questionCards">
                {(asset ? single : cards).map(([text, sub, Glyph]) => (
                  <button key={text} onClick={() => submit(text, true)}>
                    <Glyph />
                    <span>
                      {text}
                      <small>{sub}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="turns" role="log">
              {room.messages.map((m, i) =>
                m.role === 'user' ? (
                  <article className="userLine" key={i}>
                    <div>{m.text}</div>
                  </article>
                ) : (
                  <article className="analysisLine" key={i}>
                    <header>
                      <span>
                        <Sparkles size={14} />
                      </span>
                      <b>{m.model}</b>
                      {m.elapsed != null && <small>{m.elapsed.toFixed(1)} 秒</small>}
                      {m.text && <CopyText text={m.text} />}
                    </header>
                    {m.label &&
                      (m.basis ? (
                        <details className="evidence">
                          <summary>
                            {m.label}
                            <span>
                              判断依据 <ChevronDown size={14} />
                            </span>
                          </summary>
                          <p>{m.basis}</p>
                          <p>硬性要求 · {m.dossier?.timing.eligibility}。研究卡的跟踪事项供额外核对。</p>
                        </details>
                      ) : (
                        <small className="subject">{m.label}</small>
                      ))}
                    {m.candidates?.length ? (
                      <ScreenProof
                        rows={m.candidates}
                        rejected={m.exclusions}
                        screened={m.screened}
                        worst={m.worst}
                      />
                    ) : null}
                    {m.candidates && m.candidates.length > 0 && (
                      <div className="shortList">
                        {m.candidates.slice(0, 6).map((c) => (
                          <button
                            key={c.symbol}
                            title="单独研判"
                            onClick={() => {
                              change('')
                              setDraft('')
                              include(true)
                              void send(
                                '单独核验这只标的，解释评分背后的风险、反例和需要等待的条件。',
                                topicFor(c.symbol, c.name),
                                JSON.stringify({ metrics: c, name: c.name, from: m.label }),
                              )
                            }}
                          >
                            <b>{c.name}</b>
                            <span>
                              {ticker(c.symbol)} {c.score != null ? ' · ' + fmt(c.score, 1) + ' 分' : ''}
                            </span>
                            <span>
                              {c.action || '单独研判'}
                              {c.near && ' · 回撤 ' + pct(c.near.drawdown60)}
                            </span>
                            {relativeMultiple(c) && (
                              <small>
                                {relativeMultiple(c)!.metric} 相对同行{relativeMultiple(c)!.direction}{' '}
                                {Math.abs(relativeMultiple(c)!.change).toFixed(1)}%
                              </small>
                            )}
                            {c.stability && (
                              <small>
                                {c.stability.top} / {Object.keys(c.stability.ranks).length} 种风格排进前
                                20%
                              </small>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                    {m.dossier && m.study && (
                      <Evidence
                        d={m.dossier}
                        study={m.study}
                        answer={
                          m.error || m.elapsed == null
                            ? undefined
                            : [m.text, ...(m.warnings || [])].join('\n')
                        }
                      />
                    )}
                    {m.summary && (
                      <details className="evidence">
                        <summary>模型提供的推理摘要</summary>
                        <p>{m.summary}</p>
                      </details>
                    )}
                    {m.text && m.role !== 'local' && m.dossier && (
                      <div className="responseLabel">模型解读</div>
                    )}
                    {m.text && (
                      <div className="answer">
                        <ResponseText text={m.text} />
                      </div>
                    )}
                    {m.warnings?.length ? (
                      <div className="reviewWarning" role="status">
                        <strong>复核提示</strong>
                        {m.warnings.map((w) => (
                          <p key={w}>{w}</p>
                        ))}
                      </div>
                    ) : null}
                    {m.error && <p className="errorLine">{m.error}</p>}
                    {i === room.messages.length - 1 &&
                      (room.started ? (
                        <Progress start={room.started} stage={room.stage} />
                      ) : (
                        <div className="turnActions">
                          {room.symbol && m.basis && (
                            <>
                              <Button
                                onClick={() => {
                                  studio.show(false)
                                  inspect(room.symbol!)
                                }}
                              >
                                <BookOpen />
                                原始资料
                              </Button>
                              {!JSON.parse(room.context || '{}').dossier?.fund?.cash && (
                                <SmartButton s={room.symbol} />
                              )}
                            </>
                          )}
                          <button
                            className="more"
                            onClick={() => void send(room.messages[i - 1].text, room, m.raw, m.attached)}
                          >
                            <RefreshCw size={14} />
                            {m.error ? '重试' : '重新解读'}
                          </button>
                        </div>
                      ))}
                  </article>
                ),
              )}
            </div>
          )}
        </div>
      </div>
      <div className="entryArea">
        <div className="composeBox">
          <textarea
            ref={editor}
            placeholder={room.symbol ? '继续问「' + room.title + '」…' : '输入研究问题，Enter 发送'}
            rows={2}
            value={draft}
            maxLength={2000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit(draft)
              }
            }}
          />
          <div className="composeFoot">
            <label className="speed">
              <Zap size={15} />
              <select
                aria-label="解读方式"
                value={mode}
                onChange={(e) => changeMode(e.target.value as typeof mode)}
              >
                <option value="quick">快速</option>
                <option value="deep">深入</option>
                <option value="local">本地摘要</option>
              </select>
            </label>
            <label className="attach">
              <input
                type="checkbox"
                checked={!!field || attach}
                disabled={!!field}
                onChange={(e) => include(e.target.checked)}
              />
              <span>{field || room.symbol ? '附带标的资料' : '附带研究资料'}</span>
            </label>
            {away && (
              <Icon className="downArrow" label="滚动到最新回复" onClick={scroll}>
                <ArrowDown />
              </Icon>
            )}
            {busy ? (
              <Icon label="停止生成" className="sendBtn" onClick={() => stop()}>
                <Square size={13} fill="currentColor" />
              </Icon>
            ) : (
              <Icon
                className="sendBtn"
                label="发送"
                disabled={!draft.trim() || looking}
                onClick={() => submit(draft)}
              >
                <ArrowUp />
              </Icon>
            )}
          </div>
        </div>
        <p className="composerNote">
          {mode === 'local'
            ? '仅使用本机规则，不调用 AI 模型。'
            : '历史表现不代表未来收益，模型解读请结合原始资料核实。'}
        </p>
      </div>
    </section>
  )
}
