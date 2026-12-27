import { useState } from 'react'
import { Plus, ExternalLink, BellPlus, Star, Search } from 'lucide-react'
import { ticker, currency } from '../shared/symbol.mjs'
import { color, pct, signed, price, nameOf, stamp, time } from './data'
import { useApp, Button, Icon, Panel, Empty, More, Spark, Tabs } from './ui'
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
