import { useState, useEffect } from 'react'
import {
  Play,
  Pause,
  Trash2,
  Sparkles,
  Download,
  ExternalLink,
  Star,
  Search,
  FlaskConical,
  BellPlus,
} from 'lucide-react'
import { FundScreen } from './FundScreen'
import { Candles } from './Candles'
import { norm, ticker, currency } from '../shared/symbol.mjs'
import { stats, defaults, strategies, backtest, rsi, avg } from '../shared/engine.mjs'
import {
  api,
  err,
  color,
  fmt,
  pct,
  price,
  stamp,
  csv,
  changeSeries,
  type Config,
  type Fund,
  type Bar,
  type Trade,
} from './data'
import { useApp, Button, Icon, Panel, Empty, Curve, Metrics, Field, Tabs, periods, Modal } from './ui'
const tradeLabel: Record<string, string> = { buy: '买入', sell: '卖出', wait: '保持' }
const stratNames: Record<string, string> = strategies
const logic: Record<string, string> = {
  ma: '短均线高于长均线时入场，低于时退出。',
  rsi: '短周期简单 RSI 低于 30 时入场，高于 70 时退出。长周期用于预热。',
  breakout: '突破前一长周期最高收盘价时入场，跌破前一短周期最低收盘价时退出。',
  hold: '空仓时买入，持有至结束。启用止损后会在离场次日重新入场。',
}
export function Trades({ trades }: { trades: Trade[] }) {
  return trades.length ? (
    <div className="scroll trades">
      <table>
        <thead>
          <tr>
            {['成交日', '方向', '成交价', '份额', '费用', '平仓盈亏'].map((v) => (
              <th key={v}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trades
            .slice()
            .reverse()
            .map((t) => (
              <tr key={t.date}>
                <td>{t.date}</td>
                <td className={t.action === 'buy' ? 'up' : 'down'}>{tradeLabel[t.action]}</td>
                <td>{fmt(t.price, 3)}</td>
                <td>{fmt(t.qty)}</td>
                <td>{fmt(t.fee)}</td>
                <td>{fmt(t.pnl)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>尚未产生交易</Empty>
  )
}
export function Jobs() {
  const { db, edit, setPage } = useApp()
  return (
    <Panel
      title="自动模拟"
      actions={
        <Button onClick={() => setPage('strategy')}>
          <FlaskConical />
          回测新策略
        </Button>
      }
    >
      <p className="fine">
        各策略独立记账，每分钟检查一次，仅在完整日线更新后执行。服务暂停期间不会实时运行，重启将按可用日线补算。手动暂停后重新启用会跳过暂停期。无券商连接。
      </p>
      {db.jobs.map((j) => (
        <div className="job" key={j.id}>
          <div className="line">
            <h3>
              {ticker(j.symbol)} · {stratNames[j.config.kind]}{' '}
              <small>{j.enabled ? '监控中' : '已暂停'}</small>
            </h3>
            <div className="actions">
              <Icon
                label={j.enabled ? '暂停' : '启动'}
                onClick={() => edit({ type: 'switch', list: 'jobs', id: j.id, enabled: !j.enabled })}
              >
                {j.enabled ? <Pause /> : <Play />}
              </Icon>
              <Icon
                label="删除模拟策略"
                onClick={() => {
                  if (confirm('删除该策略和它的模拟流水？'))
                    edit({ type: 'remove', list: 'jobs', id: j.id })
                }}
              >
                <Trash2 />
              </Icon>
            </div>
          </div>
          <small>
            {stamp(j.created)} 启动 · 周期 {j.config.fast}/{j.config.slow} · 单边 {j.config.fee} bp ·
            仓位 {j.config.allocation}% · 止损 {j.config.stop}%
          </small>
          <Metrics
            items={[
              [currency(j.symbol) + ' 净值', fmt(j.book.value)],
              ['回报率', pct((j.book.value / j.config.capital - 1) * 100)],
              ['持仓份额', fmt(j.book.qty)],
              ['下个收盘动作', j.enabled ? tradeLabel[j.book.action] : '暂停'],
            ]}
          />
          <details>
            <summary>
              {j.book.date} · 模拟流水 ({j.book.trades.length})
            </summary>
            <Trades trades={j.book.trades} />
          </details>
          {j.error && <p className="error">{j.error}</p>}
        </div>
      ))}
      {!db.jobs.length && <Empty>运行回测后，可开启独立的自动模拟账户。</Empty>}
    </Panel>
  )
}
type Result = { cfg: Config; s: string; bars: Bar[]; result: ReturnType<typeof backtest> }
function Compare({ run }: { run: Result }) {
  const [tab, choose] = useState('策略对比')
  return (
    <Panel
      title="风险分析"
      actions={<Tabs value={tab} options={['策略对比', '回撤曲线']} onChange={choose} />}
    >
      {tab === '策略对比' ? (
        <>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '策略',
                    '累计回报',
                    '相对买入持有',
                    '最大回撤',
                    '夏普比率',
                    '索提诺比率',
                    '平仓胜率',
                    '交易次数',
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(stratNames).map(([kind, name]) => {
                  const r = backtest(run.bars, { ...run.cfg, kind })
                  return (
                    <tr key={kind}>
                      <td>
                        {name}
                        {kind === run.cfg.kind ? ' · 当前' : ''}
                      </td>
                      <td className={color(r.stats.roi)}>{pct(r.stats.roi)}</td>
                      <td>{fmt(r.stats.roi - r.baseStats.roi)} 个百分点</td>
                      <td>{pct(r.stats.dd)}</td>
                      <td>{fmt(r.stats.sharpe)}</td>
                      <td>{fmt(r.stats.sortino)}</td>
                      <td>{r.win == null ? '—' : fmt(r.win) + '%'}</td>
                      <td>{r.trades.length}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="fine">
            四种策略共用样本、仓位、止损与费用。相对回报以同期标的全额持有、不含费用的价格涨跌为基准。比较结果仅反映该历史区间。
          </p>
        </>
      ) : (
        <Curve
          xs={run.result.stats.drawdowns}
          base={run.result.baseStats.drawdowns}
          dates={run.result.dates}
          labels={['策略回撤', '基准回撤']}
        />
      )}
    </Panel>
  )
}
export function Strategy() {
  const { symbol, edit, ask, setPage } = useApp()
  const [cfg, setCfg] = useState<Config>({ ...defaults })
  const [code, setCode] = useState(symbol && !symbol.startsWith('f') ? symbol : 'sh510300')
  const [run, setRun] = useState<Result | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function calculate() {
    const s = norm(code)
    if (!s) return setError('请输入可识别的证券代码')
    if (s.startsWith('f')) return setError('场外基金申赎采用不同成交机制，请在基金研究查看。')
    if (cfg.fast >= cfg.slow) return setError('短周期必须小于长周期')
    setBusy(true)
    setError('')
    try {
      const bars = await api<Bar[]>('history/' + s)
      setRun({ cfg, s, bars, result: backtest(bars, cfg) })
    } catch (e) {
      setError(err(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    calculate()
  }, [])
  function numeric(k: keyof Config, title: string, min: number, max: number, step = 1) {
    return (
      <Field title={title}>
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          required
          value={cfg[k] || cfg[k] === 0 ? cfg[k] : ''}
          onChange={(e) => setCfg({ ...cfg, [k]: e.target.valueAsNumber })}
        />
      </Field>
    )
  }
  const r = run?.result,
    m = r?.stats
  const valid = run && JSON.stringify(run.cfg) === JSON.stringify(cfg) && run.s === norm(code)
  return (
    <>
      <div className="research">
        <Panel title="策略参数">
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              calculate()
            }}
          >
            <Field title="证券代码">
              <input
                required
                placeholder="510300 / hk00700 / AAPL"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <Field title="交易逻辑">
              <select value={cfg.kind} onChange={(e) => setCfg({ ...cfg, kind: e.target.value })}>
                {Object.entries(stratNames).map(([k, t]) => (
                  <option value={k} key={k}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <small>{logic[cfg.kind]}</small>
            <div className="two">
              {numeric('fast', '短周期 (日)', 2, 120)}
              {numeric('slow', '长周期 (日)', 3, 200)}
              {numeric('capital', '初始资金', 1, 1e10)}
              {numeric('days', '回测天数', 10, 500)}
              {numeric('fee', '单边费用 (bp)', 0, 500, 0.1)}
              {numeric('allocation', '入场仓位 (%)', 1, 100)}
              {numeric('stop', '止损 (%) · 0 关闭', 0, 99)}
              <Field title="计价币种">
                <input disabled value={currency(norm(code))} />
              </Field>
            </div>
            <Button className="primary" disabled={busy}>
              <Play />
              {busy ? '计算中…' : '运行回测'}
            </Button>
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
          </form>
        </Panel>
        <div className="stack">
          {run && r && m ? (
            <>
              <Panel
                title={ticker(run.s) + ' · ' + stratNames[run.cfg.kind]}
                actions={
                  <small>
                    {r.dates[0]} 至 {r.dates.at(-1)} · {m.n} 日
                  </small>
                }
              >
                <Metrics
                  items={[
                    ['累计回报', pct(m.roi)],
                    ['年化收益', pct(m.cagr)],
                    ['最大回撤', pct(m.dd)],
                    ['夏普比率', fmt(m.sharpe)],
                    ['索提诺比率', fmt(m.sortino)],
                    ['年化波动', fmt(m.vol) + '%'],
                    ['胜率', r.win == null ? '—' : fmt(r.win) + '%'],
                    ['期末权益', fmt(r.value)],
                  ]}
                />
                <div className="inside actions wrap">
                  <Button
                    className="primary"
                    disabled={!valid || busy}
                    onClick={async () => {
                      if (await edit({ type: 'job', symbol: run.s, config: run.cfg }, '自动模拟已创建'))
                        setPage('jobs')
                    }}
                  >
                    <Play />
                    开启自动模拟
                  </Button>
                  <Button
                    onClick={() =>
                      ask(
                        '分析策略表现、风险和过拟合可能性。',
                        JSON.stringify({
                          code: run.s,
                          ...run.cfg,
                          start: r.dates[0],
                          end: r.dates.at(-1),
                          stats: { ...m, drawdowns: undefined },
                          benchmark: r.baseStats.roi,
                          trades: r.trades.length,
                        }),
                      )
                    }
                  >
                    <Sparkles />
                    AI 分析
                  </Button>
                  {!valid && <small>参数已修改，请重新回测。</small>}
                </div>
              </Panel>
              <Panel
                title="净值表现"
                actions={
                  <small>
                    策略 {pct(m.roi)}　/　买入持有 {pct(r.baseStats.roi)}
                  </small>
                }
              >
                <Curve
                  xs={changeSeries(r.values)}
                  base={changeSeries(r.base)}
                  dates={r.dates}
                  labels={['策略', '买入持有']}
                />
                <p className="fine">
                  蓝线为策略，虚线为同期标的价格回报。前一日信号于次日收盘模拟成交，按比例手续费，允许小数份额，无滑点、税费和流动性约束。最后一根日线可能尚未收盘。历史表现不代表未来。
                </p>
              </Panel>
            </>
          ) : (
            <Panel title="回测结果">
              <Empty busy={busy}>{busy ? '读取历史日线…' : '请检查代码与参数后重试'}</Empty>
            </Panel>
          )}
        </div>
      </div>
      {run && <Compare run={run} />}
      {r && (
        <Panel
          title={'成交流水 · ' + r.trades.length}
          actions={
            <Button
              onClick={() =>
                csv('模拟交易', [
                  ['日期', '方向', '价格', '数量', '费用', '平仓盈亏'],
                  ...r.trades.map((t: Trade) => [
                    t.date,
                    tradeLabel[t.action],
                    t.price,
                    t.qty,
                    t.fee,
                    t.pnl,
                  ]),
                ])
              }
            >
              <Download />
              导出 CSV
            </Button>
          }
        >
          <Trades trades={r.trades} />
        </Panel>
      )}
    </>
  )
}
function Amount({ fund }: { fund: Fund }) {
  const [amount, set] = useState('')
  const n = Number(amount)
  if (fund.dailyLimit == null) return null
  return (
    <div className="amount">
      <label>
        今日计划累计申购 (元)
        <input
          type="number"
          min=".01"
          step=".01"
          placeholder="输入金额"
          value={amount}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <span>
        {!amount
          ? '可按页面列出的日限额核对计划金额'
          : n <= 0
            ? '请输入正数'
            : n > fund.dailyLimit
              ? '高于披露的单日限额 ' + fmt(n - fund.dailyLimit) + ' 元'
              : '在披露的单日限额内，仍需核对渠道规则和已用额度'}
      </span>
    </div>
  )
}
export function Funds() {
  const { symbol, db, edit, ask, open } = useApp()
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
  const data =
    f?.bars.slice(
      -(f.cash ? { 近1月: 31, 近3月: 92, 近6月: 183, 近1年: 366 }[range]! : periods[range]),
    ) || []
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
                {!f.cash && <Button onClick={() => open({ type: 'position', s })}>录入持仓</Button>}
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
              <Amount fund={f} />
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
          <div className="split">
            <Panel
              title="区间收益"
              actions={<Tabs options={Object.keys(periods)} value={range} onChange={setRange} />}
            >
              <Curve xs={changeSeries(xs)} dates={data.map((d) => d.date)} labels={['累计回报']} />
              <p className="fine">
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
  const { q, series, load, db, edit, open, setPage, ask } = useApp()
  const [range, set] = useState('近3月'),
    [mode, choose] = useState('走势')
  const r = q[s],
    bars = series[s] || [],
    sub = bars.slice(-periods[range]),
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
              <Candles bars={bars} count={periods[range]} />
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
            <Button
              onClick={() => {
                open(null)
                setPage('strategy')
              }}
            >
              <FlaskConical />
              策略回测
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
          <p className="fine">来源 · 腾讯财经，行情可能延迟。日线优先采用前复权价格。</p>
        </>
      ) : (
        <Empty busy={!series[s]}>{series[s] ? '未找到行情，请核对代码' : '加载中…'}</Empty>
      )}
    </Modal>
  )
}
