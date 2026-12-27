import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  ChartCandlestick,
  Wallet,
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
  Activity,
  Rss,
  KeyRound,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import { Overview, Markets, Holdings, FeedList } from './Overview'
import { Stock, Funds, Strategy, Jobs } from './Research'
import { Alerts, Assistant, Dialogs, Settings } from './Tools'
import { AppContext, Mode, Button, Icon, Empty, type Dialog, type Ctx } from './ui'
import {
  api,
  err,
  portfolio,
  pct,
  fmt,
  presets,
  type Workspace,
  type Quotes,
  type Series,
  type Article,
  type AI,
  type Bar,
  type TMsg,
  type Portfolio,
} from './data'
const pages = [
  { id: 'home', name: '投资概览', icon: LayoutDashboard, view: Overview, group: '工作台' },
  { id: 'watch', name: '自选行情', icon: ChartCandlestick, view: Markets },
  { id: 'holdings', name: '我的持仓', icon: Wallet, view: Holdings },
  { id: 'strategy', name: '策略回测', icon: FlaskConical, view: Strategy, group: '量化研究' },
  { id: 'jobs', name: '自动模拟', icon: Activity, view: Jobs },
  { id: 'fund', name: '基金研究', icon: Layers3, view: Funds },
  { id: 'ai', name: 'AI 投研助手', icon: Sparkles, view: Assistant },
  { id: 'news', name: '资讯订阅', icon: Newspaper, view: FeedList, group: '市场动态' },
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
function localSummary(p: Portfolio, question: string, context?: string) {
  const m = p.metrics,
    g = p.alloc[0]
  if (context === undefined && question.includes('解释'))
    return (
      '夏普比率衡量每单位波动对应的超额收益，索提诺比率只计入低于目标的波动。最大回撤衡量从历史峰值到随后低点的跌幅。\n\n本组合夏普比率 ' +
      fmt(m.sharpe) +
      '，索提诺比率 ' +
      fmt(m.sortino) +
      '，最大回撤 ' +
      (m.n ? pct(m.dd) : '—') +
      '。估算假设年无风险利率为 2%。'
    )
  if (context) {
    const d = JSON.parse(context)
    const m = d.metrics || d.stats
    return [
      d.name || d.quote?.name || d.code,
      d.tags,
      m
        ? '样本共 ' +
          m.n +
          ' 个变化期，回报率 ' +
          pct(m.roi) +
          '，最大回撤 ' +
          pct(m.dd) +
          '，年化波动 ' +
          fmt(m.vol) +
          '%。'
        : '',
      m ? '夏普比率 ' + fmt(m.sharpe) + '，索提诺比率 ' + fmt(m.sortino) + '。' : '',
      d.trades != null
        ? '共 ' +
          d.trades +
          ' 次成交，买入持有回报 ' +
          pct(d.benchmark) +
          '。请复核交易费用及样本外表现。'
        : '请核对所选时间范围与数据时效。',
      '当前仅生成本地摘要，请到系统设置连接模型进行问答。',
    ]
      .filter(Boolean)
      .join('\n\n')
  }
  if (context === '') return '未附带数据。请在系统设置中连接 AI 模型后使用自由问答。'
  if (!g || !Number.isFinite(p.asset)) return '请先录入持仓或等待行情更新。'
  return (
    '组合中占比最高的类别是' +
    g.name +
    '，占 ' +
    fmt(g.pct, 1) +
    '%。' +
    (g.pct > 50 ? '该类别过半，组合表现对其变动较敏感。' : '同一类别以外的资产仍可能存在行业重叠。') +
    '\n\n可用样本 ' +
    m.n +
    ' 期，历史回撤 ' +
    (m.n ? pct(m.dd) : '—') +
    '，年化波动率 ' +
    (m.n ? fmt(m.vol) + '%' : '—') +
    '。夏普比率 ' +
    fmt(m.sharpe) +
    '，索提诺比率 ' +
    fmt(m.sortino) +
    '。\n\n当前仅生成本地指标摘要。请在系统设置连接模型后使用自由问答。'
  )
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
  const [ai, setModel] = useState(readAI),
    [thread, setThread] = useState<TMsg[]>([]),
    [thinking, think] = useState(false)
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
          notify(e)
          toast(e.title)
        }
      }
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
          ...db.positions.map((p) => p.symbol),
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
        if (full) {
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
  const refresh = () => {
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
  const p = useMemo(() => (db ? portfolio(db, q, series) : null), [db, q, series])
  const setAI = (a: AI) => {
    setThread([])
    setModel(a)
    localStorage.setItem('ai', JSON.stringify({ ...a, key: undefined }))
  }
  async function ask(message: string, data?: string) {
    if (!p || !db || thinking) return
    setPage('ai')
    const brief = {
      portfolio: db.demo ? '模拟示例' : '当前持仓回算',
      allocation: p.alloc.map((a) => [a.name, a.pct]),
      positions: p.rows.map((r) => [r.name, (r.qty * r.price) / p.asset]),
      from: p.dates[0],
      to: p.dates.at(-1),
      ...p.metrics,
      drawdowns: undefined,
    }
    const ready = ai.protocol === 'server' || !!ai.model
    const content = data ?? JSON.stringify(brief)
    const prev =
      data === undefined
        ? thread
            .filter((m) => m.role === 'assistant' || m.role === 'user')
            .slice(-4)
            .map((m) => m.role + ' ' + m.text.slice(0, 600))
            .join('\n')
        : ''
    setThread((t) => [...t, { role: 'user', text: message }])
    if (!ready) {
      setThread((t) => [...t, { role: 'local', text: localSummary(p, message, data) }])
      return
    }
    think(true)
    try {
      const res = await api<{ text: string }>('ai', {
        ...ai,
        message: ('对话历史：' + prev + '\n研究材料：' + content + '\n问题：' + message).slice(-15000),
      })
      setThread((t) => [...t, { role: 'assistant', text: res.text }])
    } catch (e) {
      setThread((t) => [...t, { role: 'error', text: err(e) + '。请检查系统设置中的连接。' }])
    } finally {
      think(false)
    }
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
  if (!db || !p)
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
    p,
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
    ask,
    thread,
    setThread,
    thinking,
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
                  {item.id === 'jobs' && db.jobs.some((j) => j.enabled) && <i />}
                </button>
              </React.Fragment>
            ))}
          </nav>
          <div className="sideBottom">
            <button className="promo" onClick={() => ask('分析我的组合与集中度')}>
              <Waves />
              <strong>
                <Sparkles />
                AI 组合洞察
              </strong>
              <span>
                查看风险分析 <ArrowUpRight size={14} />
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
              <small>v0.1.0</small>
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
              <span>{page === 'settings' ? '偏好设置' : parent}</span>
              <ChevronRight size={15} />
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
          <main className="content">
            <div className="pageHead">
              <div className="heading">
                <h1>{active.name}</h1>
                {page === 'home' && <Mode />}
              </div>
              <div className="actions topActions">
                {['home', 'watch', 'holdings', 'news', 'alerts', 'jobs'].includes(page) && (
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
                {['home', 'holdings'].includes(page) && (
                  <Button className="primary" onClick={() => open({ type: 'position' })}>
                    <Plus />
                    添加持仓
                  </Button>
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
                {page === 'strategy' && (
                  <Button onClick={() => setPage('jobs')}>
                    <Activity />
                    自动模拟
                  </Button>
                )}
              </div>
            </div>
            {!online && <div className="notice">当前服务离线，数据不会更新。</div>}
            <View key={page + (page === 'fund' ? symbol : '')} />
            <footer>
              {db.demo ? '演示组合及其基准为模拟数据 · ' : ''}外部行情可能延迟 · 仅供研究，不构成投资建议
            </footer>
          </main>
        </div>
        <div className="mobileBar">
          {[pages[0], pages[1], pages[3], pages[5], pages[6]].map((item) => (
            <button
              key={item.id}
              className={item.id === page ? 'active' : ''}
              onClick={() => setPage(item.id)}
            >
              <item.icon />
              {item.id === 'ai' ? 'AI 助手' : item.name.slice(-2)}
            </button>
          ))}
        </div>
        {dialog && (dialog.type === 'stock' ? <Stock s={dialog.s!} /> : <Dialogs d={dialog} />)}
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
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => {})
