import { QuickResearch, SmartButton } from './Insights'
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
  const { db, q, edit, open, toast, inspect, setPage, ask } = useApp()
  const [perm, set] = useState('Notification' in window ? Notification.permission : 'none')
  async function allow() {
    if (!('Notification' in window) || !window.isSecureContext)
      return toast('请在支持通知的 HTTPS 浏览器或本机应用内使用')
    const result = await Notification.requestPermission()
    set(result)
    if (result === 'denied') toast('通知权限已关闭，请前往浏览器设置修改')
  }
  return (
    <>
      <Panel
        title="智能监测"
        actions={
          <Button onClick={() => setPage('ai')}>
            <Sparkles />
            研究标的
          </Button>
        }
      >
        <p className="fine">
          从股票或基金详情开启监测。服务每 15
          分钟复核已收盘日线或披露净值，首次建立基线，随后提示建仓观察、补仓观察、风险变化、财报更新或团队变更。
        </p>
        <div className="listRow">
          <div>
            <h3>每日收盘研究简报</h3>
            <small>
              北京时间工作日 16:30 后检查当日沪深 300
              数据，符合覆盖率要求才发送。汇总建仓、补仓、风险与科技成长。
              {db.lastDaily && '上次 ' + db.lastDaily}
            </small>
          </div>
          <Switch
            label="每日收盘研究简报"
            value={db.daily}
            change={() => edit({ type: 'daily', enabled: !db.daily })}
          />
        </div>
        <div className="listRow">
          <div>
            <h3>自动解读新提醒</h3>
            <small>
              {db.serverAI
                ? '开启后，系统将把新提醒和对应证据发送给服务端模型，可能产生费用。解读保存在通知记录中。'
                : '在 .env 配置服务端模型后可开启。未启用时，规则提醒仍会运行。'}
            </small>
          </div>
          {db.serverAI || db.automatedAI ? (
            <Switch
              label="自动解读新提醒"
              value={db.automatedAI}
              change={() => edit({ type: 'automatedAI', enabled: !db.automatedAI })}
            />
          ) : (
            <Button onClick={() => setPage('settings')}>连接设置</Button>
          )}
        </div>
        {db.smart.map((r) => (
          <div className="listRow" key={r.id}>
            <div>
              <button className="more" onClick={() => inspect(r.symbol)}>
                {r.name} · {r.snapshot?.label || '等待复核'}
              </button>
              <small>
                {!r.enabled ? '已暂停' : r.error || r.snapshot?.reason}　
                {r.checked ? '检查于 ' + stamp(r.checked) : ''}
              </small>
            </div>
            <div className="actions">
              <Switch
                label="切换智能监测"
                value={r.enabled}
                change={() => edit({ type: 'switch', list: 'smart', id: r.id, enabled: !r.enabled })}
              />
              <Icon
                label="删除智能监测"
                onClick={() => edit({ type: 'remove', list: 'smart', id: r.id })}
              >
                <Trash2 />
              </Icon>
            </div>
          </div>
        ))}
      </Panel>
      <Panel
        title="榜单订阅"
        actions={
          <Button onClick={() => setPage('home')}>
            <Plus />
            选择榜单
          </Button>
        }
      >
        <p className="fine">
          在股票或基金优选页设好筛选条件，点击「订阅前五」。服务运行期间约每 6
          小时更新一次。按所选模型评分排序，首次记录名单，随后仅在出现新成员时通知。有效样本不足 70%
          时暂停更新。
        </p>
        {db.subscriptions.map((r) => (
          <div className="listRow" key={r.id}>
            <div>
              <h3>{r.title}</h3>
              <small>
                {!r.enabled ? '已暂停' : r.status || '监测中'}
                {r.scanned ? ' · ' + stamp(r.scanned) : ''}
              </small>
              <div className="actions wrap" style={{ marginTop: 8 }}>
                {r.members.map((m) => (
                  <button
                    key={m.symbol}
                    className="textBtn"
                    title={m.date}
                    onClick={() => inspect(m.symbol)}
                  >
                    {m.name} · {m.score.toFixed(1)}
                  </button>
                ))}
                {!r.members.length && <small>暂无符合条件的标的</small>}
              </div>
            </div>
            <div className="actions">
              <Switch
                label="启用榜单订阅"
                value={r.enabled}
                change={() =>
                  edit({ type: 'switch', list: 'subscriptions', id: r.id, enabled: !r.enabled })
                }
              />
              <Icon
                label="删除榜单订阅"
                onClick={() => edit({ type: 'remove', list: 'subscriptions', id: r.id })}
              >
                <Trash2 />
              </Icon>
            </div>
          </div>
        ))}
      </Panel>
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
                <Icon
                  label="删除提醒"
                  onClick={() => edit({ type: 'remove', list: 'alerts', id: a.id })}
                >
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
              <button
                className="more"
                onClick={() =>
                  ask(
                    '请复核这条提醒，关注导致判断失效的证据。',
                    JSON.stringify({ event: { title: e.title, body: e.body, evidence: e.evidence } }),
                  )
                }
              >
                AI 复核
              </button>
              {e.analysis && <p className="autoAnalysis">{e.analysis}</p>}
              <small>
                {stamp(e.time)}
                {e.delivery && ' · Webhook ' + e.delivery}
              </small>
            </div>
          ))}
          {!db.events.length && <Empty>没有新的提醒</Empty>}
        </Panel>
      </div>
    </>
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
  const [code, set] = useState(d.s || '')
  const [op, select] = useState('above'),
    [busy, setBusy] = useState(false)
  const s = norm(code)
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    setBusy(true)
    const ok = await edit(
      { type: 'alert', symbol: s, op, threshold: Number(fd.get('threshold')) },
      '已创建提醒',
    )
    setBusy(false)
    if (ok) open(null)
  }
  return (
    <Modal title="创建提醒">
      <form className="form" onSubmit={save}>
        <Field title="标的代码 · 场外基金加 f 前缀">
          <input
            autoFocus
            required
            list="securities"
            placeholder="如 600519、00700、AAPL、f110022"
            value={code}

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
        <Button className="primary" disabled={busy || !s}>
          {busy ? '校验行情中…' : '创建提醒'}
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
  if (d.type === 'search') return <SearchBox />
  if (d.type === 'alert') return <Entry d={d} />
  if (d.type === 'feed') return <Feeds />
  return (
    <Modal title="如何理解这些指标">
      <div className="copy">
        <h3>回报与回撤</h3>
        <p>
          区间回报率以期末价格除以期初价格再减
          1。最大回撤是历史曲线相对之前最高点的最大跌幅。年化收益按样本期复利折算。
        </p>
        <h3>夏普与索提诺比率</h3>
        <p>
          夏普比率用日超额收益的均值除以样本标准差，再按年化因子调整。索提诺比率只对低于目标的收益偏差计算风险。无风险利率与目标年收益假设均为
          2%，一般按 252 日年化，货币基金按 365 日。
        </p>
        <h3>样本限制</h3>
        <p>
          分母为零时显示横线。短期样本年化可能产生极端数值。不同资产的估值、风险与交易日历存在差异。指标用于研究，无法预测未来回报。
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
            <small>{db.serverModel || '服务端模型'} · 使用服务器中已配置的地址和密钥。</small>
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
              多台设备应访问同一台持续运行的 HTTPS 服务。自选、订阅和提醒随服务保存，当前为单用户工作区。
            </p>
            <p>本机数据存储于 data 目录。分享设备前请关闭页面并保护访问口令。</p>
          </div>
        </Panel>
      </div>
    </div>
  )
}
export function Assistant() {
  const { thread, setThread, thinking, ask, ai, setPage, brief, inspect, db } = useApp()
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
            {ai.protocol === 'server' ? db.serverModel || '服务端模型' : ai.model || '配置模型'}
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
            <h2>今天想研究什么？</h2>
            <QuickResearch />
            <p>未接入模型时可用本地规则查看风险摘要。配置模型后，提问会发送给所选服务。</p>
            <div className="suggestions">
              {['寻找科技股机会', '康波与宏观周期', '筛选建仓和补仓观察', '比较榜单前三名'].map((s) => (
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
              {m.target && (
                <div className="actions wrap evidence3">
                  <Button onClick={() => inspect(m.target!)}>查看原始资料</Button>
                  {!m.cash && <SmartButton s={m.target} />}
                </div>
              )}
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
            {thread.length ? '当前研究资料' : brief ? '最近浏览的榜单和风险指标' : '自选行情'}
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
      <p className="fine">
        附带资料时按问题提取代码、财报、行情或宏观数据及最多四条近期对话。模型输出请核实。
      </p>
    </Panel>
  )
}
