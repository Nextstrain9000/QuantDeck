import { useState, useEffect, useRef } from 'react'
import { norm, ticker, currency } from '../shared/symbol.mjs'
import { operators } from '../shared/engine.mjs'
import {
  Trash2,
  ArrowUpRight,
  Settings2,
  Plus,
  BellRing,
  Sparkles,
  ArrowUp,
  Search,
  Star,
  ChevronRight,
  Rss,
  LoaderCircle,
} from 'lucide-react'
import { err, price, stamp, api, nameOf, symbols, presets, type AI } from './data'
import { useApp, Modal, Empty, Panel, Field, Icon, Button, Tabs, type Dialog } from './ui'
const ops: Record<string, string> = operators
export function Switch({ label, value, change }: { label: string; value: boolean; change: () => void }) {
  return (
    <button
      className={'switch ' + (value ? 'on' : '')}
      onClick={change}
      role="switch"
      aria-checked={value}
      aria-label={label}
    >
      <i />
    </button>
  )
}
export function Alerts() {
  const { db, q, edit, open, toast } = useApp()
  const [perm, set] = useState('Notification' in window ? Notification.permission : 'none')
  async function allow() {
    if (!('Notification' in window) || !window.isSecureContext)
      return toast('请在支持通知的 HTTPS 浏览器或本机应用内使用')
    const result = await Notification.requestPermission()
    set(result)
    if (result === 'denied') toast('通知权限已关闭，请前往浏览器设置修改')
  }
  return (
    <div className="split">
      <Panel
        title="价格与涨跌提醒"
        actions={
          <Button onClick={allow} disabled={perm === 'granted'}>
            <BellRing />
            {perm === 'granted' ? '通知已启用' : '启用系统通知'}
          </Button>
        }
      >
        <p className="fine">
          服务运行时每分钟检查一次，首次满足条件时提醒，离开条件后可再次触发。页面打开并获授权时发送系统通知。
          {db.webhook ? '已配置后台 Webhook。' : '如需关闭页面后推送，可在 .env 配置 Webhook。'}
          {db.checked && '上次检查 ' + stamp(db.checked)}
        </p>
        {db.alerts.map((a) => (
          <div key={a.id} className="listRow">
            <div>
              <h3>
                {nameOf(a.symbol, q)} · {ops[a.op]} {a.threshold}
              </h3>
              <small>
                {ticker(a.symbol)}　{a.error || (!a.enabled ? '已暂停' : a.hit ? '已触发' : '监测中')}{' '}
                {a.asOf && ' · 行情 ' + a.asOf}
              </small>
              {a.last && <small>上次触发 {stamp(a.last)}</small>}
            </div>
            <div className="actions">
              <Switch
                label="启用提醒"
                value={a.enabled}
                change={() => edit({ type: 'switch', list: 'alerts', id: a.id, enabled: !a.enabled })}
              />
              <Icon label="删除提醒" onClick={() => edit({ type: 'remove', list: 'alerts', id: a.id })}>
                <Trash2 />
              </Icon>
            </div>
          </div>
        ))}
        {!db.alerts.length && (
          <Empty>
            尚未设置价格提醒
            <Button onClick={() => open({ type: 'alert' })}>
              <Plus />
              创建提醒
            </Button>
          </Empty>
        )}
      </Panel>
      <Panel
        title="通知记录"
        actions={
          <button className="more" onClick={() => edit({ type: 'read' }, '已全部标记为已读')}>
            全部已读
          </button>
        }
      >
        {db.events.map((e) => (
          <div className="event" key={e.id}>
            <strong>
              {!e.read && <i />}
              {e.title}
            </strong>
            <p>{e.body}</p>
            <small>
              {stamp(e.time)}
              {e.delivery && ' · Webhook ' + e.delivery}
            </small>
          </div>
        ))}
        {!db.events.length && <Empty>没有新的提醒</Empty>}
      </Panel>
    </div>
  )
}
function SearchBox() {
  const { inspect, db, edit, q } = useApp()
  const [query, set] = useState(''),
    [type, choose] = useState('股票 / ETF')
  const [found, resultsFor] = useState<{ symbol: string; name: string }[]>([]),
    [looking, spin] = useState(false)
  useEffect(() => {
    let live = true
    resultsFor([])
    if (!query.trim()) {
      spin(false)
      return
    }
    spin(true)
    const timer = setTimeout(
      () =>
        api<{ symbol: string; name: string }[]>(
          'search?type=' +
            (type === '基金' ? 'fund' : 'stock') +
            '&q=' +
            encodeURIComponent(query.trim()),
        )
          .then((rows) => {
            if (live) resultsFor(rows)
          })
          .catch(() => {})
          .finally(() => {
            if (live) spin(false)
          }),
      300,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, type])
  const symbolsByName: Record<string, string> = Object.fromEntries([
    ...Object.entries(symbols),
    ...Object.entries(q)
      .filter(([, v]) => v)
      .map(([k, v]) => [v.name, k]),
  ])
  const v = query.trim(),
    raw = type === '基金' ? (/^f?\d{6}$/i.test(v) ? 'f' + v.slice(-6) : '') : norm(v)
  const hits = Object.entries(symbolsByName)
    .filter(
      ([name, s]) =>
        (type === '基金') === s.startsWith('f') &&
        (name.includes(v) || s.toLowerCase().includes(v.toLowerCase())),
    )
    .map(([, s]) => s)
  const results = [
    ...new Set([
      ...(raw && v && (!isNaN(Number(v)) || v === v.toUpperCase() || v === raw) ? [raw] : []),
      ...found.map((r) => r.symbol),
      ...hits,
      ...(raw && v ? [raw] : []),
    ]),
  ].slice(0, 10)
  return (
    <Modal title="搜索标的">
      <Tabs options={['股票 / ETF', '基金']} value={type} onChange={choose} />
      <form
        className="searchInput"
        onSubmit={(e) => {
          e.preventDefault()
          if (results[0]) inspect(results[0])
        }}
      >
        <Search />
        <input
          autoFocus
          placeholder={type === '基金' ? '基金代码、公司或简称' : '600519、00700、AAPL 或名称'}
          value={query}
          onChange={(e) => set(e.target.value)}
        />
      </form>
      <div className="searchList">
        {results.map((s) => {
          const has = db.watch.includes(s)
          return (
            <div className="listRow" key={s}>
              <button onClick={() => inspect(s)}>
                <strong>
                  {q[s]?.name ||
                    found.find((v) => v.symbol === s)?.name ||
                    Object.keys(symbolsByName).find((k) => symbolsByName[k] === s) ||
                    '查询 ' + ticker(s)}
                </strong>
                <small>
                  {ticker(s)} · {s.startsWith('f') ? '基金' : s.slice(0, 2).toUpperCase()}
                </small>
              </button>
              <Icon
                label={has ? '移除自选' : '加入自选'}
                onClick={() =>
                  edit({ type: 'watch', symbol: s, add: !has }, has ? '已移除' : '已加入自选')
                }
              >
                <Star color={has ? '#f5aa24' : undefined} fill={has ? '#f5aa24' : 'none'} />
              </Icon>
            </div>
          )
        })}
        {looking && <small>正在查询名称与代码…</small>}
        {!looking && !results.length && <Empty>请尝试完整代码。深市可加 sz，沪市可加 sh。</Empty>}
      </div>
    </Modal>
  )
}
function Entry({ d }: { d: Dialog }) {
  const { edit, q, db, open } = useApp()
  const current = db.positions.find((p) => p.symbol === d.s)
  const pos = d.type === 'position'
  const [code, set] = useState(d.s?.startsWith('f') && pos ? d.s.slice(1) : d.s || ''),
    [kind, choose] = useState(
      current?.category ||
        (d.s?.startsWith('f') ? '场外基金' : d.s && /^(sh5|sz1)/.test(d.s) ? '场内基金' : '股票'),
    )
  const [op, select] = useState('above'),
    [busy, setBusy] = useState(false)
  const s =
    (kind === '场外基金' || kind === '债券基金') && /^\d{6}$/.test(code) ? 'f' + code : norm(code)
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    setBusy(true)
    const ok = await edit(
      pos
        ? {
            type: 'position',
            symbol: s,
            qty: Number(fd.get('qty')),
            cost: Number(fd.get('cost')),
            category: kind,
          }
        : { type: 'alert', symbol: s, op, threshold: Number(fd.get('threshold')) },
      pos ? '已保存至我的组合' : '已创建提醒',
    )
    setBusy(false)
    if (ok) open(null)
  }
  return (
    <Modal title={pos ? (current ? '编辑持仓' : '添加持仓') : '创建提醒'}>
      <form className="form" onSubmit={save}>
        {pos && (
          <Field title="资产类别">
            <select disabled={!!current} value={kind} onChange={(e) => choose(e.target.value)}>
              {['股票', '场内基金', '场外基金', '债券基金', '其他'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
        )}
        <Field title={pos ? '人民币标的代码' : '标的代码 · 场外基金加 f 前缀'}>
          <input
            autoFocus
            required
            list="securities"
            placeholder={pos ? '如 600519 或 510300' : '如 600519、00700、AAPL、f110022'}
            value={code}
            readOnly={!!current}
            onChange={(e) => set(e.target.value.trim())}
          />
        </Field>
        <datalist id="securities">
          {db.watch.map((t) => (
            <option key={t} value={t}>
              {nameOf(t, q)}
            </option>
          ))}
        </datalist>
        {s && q[s] && (
          <small>
            {q[s].name} · {q[s].currency} {price(q[s])} · {q[s].asOf}
          </small>
        )}
        {pos ? (
          <>
            <div className="two">
              <Field title="持有数量">
                <input
                  name="qty"
                  required
                  type="number"
                  min=".0001"
                  step="any"
                  defaultValue={current?.qty}
                />
              </Field>
              <Field title="单位成本 (元)">
                <input
                  name="cost"
                  required
                  type="number"
                  min=".0001"
                  step="any"
                  defaultValue={current?.cost}
                  placeholder={q[s] ? price(q[s]) : '含买入费用'}
                />
              </Field>
            </div>
            <small>保存后切换到我的组合。同一代码将覆盖已有数量与成本，仅记录持仓，不下单。</small>
          </>
        ) : (
          <div className="two">
            <Field title="触发条件">
              <select value={op} onChange={(e) => select(e.target.value)}>
                {Object.entries(operators).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              title={
                ['rise', 'fall'].includes(op) ? '阈值 (%) · 下跌填负数' : '阈值 (' + currency(s) + ')'
              }
            >
              <input
                type="number"
                required
                step="any"
                name="threshold"
                min={['rise', 'fall'].includes(op) ? -100 : 0}
              />
            </Field>
          </div>
        )}
        <Button className="primary" disabled={busy || !s}>
          {busy ? '校验行情中…' : pos ? '保存持仓' : '创建提醒'}
        </Button>
      </form>
    </Modal>
  )
}
function Feeds() {
  const { db, edit } = useApp()
  return (
    <Modal title="管理订阅">
      <div>
        {db.feeds.map((f) => (
          <div className="listRow" key={f.url}>
            <div>
              <strong>{f.name}</strong>
              <small>{new URL(f.url).hostname}</small>
            </div>
            <div className="actions">
              <Switch
                value={f.enabled}
                label={f.name}
                change={() => edit({ type: 'switch', list: 'feeds', id: f.url, enabled: !f.enabled })}
              />
              <Icon
                label="移除订阅"
                onClick={() => {
                  if (confirm('移除订阅 ' + f.name + '？'))
                    edit({ type: 'remove', list: 'feeds', id: f.url })
                }}
              >
                <Trash2 />
              </Icon>
            </div>
          </div>
        ))}
      </div>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget,
            fd = new FormData(form)
          if (await edit({ type: 'feed', name: fd.get('name'), url: fd.get('url') }, '已添加订阅'))
            form.reset()
        }}
      >
        <Field title="订阅名称">
          <input name="name" required maxLength={26} placeholder="我的财经资讯" />
        </Field>
        <Field title="公开 RSS 或 Atom 地址">
          <input name="url" type="url" placeholder="https://example.com/rss.xml" required />
        </Field>
        <Button className="primary">
          <Rss />
          添加订阅
        </Button>
      </form>
    </Modal>
  )
}
export function Dialogs({ d }: { d: Dialog }) {
  const { open, edit, db } = useApp()
  if (d.type === 'search') return <SearchBox />
  if (d.type === 'position' || d.type === 'alert') return <Entry d={d} />
  if (d.type === 'feed') return <Feeds />
  if (d.type === 'cash')
    return (
      <Modal title="更新现金余额">
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await edit({ type: 'cash', cash: Number(new FormData(e.currentTarget).get('cash')) }))
              open(null)
          }}
        >
          <Field title="我的组合 · 现金 (CNY)">
            <input type="number" required name="cash" min="0" step=".01" defaultValue={db.cash} />
          </Field>
          <Button className="primary">保存余额</Button>
        </form>
      </Modal>
    )
  return (
    <Modal title="如何理解这些指标">
      <div className="copy">
        <h3>回报与回撤</h3>
        <p>
          持仓回报率等于浮动盈亏除以总成本，含现金。最大回撤是历史曲线相对之前最高点的最大跌幅。年化收益按样本期复利折算。
        </p>
        <h3>夏普与索提诺比率</h3>
        <p>
          夏普比率用日超额收益的均值除以样本标准差，再按年化因子调整。索提诺比率只对低于目标的收益偏差计算风险。无风险利率与目标年收益假设均为
          2%，一般按 252 日年化，货币基金按 365 日。
        </p>
        <h3>样本限制</h3>
        <p>
          分母为零时显示横线。短期样本年化可能产生极端数值。演示组合全部采用模拟价格与基准，实际组合按当前份额回算。指标用于研究，无法预测未来回报。
        </p>
      </div>
    </Modal>
  )
}
const protocols: Record<string, string> = {
  chat: 'OpenAI 兼容 · Chat Completions',
  responses: 'OpenAI · Responses',
  messages: 'Anthropic · Messages',
  ollama: '本地 Ollama',
  server: '服务器环境变量',
}
export function Settings() {
  const { db, ai, setAI, dark, toggle, toast, open } = useApp()
  const [a, set] = useState<AI>(ai),
    [busy, setBusy] = useState(false),
    [status, msg] = useState('')
  async function test() {
    setBusy(true)
    msg('')
    try {
      const r = await api<{ text: string }>('ai', { ...a, message: '连接测试。只需回复 OK。' })
      msg('连接成功 · ' + r.text.slice(0, 60))
    } catch (e) {
      msg(err(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="split">
      <Panel title="AI 连接" actions={<small>{protocols[ai.protocol]}</small>}>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            setAI(a)
            toast('AI 连接设置已保存')
          }}
        >
          <Field title="连接方式">
            <select
              value={a.protocol}
              onChange={(e) => {
                const p = e.target.value
                set({ protocol: p, endpoint: presets[p as keyof typeof presets], key: '', model: '' })
                msg('')
              }}
            >
              {Object.entries(protocols).map(([k, v]) => (
                <option value={k} disabled={k === 'server' && !db.serverAI} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          {a.protocol !== 'server' ? (
            <>
              <Field title="完整 API 端点">
                <input
                  type="url"
                  required
                  value={a.endpoint}
                  onChange={(e) => set({ ...a, endpoint: e.target.value, key: '' })}
                />
              </Field>
              <Field title="模型名称">
                <input
                  value={a.model}
                  onChange={(e) => set({ ...a, model: e.target.value })}
                  required
                  placeholder="填写服务商提供的模型 ID"
                />
              </Field>
              <Field title="API Key">
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="仅在本页内存保留，刷新后需重新输入"
                  value={a.key}
                  onChange={(e) => set({ ...a, key: e.target.value })}
                />
              </Field>
            </>
          ) : (
            <small>使用服务器中已配置的模型、地址和密钥。</small>
          )}
          <p className="fine">
            仅向你信任的端点发送数据。保存后只在浏览器保留协议、模型与端点，密钥刷新后清除。服务端可用
            .env 持久配置。测试连接会发起一次模型请求，可能产生费用。
          </p>
          <div className="actions">
            <Button className="primary">保存连接</Button>
            <Button type="button" disabled={busy} onClick={test}>
              {busy ? '测试中…' : '测试连接'}
            </Button>
          </div>
          {status && <p role="status">{status}</p>}
        </form>
      </Panel>
      <div className="stack">
        <Panel title="使用偏好">
          <div className="listRow">
            <strong>深色模式</strong>
            <Switch label="深色模式" value={dark} change={toggle} />
          </div>
          <div className="listRow">
            <strong>资讯与 RSS</strong>
            <button className="more" onClick={() => open({ type: 'feed' })}>
              管理订阅 <ChevronRight />
            </button>
          </div>
          <div className="listRow">
            <strong>计算方法</strong>
            <button className="more" onClick={() => open({ type: 'help' })}>
              查看说明 <ChevronRight />
            </button>
          </div>
        </Panel>
        <Panel title="多端访问">
          <div className="copy inside">
            <p>
              Windows 和 macOS 可用 Chrome 或 Edge 安装应用。Android 用浏览器菜单安装，iPhone 用 Safari
              的分享菜单添加到主屏幕。
            </p>
            <p>
              多台设备应访问同一台持续运行的 HTTPS 服务。持仓、策略和提醒随服务保存，当前为单用户工作区。
            </p>
            <p>本机数据存储于 data 目录。分享设备前请关闭页面并保护访问口令。</p>
          </div>
        </Panel>
      </div>
    </div>
  )
}
export function Assistant() {
  const { thread, setThread, thinking, ask, ai, setPage, db } = useApp()
  const [draft, set] = useState(''),
    [attach, setAttach] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight)
  }, [thread, thinking])
  function send(value: string) {
    if (!value.trim() || thinking) return
    ask(value, attach ? undefined : '')
    set('')
  }
  return (
    <Panel
      title={
        <>
          <Sparkles size={19} /> AI 投研助手
        </>
      }
      actions={
        <div className="actions">
          <button className="more" onClick={() => setPage('settings')}>
            <Settings2 size={15} />
            {ai.model || '配置模型'}
          </button>
          <Icon label="清空对话" disabled={thinking} onClick={() => setThread([])}>
            <Trash2 />
          </Icon>
        </div>
      }
      className="assistant"
    >
      <div className="messages" ref={ref}>
        {!thread.length ? (
          <div className="intro">
            <div className="aiLogo">
              <Sparkles />
            </div>
            <h2>想了解组合的哪一面？</h2>
            <p>未接入模型时可用本地规则查看风险摘要。配置模型后，提问会发送给所选服务。</p>
            <div className="suggestions">
              {['分析我的组合与集中度', '解释夏普比率和最大回撤', '我的组合有哪些风险？'].map((s) => (
                <button key={s} onClick={() => send(s)}>
                  {s}
                  <ArrowUpRight size={16} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          thread.map((m, i) => (
            <div key={i} className={'message ' + m.role}>
              <small>
                {m.role === 'user'
                  ? '你'
                  : m.role === 'local'
                    ? '本地规则 · 未调用模型'
                    : m.role === 'error'
                      ? '连接失败'
                      : 'AI 助手'}
              </small>
              <div>{m.text}</div>
            </div>
          ))
        )}
        {thinking && (
          <p>
            <LoaderCircle className="spin" /> 正在分析…
          </p>
        )}
      </div>
      <div className="composer">
        <textarea
          value={draft}
          placeholder="输入研究问题，Enter 发送"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send(draft)
            }
          }}
          onChange={(e) => set(e.target.value)}
          maxLength={2000}
        />
        <div className="line">
          <label>
            <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> 附带
            {db.demo ? '演示' : '我的'}组合比例和风险指标
          </label>
          <Button
            className="primary"
            aria-label="发送"
            disabled={thinking || !draft.trim()}
            onClick={() => send(draft)}
          >
            <ArrowUp />
          </Button>
        </div>
      </div>
      <p className="fine">附带组合时将同时发送最近四条对话。切换连接将清空对话。模型输出请核实。</p>
    </Panel>
  )
}
