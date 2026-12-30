import type { Peer, Dossier, PulseData } from './research/types'
import { DossierStudy } from './Evidence'
import { useEffect, useState } from 'react'
import { Sparkles, BellPlus, ArrowUpRight, ChevronDown, Activity } from 'lucide-react'
import { useApp, Button, Panel, Empty, Spark } from './ui'
import { api, pct, fmt, err, signed } from './data'
const money = (v: number | null) => (v == null ? '—' : fmt(v / 1e8) + ' 亿')
const unitPct = (v: number | null) => (v == null ? '—' : fmt(v) + '%')
export function valuation(peer?: Peer) {
  return peer && peer.count >= 4
    ? '同行 ' +
        peer.count +
        ' 家 · ' +
        peer.metric +
        ' 中位数 ' +
        fmt(peer.median) +
        ' · 相对偏离 ' +
        pct(peer.discount)
    : '可比样本不足 4 家或同行数据未就绪，暂不判断估值高低。'
}
function Grid({ items }: { items: [string, string][] }) {
  return (
    <div className="insGrid">
      {items.map(([label, value]) => (
        <div key={label}>
          <small>{label}</small>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}
export function SmartButton({ s }: { s: string }) {
  const { db, edit, setPage } = useApp()
  const active = db.smart.some((a) => a.symbol === s)
  return (
    <Button
      onClick={() =>
        active ? setPage('alerts') : edit({ type: 'smart', symbol: s }, '已建立观察基线，状态变化时提醒')
      }
    >
      <BellPlus />
      {active ? '管理监测' : '智能监测'}
    </Button>
  )
}
export function Insights({ s }: { s: string }) {
  const { ask, refreshKey } = useApp()
  const [d, put] = useState<Dossier>(),
    [error, fail] = useState('')
  useEffect(() => {
    let live = true
    put(undefined)
    fail('')
    api<Dossier>('research/' + s)
      .then((x) => live && put(x))
      .catch((e) => live && fail(err(e)))
    return () => {
      live = false
    }
  }, [s, refreshKey])
  if (!d)
    return (
      <div className="intel3">
        <small>{error || '正在核验行情和研究资料…'}</small>
      </div>
    )
  const f = d.reports[0],
    t = d.timing,
    m = d.team
  return (
    <div className="intel3">
      <div className="insHead">
        <h3>
          <Activity size={17} />
          {t.label}
        </h3>
        <div className="actions wrap">
          {!d.fund?.cash && <SmartButton s={s} />}
          <Button
            className="primary"
            onClick={() =>
              ask(
                '结合财务或基金团队与行情，解释建仓、补仓观察条件及失效风险。',
                JSON.stringify({ dossier: d }),
              )
            }
          >
            <Sparkles />
            AI 研判
          </Button>
        </div>
      </div>
      {t.ma20 != null && (
        <Grid
          items={[
            [d.fund ? '收益指数' : '复权收盘', fmt(t.price, 4)],
            ['20 日均线', fmt(t.ma20, 4)],
            ['60 日均线', fmt(t.ma60, 4)],
            ['距 60 日高点', pct(t.dd)],
          ]}
        />
      )}
      <p>
        {t.date} · {t.reasons.join(' ')}
      </p>
      <DossierStudy d={d} />
      {!!t.checks.length && (
        <details>
          <summary>
            查看建仓与补仓条件 <ChevronDown size={14} />
          </summary>
          {t.eligibility && <p>财务与申购要求 · {t.eligibility}</p>}
          {t.checks.map((c) => (
            <p key={c.name}>
              <strong>
                {c.name} · {c.ok ? '通过' : '未通过'}　
              </strong>
              {c.detail}
            </p>
          ))}
          <p>
            采用已收盘日线或已披露净值。补仓仅供已有持仓者复核，系统不了解实际持仓。任一风险条件优先于入场观察。
          </p>
        </details>
      )}
      {f ? (
        <>
          <div className="reportLine">
            <h3>{f.sector} · 财报分析</h3>
            <a
              href={'https://data.eastmoney.com/stockdata/' + s.slice(2) + '.html'}
              target="_blank"
              rel="noreferrer"
            >
              东方财富 <ArrowUpRight size={14} />
            </a>
          </div>
          <p>
            {f.period} 累计 · 披露 {f.notice} · 人民币　{f.stale ? '报告滞后' : ''}
          </p>
          <Grid
            items={[
              ['加权 ROE', unitPct(f.roe)],
              ['ROE 同比变化', f.roeChange == null ? '—' : signed(f.roeChange) + ' 点'],
              ['营收同比', pct(f.revenueGrowth)],
              ['归母利润同比', pct(f.growth)],
              ['营业总收入', money(f.revenue)],
              ['归母净利润', money(f.profit)],
              ['扣非归母利润', money(f.adjusted)],
              ['资产负债率', unitPct(f.debt)],
              ['经营现金流', money(f.operating)],
              ['投资现金流', money(f.investing)],
              ['筹资现金流', money(f.financing)],
              [f.bank ? '市净率 PB' : '自由现金流估算', f.bank ? fmt(d.pb) : money(f.free)],
            ]}
          />
          <p>
            PE {fmt(d.pe)} · PB {fmt(d.pb)}　{valuation(d.peer)}
            <br />
            估值报价 {d.quoteDate || '—'}
            {d.peer?.to &&
              ' · 同行 ' + (d.peer.from === d.peer.to ? d.peer.to : d.peer.from + ' 至 ' + d.peer.to)}
          </p>
          <p>{d.notes.join(' ')}</p>
          <details>
            <summary>
              多期报表与现金流明细 <ChevronDown size={14} />
            </summary>
            <Grid
              items={[
                ['总资产', money(f.assets)],
                ['总负债', money(f.liabilities)],
                ['货币资金', money(f.cash)],
                ['基本 EPS', fmt(f.eps)],
                ['毛利率', unitPct(f.gross)],
                ['长期资产购建', money(f.capex)],
                ['经营现金流同比差', money(f.cashChange)],
                ['经营现金流 / 归母', fmt(f.conversion)],
              ]}
            />
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {['报告期', '营收', '归母净利', 'ROE', '经营现金流', '自由现金流'].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.reports.map((x) => (
                    <tr key={x.period}>
                      <td>{x.period}</td>
                      <td>{money(x.revenue)}</td>
                      <td>{money(x.profit)}</td>
                      <td>{unitPct(x.roe)}</td>
                      <td>{money(x.operating)}</td>
                      <td>{money(x.free)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              各期为当年累计，宜同比核对。自由现金流估算为经营现金净额减购建长期资产支出。同行限沪深 300
              内同细分行业正估值样本，金融业比较 PB。排除自身，同行与本股报价日最多相隔 8
              天，盘中估值可能变化。
            </p>
          </details>
        </>
      ) : (
        !d.fund && <p>{d.notes.join(' ') || '财报分析目前覆盖沪深 A 股。'}</p>
      )}
      {m ? (
        <>
          <div className="reportLine">
            <h3>经理团队 · {m.current.team}</h3>
            <a
              href={'https://fundf10.eastmoney.com/jjjl_' + s.slice(1) + '.html'}
              target="_blank"
              rel="noreferrer"
            >
              天天基金 <ArrowUpRight size={14} />
            </a>
          </div>
          <p>
            本届团队自 {m.current.start} 起 · {m.current.days} 天　{m.notes.join(' ')}
          </p>
          <Grid
            items={[
              ['本届任期回报', pct(m.current.roi)],
              ['窗口最大回撤', pct(m.dd)],
              ['窗口夏普', fmt(m.sharpe)],
              ['滚动正收益占比', unitPct(m.positive)],
            ]}
          />
          <p>
            风险窗口 {m.start} 至 {m.end}，共 {m.n} 条净值。每隔 21 个观察日回看 63 期，共 {m.windows}{' '}
            个重叠窗口。团队变化会分段，业绩无法单独归因给一位经理。
          </p>
          {!!m.comparison.length && (
            <>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {['本届覆盖区间', '基金回报', '同类平均', '超额百分点', '同类排名'].map(
                        (label) => (
                          <th key={label}>{label}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {m.comparison.map((x) => (
                      <tr key={x.label}>
                        <td>{x.label}</td>
                        <td>{pct(x.roi)}</td>
                        <td>{pct(x.avg)}</td>
                        <td>{signed(x.edge)}</td>
                        <td>
                          {x.rank} / {x.size}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <small>
                截至 {m.comparison[0].date} ·
                天天基金同类口径。仅显示本届团队覆盖的完整窗口，同类平均与基金合同基准可能不同。
              </small>
            </>
          )}
          {m.prior.length > 0 && (
            <details>
              <summary>
                历任管理团队 <ChevronDown size={14} />
              </summary>
              {m.prior.map((x) => (
                <p key={x.start + x.team}>
                  {x.start} 至 {x.end || '至今'}　{x.team}　{pct(x.roi)}
                </p>
              ))}
            </details>
          )}
        </>
      ) : (
        d.fund && <p>暂无可核实的经理任期资料。</p>
      )}
    </div>
  )
}
export function cycleText(p: PulseData) {
  const x = p.economic.filter((m) => !m.stale)
  const pmi = x.find((m) => m.label.includes('PMI')),
    ppi = x.find((m) => m.label.includes('PPI'))
  return [
    ...x.map(
      (m) =>
        m.period +
        ' ' +
        m.label +
        ' ' +
        fmt(m.value, 1) +
        m.unit +
        '，较上期 ' +
        signed(m.delta, 1) +
        ' 点',
    ),
    pmi
      ? '制造业 PMI ' +
        (pmi.value >= 50 ? '处在或高于' : '低于') +
        ' 50 临界点，' +
        (pmi.delta > 0 ? '边际改善。' : pmi.delta < 0 ? '边际走弱。' : '与上期持平。')
      : '缺少近期制造业调查。',
    ppi
      ? 'PPI 同比' +
        (ppi.value > 0
          ? '为正，需区分上游提价与下游成本压力。'
          : ppi.value < 0
            ? '为负，需检验企业定价能力。'
            : '持平。')
      : '',
    '康波假说可用于讨论技术扩散。若创新带来订单增长、利润改善和现金回流，可进一步核验成长逻辑。若只有估值扩张，需警惕预期透支。不能据此锁定周期底部或交易日期。',
  ]
    .filter(Boolean)
    .join('\n')
}
export function Pulse() {
  const { ask, setPage, refreshKey } = useApp()
  const [p, put] = useState<PulseData>(),
    [error, fail] = useState('')
  useEffect(() => {
    let live = true,
      timer = 0
    const load = () =>
      api<PulseData>('pulse')
        .then((x) => {
          if (live) {
            put(x)
            if (x.busy) timer = window.setTimeout(load, 6000)
          }
        })
        .catch((e) => live && fail(err(e)))
    load()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [refreshKey])
  if (!p) return <Empty busy={!error}>{error || '读取宏观指标与行业分布…'}</Empty>
  return (
    <>
      <Panel
        title="中国宏观指标"
        actions={
          <Button
            className="primary"
            onClick={() =>
              ask(
                '用康波作为情景假说，结合实际经济数据、行业表现和财务证据，分析机会与反例。',
                JSON.stringify({ pulse: p }),
              )
            }
          >
            <Sparkles />
            AI 周期分析
          </Button>
        }
      >
        <div className="macroGrid">
          {p.economic.map((m, i) => (
            <div key={m.label}>
              <div className="line">
                <b>{m.label}</b>
                <small>
                  {m.period}
                  {m.stale ? ' · 滞后' : ''}
                </small>
              </div>
              <div className="line">
                <strong>
                  {fmt(m.value, 1)}
                  {m.unit}
                </strong>
                <Spark c={['#346eff', '#8259fb', '#d68429', '#139da4'][i]} values={m.values} />
              </div>
              <small>较上期 {signed(m.delta, 1)} 点</small>
            </div>
          ))}
        </div>
        <div className="macroText">
          {cycleText(p)
            .split('\n')
            .slice(p.economic.filter((m) => !m.stale).length)
            .join(' ')}
        </div>
        <p className="fine">
          东方财富宏观数据 · 曲线为近 12 次发布。月度数据存在时滞，不参与自动择时。{' '}
          <a
            href="https://www.stats.gov.cn/zs/tjws/tjzb/202301/t20230101_1903972.html"
            target="_blank"
            rel="noreferrer"
          >
            了解 PMI ↗
          </a>
        </p>
      </Panel>
      <Panel title="主题比较 · 沪深 300" actions={<small>{p.date || '等待数据'}</small>}>
        {p.sectors.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '研究主题',
                    '样本',
                    '近 3 月回报中位数',
                    '趋势向上占比',
                    '利润同比中位数',
                    '正 PE 中位数',
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.sectors.map((g) => (
                  <tr key={g.name}>
                    <td>
                      <button
                        className="more"
                        onClick={() => {
                          sessionStorage.setItem('openTheme', g.name)
                          sessionStorage.setItem('homescope', 'cn')
                          setPage('home')
                        }}
                      >
                        {g.name}
                        <ArrowUpRight size={14} />
                      </button>
                    </td>
                    <td>{g.count}</td>
                    <td>{pct(g.roi)}</td>
                    <td>{unitPct(g.breadth)}</td>
                    <td>{pct(g.growth)}</td>
                    <td>{fmt(g.pe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty busy={p.busy}>{p.busy ? '正在刷新成分行情…' : '可用数据不足'}</Empty>
        )}
        <p className="fine">
          按行业名称归入研究主题，可相互重叠。趋势向上指 20 日均线高于 60 日均线。点击主题进入选股。
        </p>
      </Panel>
    </>
  )
}
export function localInsight(d: Dossier) {
  const t = d.timing,
    f = d.reports[0],
    m = d.team
  return [
    d.name + ' · ' + t.label + '　' + t.date,
    t.ma20 != null
      ? 'MA20 ' + fmt(t.ma20, 4) + '　MA60 ' + fmt(t.ma60, 4) + '　距 60 日高点 ' + pct(t.dd)
      : '',
    ...t.reasons,
    ...t.checks.map((c) => c.name + ' · ' + (c.ok ? '满足' : '未满足') + '　' + c.detail),
    f
      ? f.period +
        ' ' +
        f.sector +
        '　ROE ' +
        unitPct(f.roe) +
        '，营收同比 ' +
        pct(f.revenueGrowth) +
        '，归母利润同比 ' +
        pct(f.growth) +
        '，经营现金流 ' +
        money(f.operating) +
        '。' +
        valuation(d.peer)
      : '',
    ...d.notes,
    m
      ? '团队 ' +
        m.current.team +
        '，自 ' +
        m.current.start +
        ' 任期回报 ' +
        pct(m.current.roi) +
        '，风险窗口回撤 ' +
        pct(m.dd) +
        '。' +
        m.notes.join(' ')
      : '',
    d.fund?.status,
    ...(d.checkpoints || []),
    '来源 · ' + d.source + (f ? '、东方财富财报' : '') + '。观察条件不包含账户、成本或仓位。',
  ]
    .filter(Boolean)
    .join('\n\n')
}
