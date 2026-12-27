import { useState } from 'react'
import {
  ArrowUpRight,
  ArrowDownRight,
  Wallet,
  ChartNoAxesCombined,
  Target,
  TrendingUp,
  Eye,
  EyeOff,
  Plus,
  Download,
  Pencil,
  Trash2,
  ExternalLink,
  Info,
  BellPlus,
  Star,
  ArrowRight,
  Search,
} from 'lucide-react'
import { stats } from '../shared/engine.mjs'
import { ticker, currency } from '../shared/symbol.mjs'
import { color, fmt, pct, signed, price, nameOf, stamp, time, csv } from './data'
import { useApp, Button, Icon, Panel, Empty, Returns, More, Mode, Spark, Metrics, Tabs } from './ui'
export function Allocation() {
  const { p, setPage, page } = useApp()
  let offset = 0
  return (
    <Panel
      title="资产配置"
      className="allocation"
      actions={
        page === 'home' ? (
          <Icon label="持仓详情" onClick={() => setPage('holdings')}>
            <ArrowUpRight />
          </Icon>
        ) : null
      }
    >
      {p.asset > 0 ? (
        <>
          <div className="ring">
            <svg viewBox="0 0 168 168" aria-label="资产配置比例">
              <circle cx="84" cy="84" r="70" stroke="var(--soft)" strokeWidth="21" fill="none" />
              {p.alloc.map((g) => {
                const off = offset
                offset += g.pct
                const gap = p.alloc.length === 1 ? 0 : Math.min(0.68, g.pct * 0.3)
                return (
                  <circle
                    key={g.name}
                    cx="84"
                    cy="84"
                    r="70"
                    pathLength="100"
                    transform="rotate(-90 84 84)"
                    stroke={g.c}
                    strokeWidth="21"
                    strokeDasharray={Math.max(0, g.pct - gap) + ' 100'}
                    strokeDashoffset={-off - gap / 2}
                    fill="none"
                  >
                    <title>{g.name + ' ' + fmt(g.pct) + '% · ¥' + fmt(g.val)}</title>
                  </circle>
                )
              })}
            </svg>
            <div>
              <b>{p.rows.length}</b>
              <small>持仓标的</small>
            </div>
          </div>
          <div className="allocKeys">
            {p.alloc.map((g) => (
              <div key={g.name} title={'¥' + fmt(g.val)}>
                <i style={{ background: g.c }} />
                {g.name}
                <b>{fmt(g.pct, 1)}%</b>
              </div>
            ))}
          </div>
        </>
      ) : (
        <Empty>添加持仓后查看配置</Empty>
      )}
    </Panel>
  )
}
export function Overview() {
  const { p, db, open, setPage } = useApp()
  const [hide, setHide] = useState(false)
  const { asset, roi, daily, dailyPct, profit, metrics: m, values } = p
  const rows = [
    {
      name: '总资产',
      value: '¥' + fmt(asset),
      suffix: 'CNY',
      c: '#376bfa',
      icon: Wallet,
      sub: (
        <>
          <span>累计盈亏</span> <b className={color(profit)}>{hide ? '••••' : signed(profit)}</b>
        </>
      ),
      spark: values.slice(-32),
    },
    {
      name: '当日盈亏',
      value: signed(daily),
      suffix: 'CNY',
      c: '#f25663',
      icon: TrendingUp,
      sub: (
        <>
          <span className={'badge ' + color(dailyPct)}>
            {dailyPct >= 0 ? <ArrowUpRight /> : <ArrowDownRight />}
            {pct(dailyPct)}
          </span>{' '}
          <span>较昨日</span>
        </>
      ),
      tone: color(daily),
      spark: values.slice(-28).map((n, i, a) => (i ? n - a[i - 1] : 0)),
    },
    {
      name: '累计收益率',
      value: pct(roi),
      c: '#8b5cf6',
      icon: ChartNoAxesCombined,
      sub: (
        <>
          <span>年化收益</span> <b className={color(m.cagr)}>{m.n ? pct(m.cagr) : '—'}</b>
        </>
      ),
      tone: color(roi),
      spark: values.slice(-64).filter((_, i) => i % 2 === 0),
    },
    {
      name: '夏普比率',
      value: fmt(m.sharpe),
      c: '#f39a28',
      icon: Target,
      sub: (
        <>
          <span>最大回撤</span> <b className="down">{m.n ? pct(m.dd) : '—'}</b>
        </>
      ),
      spark: values
        .slice(-30)
        .map(
          (_, i) =>
            stats(values.slice(Math.max(0, values.length - 60 + i), values.length - 30 + i + 1))
              .sharpe ?? 0,
        ),
    },
  ]
  return (
    <>
      <div className="kpis">
        {rows.map((r, i) => (
          <section className="panel kpi" key={r.name}>
            <div className="klabel">
              <span style={{ color: r.c, background: r.c + '17' }}>
                <r.icon />
              </span>
              {r.name}
              {r.suffix && <small>({r.suffix})</small>}
              {i === 0 ? (
                <Icon label={hide ? '显示金额' : '隐藏金额'} onClick={() => setHide(!hide)}>
                  {hide ? <EyeOff /> : <Eye />}
                </Icon>
              ) : i === 3 ? (
                <Icon label="指标说明" onClick={() => open({ type: 'help' })}>
                  <Info />
                </Icon>
              ) : null}
            </div>
            <strong className={r.tone}>{hide && i < 2 ? '••••••' : r.value}</strong>
            <div className="ksub">{r.sub}</div>
            <div className="kgraph">
              <Spark values={r.spark} c={i === 1 && daily < 0 ? 'var(--down)' : r.c} />
            </div>
          </section>
        ))}
      </div>
      {!db.demo && (
        <div className="notice">
          {!p.rows.length
            ? '我的组合尚无持仓。录入人民币股票、ETF 或场外基金后即可分析。'
            : '曲线按当前份额回算历史表现，累计收益率按录入的持仓成本计算。'}
          <button onClick={() => setPage('holdings')}>
            管理持仓 <ArrowRight size={14} />
          </button>
        </div>
      )}
      <div className="split">
        <Returns
          values={p.values}
          base={p.base}
          dates={p.dates}
          labels={[db.demo ? '演示组合' : '我的组合', '沪深300']}
        />
        <Allocation />
      </div>
      <div className="split bottom">
        <Watch compact />
        <FeedList compact />
      </div>
    </>
  )
}
export function Watch({ compact = false }: { compact?: boolean }) {
  const { q, db, open, series, inspect, setPage, edit, loading } = useApp()
  const [filter, set] = useState('全部')
  const groups = ['全部', 'A 股', '港股', '美股', '基金']
  const [sort, sortBy] = useState(0)
  const items = db.watch
    .filter(
      (s) =>
        filter === '全部' ||
        filter ===
          (s.startsWith('f') || /^(sh5|sz1)/.test(s)
            ? '基金'
            : currency(s) === 'HKD'
              ? '港股'
              : currency(s) === 'USD'
                ? '美股'
                : 'A 股'),
    )
    .sort((a, b) => sort * ((q[a]?.change ?? 0) - (q[b]?.change ?? 0)))
    .slice(0, compact ? 6 : 40)
  return (
    <Panel
      title="自选行情"
      actions={
        compact ? (
          <More onClick={() => setPage('watch')} />
        ) : (
          <Button onClick={() => open({ type: 'search' })}>
            <Plus />
            添加自选
          </Button>
        )
      }
      className="watch"
    >
      {!compact && (
        <div className="inside">
          <Tabs options={groups} value={filter} onChange={set} />
        </div>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>名称 / 代码</th>
              <th>最新价</th>
              <th>
                <button onClick={() => sortBy(sort === -1 ? 1 : -1)}>
                  涨跌幅 {sort === 1 ? '↑' : sort === -1 ? '↓' : '↕'}
                </button>
              </th>
              <th className="hideXS">近 30 日</th>
              {!compact && <th>行情时间</th>}
              <th className={compact ? 'hideXS' : ''}>{compact ? '提醒' : '操作'}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => {
              const r = q[s],
                title = nameOf(s, q),
                list = series[s]?.slice(-30).map((b) => b.price) || []
              const tone = color(r?.change)
              return (
                <tr key={s}>
                  <td>
                    <button className="stock" onClick={() => inspect(s)}>
                      <span className={'stockMark ' + s}>
                        {s.startsWith('us') ? ticker(s).slice(0, 1) : title.slice(0, 1)}
                      </span>
                      <span>
                        {title}
                        <small>
                          {ticker(s)} · {s.startsWith('f') ? '基金' : s.slice(0, 2).toUpperCase()}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>{r ? price(r) : loading ? '…' : '—'}</td>
                  <td>
                    <span className={'quoteTag ' + tone}>
                      {r ? (r.cash ? signed(r.change, 4) + '%' : pct(r.change)) : '—'}
                    </span>
                  </td>
                  <td className="hideXS">
                    <Spark values={list} c={list.at(-1)! >= list[0] ? 'var(--up)' : 'var(--down)'} />
                  </td>
                  {!compact && (
                    <td>
                      <small>{r?.asOf || '暂无数据'}</small>
                    </td>
                  )}
                  <td className={compact ? 'hideXS' : ''}>
                    <div className="actions">
                      <Icon label={'为' + title + '设置提醒'} onClick={() => open({ type: 'alert', s })}>
                        <BellPlus />
                      </Icon>
                      {!compact && (
                        <Icon
                          label="移除自选"
                          onClick={() => edit({ type: 'watch', symbol: s, add: false }, '已移除自选')}
                        >
                          <Star fill="#ffb748" color="#ffb748" />
                        </Icon>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!items.length && (
        <Empty>
          暂无此类自选<Button onClick={() => open({ type: 'search' })}>搜索标的</Button>
        </Empty>
      )}
      {!compact && (
        <p className="fine">
          腾讯财经、天天基金 · 行情可能延迟，各市场按当地时间显示。30 日走势按区间涨跌着色。
        </p>
      )}
    </Panel>
  )
}
export function Markets() {
  const { q, series, inspect } = useApp()
  return (
    <>
      <div className="kpis">
        {['sh000001', 'sz399001', 'sz399006', 'sh000300'].map((s) => (
          <button key={s} className="panel market" onClick={() => inspect(s)}>
            <span>
              {nameOf(s, q)} <small>{ticker(s)}</small>
            </span>
            <strong>{price(q[s])}</strong>
            <b className={color(q[s]?.change)}>{pct(q[s]?.change)}</b>
            <Spark
              c={q[s]?.change < 0 ? 'var(--down)' : 'var(--up)'}
              values={(series[s] || []).slice(-35).map((b) => b.price)}
            />
          </button>
        ))}
      </div>
      <Watch />
    </>
  )
}
export function FeedList({ compact = false }: { compact?: boolean }) {
  const { news, failed, newsBusy, setPage, open } = useApp()
  const [filter, set] = useState('')
  const items = news
    .filter((a) => (a.title + a.source + a.intro).toLowerCase().includes(filter.toLowerCase()))
    .slice(0, compact ? 5 : 120)
  return (
    <Panel
      title={compact ? '市场快讯' : '订阅动态'}
      className="feed"
      actions={
        compact ? (
          <More onClick={() => setPage('news')} />
        ) : (
          <label className="searchInput">
            <Search size={16} />
            <input placeholder="筛选标题和来源" value={filter} onChange={(e) => set(e.target.value)} />
          </label>
        )
      }
    >
      {!compact && !!failed.length && <p className="fine error">读取失败 · {failed.join('、')}</p>}
      <div className={'stories ' + (compact ? 'short' : '')}>
        {items.map((a) => (
          <a href={a.url} key={a.url} rel="noopener noreferrer" target="_blank">
            <small>
              {a.time ? (compact ? time(a.time) : stamp(a.time)) : '—'}
              <span>{a.source}</span>
            </small>
            <strong>
              {a.title}
              {!compact && <ExternalLink size={13} />}
            </strong>
            {!compact && a.intro && <p>{a.intro}</p>}
          </a>
        ))}
      </div>
      {!items.length && (
        <Empty busy={newsBusy}>
          {newsBusy ? '正在更新资讯' : filter ? '没有匹配的资讯' : '暂无可用的订阅内容'}
          {!newsBusy && !filter && <Button onClick={() => open({ type: 'feed' })}>订阅管理</Button>}
        </Empty>
      )}
    </Panel>
  )
}
export function Holdings() {
  const { db, p, open, edit, inspect } = useApp()
  const m = p.metrics
  function download() {
    csv((db.demo ? '演示' : '我的') + '持仓', [
      ['代码', '名称', '分类', '份额', '成本价', '最新价', '市值', '行情时间'],
      ...p.rows.map((r) => [
        r.symbol,
        r.name,
        r.category,
        r.qty,
        r.cost,
        r.price,
        r.price * r.qty,
        r.asOf,
      ]),
      ['现金', '', '', '', '', '', p.cash],
    ])
  }
  return (
    <>
      <div className="split">
        <Panel title="组合分析" actions={<Mode />}>
          <Metrics
            items={[
              ['总资产 (CNY)', fmt(p.asset)],
              ['累计盈亏', signed(p.profit)],
              ['持仓回报率', pct(p.roi)],
              ['现金余额', fmt(p.cash)],
              ['年化波动率', m.n ? fmt(m.vol) + '%' : '—'],
              ['最大回撤', m.n ? pct(m.dd) : '—'],
              ['夏普比率', fmt(m.sharpe)],
              ['索提诺比率', fmt(m.sortino)],
            ]}
          />
          <p className="fine">
            {db.demo
              ? '演示组合使用合成价格与模拟基准，金额仅作功能展示。'
              : '当前份额按可用共同日期回算，未计历史调仓、交易费用或出入金。价格缺失时暂停汇总。'}
          </p>
        </Panel>
        <Allocation />
      </div>
      <Panel
        title="持仓明细"
        actions={
          <div className="actions">
            {!db.demo && <Button onClick={() => open({ type: 'cash' })}>更新现金</Button>}
            <Button onClick={download}>
              <Download />
              导出
            </Button>
          </div>
        }
      >
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['标的', '数量', '成本价', '最新价', '市值', '浮动盈亏', '回报率', '占比', '操作'].map(
                  (v) => (
                    <th key={v}>{v}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {p.rows.map((r) => {
                const n = (r.price - r.cost) * r.qty
                return (
                  <tr key={r.symbol}>
                    <td>
                      <button className="link" onClick={() => inspect(r.symbol)}>
                        {r.name}
                        <small>
                          {ticker(r.symbol)} · {r.category}
                        </small>
                      </button>
                    </td>
                    <td>{fmt(r.qty)}</td>
                    <td>{fmt(r.cost, 4)}</td>
                    <td title={r.asOf}>{fmt(r.price, 4)}</td>
                    <td>{fmt(r.price * r.qty)}</td>
                    <td className={color(n)}>{signed(n)}</td>
                    <td className={color(n)}>{pct((r.price / r.cost - 1) * 100)}</td>
                    <td>{fmt((100 * r.price * r.qty) / p.asset)}%</td>
                    <td>
                      {db.demo ? (
                        '演示'
                      ) : (
                        <div className="actions">
                          <Icon label="修改持仓" onClick={() => open({ type: 'position', s: r.symbol })}>
                            <Pencil />
                          </Icon>
                          <Icon
                            label="删除持仓"
                            onClick={() => {
                              if (confirm('删除这项持仓记录？'))
                                edit({ type: 'remove', list: 'positions', id: r.symbol })
                            }}
                          >
                            <Trash2 />
                          </Icon>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!p.rows.length && (
          <Empty>
            还没有持仓<Button onClick={() => open({ type: 'position' })}>添加第一笔持仓</Button>
          </Empty>
        )}
      </Panel>
    </>
  )
}
