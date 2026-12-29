import { ChartNoAxesCombined } from 'lucide-react'
import { describeLab } from '../shared/lab/brief.mjs'
import { relativeMultiple } from '../shared/interpret.mjs'
import { worstText } from '../shared/factors.mjs'
import { screenExplanation } from '../shared/selection.mjs'
import { Pulse, localInsight, cycleText } from './Insights'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChartCandlestick,
  GitCompareArrows,
  FlaskConical,
  Layers3,
  Sparkles,
  Newspaper,
  BellRing,
  Settings2,
  Search,
  Moon,
  Sun,
  Bell,
  ChevronRight,
  PanelLeft,
  Menu,
  Plus,
  RefreshCw,
  ArrowUpRight,
  Compass,
  Rss,
  KeyRound,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './discovery.css'
import './insights.css'
import './studio.css'
import { Assistant, ReadingSheet } from './Assistant'
import { useStudio } from './studio'
import { Discover, Compare } from './Discover'
import { Markets, FeedList } from './Overview'
import { Stock, Funds } from './Research'
import { Alerts, Dialogs, Settings } from './Tools'
import { AppContext, Button, Icon, Empty, type Dialog, type Ctx } from './ui'
import {
  api,
  err,
  pct,
  fmt,
  presets,
  type Workspace,
  type Quotes,
  type Series,
  type Article,
  type AI,
  type Bar,
} from './data'
const Strategy = React.lazy(async () => {
  try {
    const section = await import('./Strategy')
    return { default: section.Strategy }
  } catch {
    return { default: () => <Empty>策略模块暂时无法读取，请检查连接后刷新页面。</Empty> }
  }
})
const pages = [
  { id: 'home', name: '股票优选', icon: Compass, view: Discover, group: '发现机会' },
  { id: 'funds', name: '基金优选', icon: Layers3, view: Discover },
  { id: 'compare', name: '标的对比', icon: GitCompareArrows, view: Compare },
  { id: 'lab', name: '策略验证', icon: ChartNoAxesCombined, view: Strategy },
  { id: 'watch', name: '自选行情', icon: ChartCandlestick, view: Markets, group: '投研工具' },
  { id: 'fund', name: '基金查询', icon: FlaskConical, view: Funds },
  { id: 'ai', name: 'AI 投研助手', icon: Sparkles, view: Assistant },
  { id: 'pulse', name: '宏观与行业', icon: Compass, view: Pulse, group: '市场动态' },
  { id: 'news', name: '资讯订阅', icon: Newspaper, view: FeedList },
  { id: 'alerts', name: '智能提醒', icon: BellRing, view: Alerts },
  { id: 'settings', name: '系统设置', icon: Settings2, view: Settings },
]
const getPage = () => pages.find((p) => p.id === location.hash.slice(1))?.id || 'home'
const readAI = (): AI => {
  try {
    const a = JSON.parse(localStorage.getItem('ai') || 'null')
    if (a) return { ...a, key: '' }
  } catch {}
  return { endpoint: presets.chat, model: '', key: '', protocol: 'chat' }
}
const authWarning = '请输入运行 QuantDeck 的服务器口令'
function localSummary(question: string, context: string) {
  if (question.includes('解释夏普'))
    return '夏普比率衡量每单位波动对应的超额收益，索提诺比率只计入低于目标的波动。最大回撤记录从历史峰值到随后低点的跌幅。估算采用 2% 年无风险利率。短期年化和近零波动可能产生极值。'
  if (!context) return '请先在系统设置连接模型，或附带榜单数据查看指标摘要。'
  const d = JSON.parse(context)
  if (d.lab) return describeLab(d.lab)
  if (d.event)
    return '提醒复核 · ' + d.event.title + '\n' + d.event.body + '\n请用最新披露和行情核验原条件。'
  if (d.dossier) return localInsight(d.dossier)
  if (d.pulse && !d.candidates)
    return (
      cycleText(d.pulse) +
      '\n\n' +
      d.pulse.sectors
        .slice(0, 4)
        .map(
          (g: { name: string; roi: number; breadth: number }) =>
            g.name + ' · 近 3 月中位回报 ' + pct(g.roi) + '，趋势向上占比 ' + fmt(g.breadth, 1) + '%',
        )
        .join('\n')
    )
  if (Array.isArray(d.candidates) && d.candidates.length) {
    return [
      d.scope + ' · ' + d.period + ' · ' + d.order,
      screenExplanation(d.screen),
      d.candidates
        .slice(0, 3)
        .map(
          (r: {
            name: string
            roi: number
            pe: number
            dd: number
            sharpe: number
            sector?: string
            roe?: number
            profitYoY?: number
            stability?: { top: number; ranks: Record<string, number> }
            drivers?: { strong: { name: string }[]; weak: { name: string }[] }
            purchase?: string
            reason?: string
            action?: string
            near?: { drawdown60: number }
            date?: string
          }) =>
            r.name +
            (r.sector ? ' · ' + r.sector : '') +
            (r.date ? ' · ' + r.date : '') +
            (r.action ? ' · ' + r.action : '') +
            (r.purchase ? '\n申赎 · ' + r.purchase : '') +
            (r.reason ? '\n' + r.reason : '') +
            (r.roe != null ? '\nROE ' + fmt(r.roe) + '%，利润同比 ' + pct(r.profitYoY) : '') +
            '　回报 ' +
            pct(r.roi) +
            '，夏普 ' +
            fmt(r.sharpe) +
            '，区间最大回撤 ' +
            pct(r.dd) +
            (r.near ? '，当前距 60 日高点 ' + pct(r.near.drawdown60) : '') +
            (relativeMultiple(r)
              ? '。' + relativeMultiple(r)!.statement
              : r.pe > 0
                ? '，市盈率 ' + fmt(r.pe)
                : '') +
            (r.stability
              ? '\n换风格后进入前 20% 共 ' +
                r.stability.top +
                ' / ' +
                Object.keys(r.stability.ranks).length +
                ' 次。'
              : '') +
            (r.drivers?.strong.length
              ? '得分主要来自' + r.drivers.strong.map((x) => x.name).join('、') + '。'
              : '') +
            (r.drivers?.weak.length
              ? '拖累项为' + r.drivers.weak.map((x) => x.name).join('、') + '。'
              : ''),
        )
        .join('\n\n'),
      d.disclosedOverlap?.length
        ? d.disclosedOverlap
            .map(
              (p: { a: string; b: string; date: string; overlap: number }) =>
                p.date +
                ' · ' +
                p.a.slice(1) +
                ' 与 ' +
                p.b.slice(1) +
                ' 的已知重仓重合下限 ' +
                fmt(p.overlap) +
                '%。',
            )
            .join('\n')
        : '',
      d.completed === false ? '扫描仍在进行，候选顺序会变动。' : '',
      d.rankTest?.priceOnly?.n
        ? '当前股票池过去 ' +
          d.rankTest.priceOnly.n +
          ' 期的纯价格评分与随后 20 日回报的平均排名相关为 ' +
          fmt(d.rankTest.priceOnly.meanIC, 3) +
          '。' +
          d.rankTest.priceOnly.note +
          '。' +
          (d.rankTest.priceOnly.offsets?.verdict ? d.rankTest.priceOnly.offsets.verdict + '。' : '') +
          '不能当作完整策略的验证。'
        : '当前只比较历史数据和评分依据。',
      d.rankTest?.priceOnly?.offsets?.worstPeriod
        ? '各起点中，' + worstText(d.rankTest.priceOnly.offsets.worstPeriod)
        : worstText(d.rankTest?.priceOnly?.defaultWorst),
    ]
      .filter(Boolean)
      .join('\n\n')
  }
  if (d.quotes)
    return (
      '自选行情摘要\n\n' +
      d.quotes.map((r: { name: string; change: number }) => r.name + '　' + pct(r.change)).join('\n') +
      '\n\n配置 AI 连接后可继续自由问答。'
    )
  const m = d.metrics
  return [
    d.name || d.quote?.name || d.code,
    d.tags,
    m
      ? (m.n != null ? '样本共 ' + m.n + ' 期' : m.start + ' 至 ' + m.date) +
        '，回报 ' +
        pct(m.roi) +
        '，最大回撤 ' +
        pct(m.dd) +
        '，年化波动 ' +
        fmt(m.vol) +
        '%。'
      : '',
    m ? '夏普比率 ' + fmt(m.sharpe) + '，索提诺比率 ' + fmt(m.sortino) + '。' : '',
    '当前仅生成本地指标摘要。连接模型后可使用自由问答。',
  ]
    .filter(Boolean)
    .join('\n\n')
}
function Waves() {
  return (
    <svg viewBox="0 0 180 78" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 22 }, (_, i) => (
        <path
          key={i}
          d={
            'M-5 ' +
            (52 + i * 1.7) +
            ' C42 ' +
            (3 + i * 2.4) +
            ' 55 ' +
            (103 - i * 1.1) +
            ' 106 ' +
            (44 + i) +
            ' S160 ' +
            (10 + i * 2.7) +
            ' 190 ' +
            (i * 0.9 + 12)
          }
          stroke={i < 12 ? '#5489ff' : '#8d72ff'}
          opacity={0.23 + i * 0.015}
          strokeWidth=".85"
          fill="none"
        />
      ))}
    </svg>
  )
}
async function notify(e: Workspace['events'][number]) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  try {
    if (navigator.serviceWorker?.controller)
      await (
        await navigator.serviceWorker.ready
      ).showNotification(e.title, { body: e.body, tag: e.id, icon: '/icon-192.png' })
    else new Notification(e.title, { body: e.body, tag: e.id })
  } catch {}
}
function App() {
  const [page, navigate] = useState(getPage),
    [db, setDb] = useState<Workspace>(),
    [q, quotes] = useState<Quotes>({}),
    [series, setSeries] = useState<Series>({})
  const [dark, setDark] = useState(localStorage.getItem('theme') === 'dark'),
    [collapsed, collapse] = useState(false),
    [drawer, show] = useState(false)
  const [news, articles] = useState<Article[]>([]),
    [failed, fail] = useState<string[]>([]),
    [newsBusy, reading] = useState(false),
    [loading, working] = useState(false)
  const [dialog, open] = useState<Dialog | null>(null),
    [toastText, showToast] = useState(''),
    [symbol, select] = useState(''),
    [last, setLast] = useState(0)
  const [brief, setBrief] = useState(''),
    [refreshKey, bump] = useState(0)
  const [compare, setCompare] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('comparison') || '[]')
      return Array.isArray(v) ? v.slice(0, 4) : []
    } catch {
      return []
    }
  })
  const [ai, setModel] = useState(readAI)
  const studio = useStudio(ai, db, q, brief, page, localSummary)
  const { ask } = studio
  const [locked, lock] = useState(false),
    [error, setError] = useState(''),
    [online, setOnline] = useState(true)
  const latest = useRef<Workspace | undefined>(undefined),
    timer = useRef<number>(0),
    requests = useRef(new Set<string>())
  const toast = useCallback((s: string) => {
    showToast(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => showToast(''), 3500)
  }, [])
  const toggle = () => {
    localStorage.setItem('theme', dark ? 'light' : 'dark')
    setDark(!dark)
  }
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  const setPage = (s: string) => {
    studio.show(false)
    navigate(s)
    location.hash = s
    open(null)
    show(false)
    window.scrollTo(0, 0)
  }
  const update = useCallback(
    (next: Workspace) => {
      const prev = latest.current
      if (prev) {
        for (const e of next.events
          .filter((e) => !e.read && !prev.events.some((v) => e.id === v.id))
          .slice(0, 4)) {
          if (!next.desktop) notify(e)
          toast(e.title)
        }
      }
      if (!prev && readAI().protocol === 'device' && next.device?.id !== readAI().deviceId)
        setModel(
          next.serverAI
            ? { endpoint: '', model: '', key: '', protocol: 'server' }
            : { endpoint: '', model: '', key: '', protocol: 'chat' },
        )
      if (!prev && next.serverAI && !localStorage.getItem('ai'))
        setModel({ endpoint: '', model: '', key: '', protocol: 'server' })
      latest.current = next
      setDb(next)
      setOnline(true)
      lock(false)
      setError('')
    },
    [toast],
  )
  const sync = useCallback(async () => {
    try {
      update(await api<Workspace>('state'))
    } catch (e) {
      setError(err(e))
      setOnline(false)
    }
  }, [update])
  useEffect(() => {
    const onLock = () => lock(true)
    const hash = () => {
      studio.show(false)
      navigate(getPage())
      open(null)
      show(false)
    }
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open({ type: 'search' })
      }
      if (e.key === 'Escape') show(false)
    }
    window.addEventListener('locked', onLock)
    window.addEventListener('hashchange', hash)
    window.addEventListener('keydown', key)
    sync()
    const poll = setInterval(sync, 25000)
    return () => {
      clearInterval(poll)
      window.removeEventListener('locked', onLock)
      window.removeEventListener('hashchange', hash)
      window.removeEventListener('keydown', key)
    }
  }, [sync])
  const edit = async (body: object, msg?: string) => {
    try {
      update(await api<Workspace>('change', body))
      if (msg) toast(msg)
      return true
    } catch (e) {
      if (dialog) window.alert(err(e))
      else toast(err(e))
      return false
    }
  }
  const load = useCallback(async (s: string, force = false) => {
    if (!s || requests.current.has(s)) return
    requests.current.add(s)
    const data = await Promise.all([
      api<Bar[]>('history/' + s).catch(() => []),
      force ? api<Quotes>('quotes?s=' + s).catch(() => ({})) : null,
    ])
    setSeries((current) => ({ ...current, [s]: data[0] }))
    if (data[1]) quotes((old) => ({ ...old, ...data[1] }))
    requests.current.delete(s)
  }, [])
  const watched = db
    ? [
        ...new Set([
          ...db.watch,

          ...db.alerts.map((a) => a.symbol),
          'sh000001',
          'sz399001',
          'sz399006',
          'sh000300',
        ]),
      ].join(',')
    : ''
  const feeds = JSON.stringify(db?.feeds)
  const newsSeq = useRef(0)
  const fetchNews = useCallback(async () => {
    const seq = ++newsSeq.current
    reading(true)
    try {
      const result = await api<{ items: Article[]; failed: string[] }>('news')
      if (seq === newsSeq.current) {
        articles(result.items)
        fail(result.failed)
      }
    } catch {
      fail(['订阅服务'])
    } finally {
      if (seq === newsSeq.current) reading(false)
    }
  }, [])
  const market = useCallback(
    async (full = false) => {
      if (!watched) return
      working(true)
      try {
        const rows = await api<Quotes>('quotes?s=' + watched)
        quotes((old) => ({ ...old, ...Object.fromEntries(watched.split(',').map((s) => [s, rows[s]])) }))
        if (Object.values(rows).length) setLast(Date.now())
        else toast('暂时无法读取行情')
        if (full && location.hash === '#watch') {
          const todo = watched.split(',')
          await Promise.all(
            Array.from({ length: 5 }, async () => {
              while (todo.length) await load(todo.shift()!)
            }),
          )
        }
      } catch {
        toast('无法连接行情服务')
      } finally {
        working(false)
      }
    },
    [watched, load, toast],
  )
  useEffect(() => {
    if (!feeds) return
    fetchNews()
    const t = setInterval(fetchNews, 300000)
    return () => clearInterval(t)
  }, [feeds, fetchNews])
  useEffect(() => {
    if (!watched) return
    market(true)
    let k = 0
    const t = setInterval(() => market(++k % 5 === 0), 60000)
    return () => clearInterval(t)
  }, [market, watched])
  useEffect(() => {
    if (page === 'watch' && watched) market(true)
  }, [page, watched, market])
  const refresh = () => {
    bump((v) => v + 1)
    market(true)
    fetchNews()
    api<Workspace>('check', {})
      .then(update)
      .catch((e) => toast(err(e)))
  }
  const inspect = (s: string) => {
    select(s)
    if (s.startsWith('f')) setPage('fund')
    else {
      open({ type: 'stock', s })
      load(s, true)
    }
  }
  function toggleCompare(s: string) {
    if (compare.length >= 4 && !compare.includes(s)) return toast('最多同时对比四个标的，请先移除一个。')
    const next = compare.includes(s) ? compare.filter((v) => v !== s) : [...compare, s]
    setCompare(next)
    localStorage.setItem('comparison', JSON.stringify(next))
    toast(next.includes(s) ? '已加入对比，打开「标的对比」查看' : '已移出对比')
  }
  const setAI = (a: AI) => {
    if (
      a.deviceId !== ai.deviceId ||
      a.protocol !== ai.protocol ||
      a.endpoint !== ai.endpoint ||
      a.key !== ai.key
    )
      studio.reset()
    setModel(a)
    localStorage.setItem('ai', JSON.stringify({ ...a, key: undefined, temporaryKey: !!a.key }))
  }
  if (locked)
    return (
      <main className="center">
        <form
          className="form panel"
          onSubmit={(e) => {
            e.preventDefault()
            sessionStorage.setItem('access', String(new FormData(e.currentTarget).get('pass')))
            sync()
          }}
        >
          <h2>
            <KeyRound /> 访问 QuantDeck
          </h2>
          <input type="password" name="pass" required placeholder={authWarning} />
          <Button className="primary">进入工作台</Button>
          {error && <small>{error}</small>}
        </form>
      </main>
    )
  if (!db)
    return (
      <main className="center">
        <Empty busy={!error}>
          {error || '载入工作台…'}
          {error && <Button onClick={sync}>重试连接</Button>}
        </Empty>
      </main>
    )
  const active = pages.find((v) => v.id === page) || pages[0],
    View = active.view
  const parent = pages
    .slice(0, pages.indexOf(active) + 1)
    .reverse()
    .find((i) => i.group)?.group
  const unread = db.events.filter((e) => !e.read).length
  const ctx: Ctx = {
    db,
    compare,
    toggleCompare,
    brief,
    setBrief,
    refreshKey,
    q,
    series,
    news,
    failed,
    loading,
    newsBusy,
    page,
    setPage,
    open,
    edit,
    load,
    refresh,
    fetchNews,
    toast,
    symbol,
    inspect,
    ai,
    setAI,
    saveDevice: async (body) => {
      const next = await api<Workspace>('ai/device', body)
      update(next)
      return next
    },
    ask,
    studio,
    dark,
    toggle,
  }
  return (
    <AppContext.Provider value={ctx}>
      <div className={'layout ' + (collapsed ? 'compact ' : '') + (drawer ? 'drawer' : '')}>
        {drawer && <button onClick={() => show(false)} aria-label="关闭导航" className="scrim" />}
        <aside>
          <button className="brand" onClick={() => setPage('home')}>
            <img src="/mark.svg" alt="" /> <b>QuantDeck</b>
          </button>
          <nav>
            {pages.slice(0, -1).map((item) => (
              <React.Fragment key={item.id}>
                {item.group && <small>{item.group}</small>}
                <button
                  title={item.name}
                  onClick={() => setPage(item.id)}
                  className={page === item.id ? 'navItem active' : 'navItem'}
                >
                  <item.icon />
                  <span>{item.name}</span>
                  {item.id === 'alerts' && !!unread && <em>{unread}</em>}
                  {item.id === 'compare' && !!compare.length && <em>{compare.length}</em>}
                </button>
              </React.Fragment>
            ))}
          </nav>
          <div className="sideBottom">
            <button className="promo" onClick={() => ask('比较最近榜单的前三名和主要风险')}>
              <Waves />
              <strong>
                <Sparkles />
                AI 选股助手
              </strong>
              <span>
                解读最新榜单 <ArrowUpRight size={14} />
              </span>
            </button>
            <button
              title="系统设置"
              className={'navItem ' + (page === 'settings' ? 'active' : '')}
              onClick={() => setPage('settings')}
            >
              <Settings2 />
              <span>系统设置</span>
            </button>
            <div className="serverStatus">
              <i className={online ? '' : 'offline'} />
              <span>{online ? '服务在线' : '服务离线'}</span>
              <small>v0.5.0</small>
            </div>
          </div>
        </aside>
        <div className="workspace">
          <header className="bar">
            <div className="crumbs">
              <Icon label="折叠侧边栏" className="desktop" onClick={() => collapse(!collapsed)}>
                <PanelLeft />
              </Icon>
              <Icon label="打开导航" className="mobile" onClick={() => show(true)}>
                <Menu />
              </Icon>
              <span className="divider" />
              {page !== 'settings' && (
                <>
                  <span>{parent}</span>
                  <ChevronRight size={15} />
                </>
              )}
              <b>{active.name}</b>
            </div>
            <button className="globalSearch" onClick={() => open({ type: 'search' })}>
              <Search />
              <span>搜索股票、基金或代码</span>
              <kbd>⌘ K</kbd>
            </button>
            <div className="barIcons">
              <Icon label={dark ? '浅色模式' : '深色模式'} onClick={toggle}>
                {dark ? <Sun /> : <Moon />}
              </Icon>
              <Icon label="通知中心" onClick={() => setPage('alerts')}>
                <Bell />
                {unread > 0 && <i />}
              </Icon>
              <span className="divider" />
              <button className="avatar" title="个人设置" onClick={() => setPage('settings')}>
                Q
              </button>
            </div>
          </header>
          <main className={page === 'ai' ? 'content studioPage' : 'content'}>
            <div className="pageHead">
              <div className="heading">
                <h1>{active.name}</h1>
              </div>
              <div className="actions topActions">
                {['watch', 'news', 'alerts'].includes(page) && (
                  <div className="updated">
                    <span>
                      {last
                        ? '更新于 ' + new Date(last).toLocaleTimeString('zh-CN', { hour12: false })
                        : '正在同步'}
                    </span>
                    <Icon label="刷新数据" onClick={refresh} disabled={loading}>
                      <RefreshCw className={loading ? 'spin' : ''} />
                    </Icon>
                  </div>
                )}
                {['home', 'funds'].includes(page) && (
                  <>
                    <Button onClick={() => setPage('compare')}>
                      <GitCompareArrows />
                      对比{compare.length ? ' (' + compare.length + ')' : ''}
                    </Button>
                    <Button
                      className="primary"
                      onClick={() => ask('对比当前榜单靠前标的的收益、风险、估值和样本局限。')}
                      disabled={!brief}
                    >
                      <Sparkles />
                      AI 解读
                    </Button>
                  </>
                )}
                {page === 'alerts' && (
                  <Button className="primary" onClick={() => open({ type: 'alert' })}>
                    <Plus />
                    创建提醒
                  </Button>
                )}
                {page === 'news' && (
                  <Button className="primary" onClick={() => open({ type: 'feed' })}>
                    <Rss />
                    管理订阅
                  </Button>
                )}
              </div>
            </div>
            {!online && <div className="notice">当前服务离线，数据不会更新。</div>}
            <React.Suspense fallback={<Empty busy>正在读取页面…</Empty>}>
              <View key={page + (page === 'fund' ? symbol : '')} />
            </React.Suspense>
            <footer>外部行情可能延迟 · 历史回报不代表未来表现 · 仅供研究，不构成投资建议</footer>
          </main>
        </div>
        <div className="mobileBar">
          {pages
            .filter((p) => ['home', 'funds', 'lab', 'watch', 'ai'].includes(p.id))
            .map((item) => (
              <button
                key={item.id}
                className={item.id === page ? 'active' : ''}
                onClick={() => setPage(item.id)}
              >
                <item.icon />
                {item.id === 'ai' ? 'AI 助手' : item.id === 'compare' ? '对比' : item.name.slice(0, 2)}
              </button>
            ))}
        </div>
        {dialog && (dialog.type === 'stock' ? <Stock s={dialog.s!} /> : <Dialogs d={dialog} />)}
        {studio.open && <ReadingSheet />}
        {toastText && (
          <div className="toast" role="status">
            {toastText}
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && !navigator.userAgent.includes('Electron/') && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {})
