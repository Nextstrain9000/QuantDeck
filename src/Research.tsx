import { Insights } from './Insights'
import { windowBars } from '../shared/rank.mjs'
import { FundScreen } from './FundScreen'
import { useState, useEffect } from 'react'
import { Sparkles, ExternalLink, Star, Search, BellPlus, GitCompareArrows } from 'lucide-react'
import { Candles } from './Candles'
import { ticker } from '../shared/symbol.mjs'
import { stats, rsi, avg } from '../shared/engine.mjs'
import { api, err, color, fmt, pct, price, changeSeries, type Fund } from './data'
import { useApp, Button, Panel, Empty, Curve, Metrics, Tabs, periods, Modal } from './ui'
export function Funds() {
  const { symbol, db, edit, ask, open, compare, toggleCompare } = useApp()
  const init = symbol.startsWith('f') ? symbol.slice(1) : '110022'
  const [code, set] = useState(init),
    [f, setF] = useState<Fund>(),
    [error, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [range, setRange] = useState('近1年')
  async function lookup(c: string) {
    set(c)
    setBusy(true)
    setErr('')
    setF(undefined)
    try {
      if (!/^\d{6}$/.test(c)) throw Error('请输入六位基金代码')
      setF(await api<Fund>('fund/' + c))
    } catch (e) {
      setErr(err(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    lookup(init)
  }, [init])
  const periodBars = windowBars(f?.bars || [], periods[range])
  const data = periodBars.length ? periodBars : f?.bars || []
  const xs = data.map((b) => b.price),
    b = data.at(-1)
  const m = stats(xs, 0.02, f?.cash ? 365 : 252)
  const s = 'f' + f?.code,
    has = db.watch.includes(s)
  return (
    <>
      <div className="panel fundLookup">
        <form
          className="actions"
          onSubmit={(e) => {
            e.preventDefault()
            lookup(code)
          }}
        >
          <input
            aria-label="基金代码"
            placeholder="输入六位基金代码"
            inputMode="numeric"
            required
            value={code}
            onChange={(e) => set(e.target.value.trim())}
          />
          <Button className="primary" disabled={busy}>
            <Search />
            查询基金
          </Button>
        </form>
        <div className="actions wrap">
          {[
            ['股票型', '110022'],
            ['混合型', '005827'],
            ['债券型', '000171'],
            ['货币型', '000198'],
            ['指数型', '161725'],
            ['QDII', '270042'],
          ].map(([t, c]) => (
            <button className="textBtn" key={c} disabled={busy} onClick={() => lookup(c)}>
              {t} · {c}
            </button>
          ))}
        </div>
      </div>
      {f && b ? (
        <>
          <Panel
            title={
              <>
                {f.name}{' '}
                <small>
                  {f.code} · {f.type}
                </small>
              </>
            }
            actions={
              <div className="actions wrap">
                <Button
                  onClick={() =>
                    edit({ type: 'watch', symbol: s, add: !has }, has ? '已移除' : '已加入自选')
                  }
                >
                  <Star fill={has ? 'currentColor' : 'none'} />
                  {has ? '已自选' : '加入自选'}
                </Button>
                {!f.cash && (
                  <Button onClick={() => open({ type: 'alert', s })}>
                    <BellPlus />
                    提醒
                  </Button>
                )}
                <Button onClick={() => toggleCompare(s)}>
                  <GitCompareArrows />
                  {compare.includes(s) ? '移出对比' : '加入对比'}
                </Button>
                <Button
                  className="primary"
                  onClick={() =>
                    ask(
                      '解读这只基金的投资范围、历史风险与申赎限制，说明还需核实的资料。',
                      JSON.stringify({
                        ...f,
                        bars: undefined,
                        latest: b,
                        from: data[0].date,
                        metrics: { ...m, drawdowns: undefined },
                      }),
                    )
                  }
                >
                  <Sparkles />
                  AI 解读
                </Button>
              </div>
            }
          >
            <div className="inside">
              <div className="notice">
                <strong>{f.tags}</strong>
                <span>平台状态仅供参考，额度与资格以销售机构当日确认为准。</span>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={'https://fund.eastmoney.com/' + f.code + '.html'}
                >
                  天天基金 <ExternalLink size={14} />
                </a>
              </div>
            </div>
            <Metrics
              items={[
                [f.cash ? '万份收益 (元)' : '单位净值', fmt(b.nav, 4)],
                [f.cash ? '七日年化' : '日涨跌幅', f.cash ? fmt(b.seven, 3) + '%' : pct(b.change)],
                ['区间回报', pct(m.roi)],
                ['最大回撤', pct(m.dd)],
                ['年化波动', fmt(m.vol) + '%'],
                ['夏普比率', fmt(m.sharpe)],
                ['索提诺比率', fmt(m.sortino)],
                ['净值日期', b.date],
              ]}
            />
          </Panel>
          <Insights key={s} s={s} />
          <div className="split">
            <Panel
              title="区间收益"
              actions={<Tabs options={Object.keys(periods)} value={range} onChange={setRange} />}
            >
              <Curve xs={changeSeries(xs)} dates={data.map((d) => d.date)} labels={['累计回报']} />
              <p className="fine">
                {!periodBars.length && '区间数据不足，展示可用记录 · '}
                {data[0].date} 至 {b.date} ·{' '}
                {f.cash
                  ? '按万份收益近似复利，365 日年化。货币基金波动很小，风险比率可能出现极值'
                  : '按披露日涨幅串联，252 日年化'}
                ，无风险年利率假设为 2%。
              </p>
            </Panel>
            <Panel title="基金档案">
              <div className="facts">
                {[
                  ['基金经理', f.manager],
                  ['管理人', f.company],
                  ['成立日', f.established],
                  ['规模 (亿元)', fmt(f.scale / 1e8) + ' · ' + (f.scaleDate || '—')],
                  ['管理费 / 托管费', f.management + ' / ' + f.trust],
                  ['基准', f.benchmark],
                ].map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <span>{v || '—'}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
          <FundScreen f={f} watch={db.watch} lookup={lookup} />
        </>
      ) : (
        <Panel title="基金档案">
          <Empty busy={busy} error={!!error}>
            {error || '正在读取档案、申购状态与历史净值…'}
          </Empty>
        </Panel>
      )}
    </>
  )
}
export function Stock({ s }: { s: string }) {
  const { q, series, load, db, edit, open, ask, compare, toggleCompare } = useApp()
  const [range, set] = useState('近3月'),
    [mode, choose] = useState('走势')
  const r = q[s],
    bars = series[s] || [],
    periodBars = windowBars(bars, periods[range]),
    sub = periodBars.length ? periodBars : bars,
    xs = bars.map((b) => b.price),
    m = stats(sub.map((b) => b.price)),
    has = db.watch.includes(s)
  useEffect(() => {
    load(s)
  }, [s])
  return (
    <Modal title={(r?.name || ticker(s)) + ' · ' + ticker(s)} wide>
      {r ? (
        <>
          <div className="line">
            <strong className={'big ' + color(r.change)}>
              {price(r)}　{pct(r.change)}
            </strong>
            <small>
              {r.currency} · {r.asOf}
            </small>
          </div>
          <Metrics
            items={[
              ['开盘', fmt(r.open)],
              ['最高', fmt(r.high)],
              ['最低', fmt(r.low)],
              ['昨收', fmt(r.prev)],
            ]}
          />
          <div className="line">
            <Tabs options={['走势', '日 K']} value={mode} onChange={choose} />
            <Tabs options={Object.keys(periods)} value={range} onChange={set} />
          </div>
          {bars.length ? (
            mode === '日 K' ? (
              <Candles bars={bars} count={sub.length} />
            ) : (
              <Curve
                xs={sub.map((b) => b.price)}
                dates={sub.map((b) => b.date)}
                unit=""
                labels={['收盘']}
              />
            )
          ) : (
            <Empty busy={!series[s]}>{series[s] ? '暂无历史数据' : '读取日线…'}</Empty>
          )}
          {!!bars.length && (
            <Metrics
              items={[
                ['区间收益', pct(m.roi)],
                ['最大回撤', pct(m.dd)],
                ['夏普比率', fmt(m.sharpe)],
                ['索提诺比率', fmt(m.sortino)],
                ['年化波动', fmt(m.vol) + '%'],
                ['市盈率', r.pe != null && r.pe < 0 ? '亏损' : fmt(r.pe)],
                ['MA20', xs.length >= 20 ? fmt(avg(xs.slice(-20))) : '—'],
                ['RSI14', xs.length >= 15 ? fmt(rsi(xs)) : '—'],
              ]}
            />
          )}
          <div className="actions wrap">
            <Button
              onClick={() =>
                edit({ type: 'watch', symbol: s, add: !has }, has ? '已移除' : '已加入自选')
              }
            >
              <Star fill={has ? 'currentColor' : 'none'} />
              {has ? '已自选' : '加入自选'}
            </Button>
            <Button onClick={() => open({ type: 'alert', s })}>
              <BellPlus />
              提醒
            </Button>
            <Button onClick={() => toggleCompare(s)}>
              <GitCompareArrows />
              {compare.includes(s) ? '移出对比' : '加入对比'}
            </Button>
            <Button
              className="primary"
              onClick={() =>
                ask(
                  '解释这只标的近期表现、波动与风险。',
                  JSON.stringify({
                    quote: r,
                    from: sub[0]?.date,
                    metrics: { ...m, drawdowns: undefined },
                  }),
                )
              }
            >
              <Sparkles />
              AI 解读
            </Button>
          </div>
          <Insights key={s} s={s} />
          <p className="fine">
            {sub.length > 0 && (
              <>
                {!periodBars.length && '区间数据不足，展示可用记录 · '}
                {sub[0].date} 至 {sub.at(-1)?.date} ·{' '}
              </>
            )}
            报价 · 腾讯财经　日线 · {bars.at(-1)?.source || '暂不可用'}
            。行情可能延迟，复权口径随数据源而异。
          </p>
        </>
      ) : (
        <Empty busy={!series[s]}>{series[s] ? '未找到行情，请核对代码' : '加载中…'}</Empty>
      )}
    </Modal>
  )
}
