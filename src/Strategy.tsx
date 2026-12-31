import { useEffect, useState } from 'react'
import {
  Clock3,
  CalendarCheck,
  Activity,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleAlert,
  CircleMinus,
  Download,
  ExternalLink,
  FileClock,
  GitCompareArrows,
  Landmark,
  RefreshCw,
  Sparkles,
  Square,
  UnfoldVertical,
} from 'lucide-react'
import { Button, useApp } from './ui'
import { api, fmt, color, err } from './data'
import { alternatives } from '../shared/lab/protocol.mjs'
import { LabChanges, changeQuestion, type ChangeFocus } from './LabChanges'
import { ForwardTest, type ForwardReport } from './ForwardTest'
import { forwardBrief, labBrief } from '../shared/lab/brief.mjs'
import {
  spans,
  pc,
  gain,
  points,
  short,
  exportPeriods,
  type Lab,
  type Slice,
  type Span,
  type Section,
  type Key,
  type Job,
} from './labData'
import './lab.css'
import { WaitingTest } from './WaitingTest'
import { LabCurve } from './LabCurve'
import { Candidates, PeriodPicker } from './LabCandidates'

function Performance({ info, span, choose }: { info: Lab; span: Span; choose: (s: Span) => void }) {
  const section = info[span],
    a = section.stats.primary,
    b = section.stats.equal
  return (
    <section className="labCard labPerformance">
      <div className="labBetween">
        <h3>扣费后回报</h3>
        <div className="labSwitch">
          {spans.map((t) => (
            <button key={t.key} aria-pressed={span === t.key} onClick={() => choose(t.key)}>
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <p>
        {a.first} 至 {a.last} · {a.count} 个完整月
      </p>
      <div className="labMetrics">
        <div>
          <small>策略累计</small>
          <b className={color(a.total)}>{gain(a.total)}</b>
        </div>
        <div>
          <small>同期等权</small>
          <b>{gain(b.total)}</b>
        </div>
        <div>
          <small>超额百分点</small>
          <b className={color(a.total - b.total)}>{short(a.total - b.total)}</b>
        </div>
        <div>
          <small>最大回撤</small>
          <b>{pc(a.drawdown)}</b>
        </div>
      </div>
      <LabCurve section={section} />
    </section>
  )
}
function Verdict({ info }: { info: Lab }) {
  const v = info.verdict,
    t = info.check.stats,
    tests = v.tests
  const valid = tests.filter((r) => r.pass).length
  const ci = info.check.checks.ci
  const values: Record<string, string> = {
    months: t.primary.count + ' 个月',
    data: info.check.checks.bad + ' 期异常',
    equal: short(t.primary.total - t.equal.total) + ' 点',
    tracker: short(t.primary.total - t.tracker.total) + ' 点',
    hit: pc(t.primary.win, 1),
    stress: short(t.doubled.total - t.equal.total) + ' 点',
    interval: ci ? short(ci[0]) + ' 点' : '样本少',
  }
  return (
    <section className="labCard labVerdict">
      <div className="labBetween">
        <h3>留后检验</h3>
        <span className="labTag">
          {valid} / {tests.length} 项通过
        </span>
      </div>
      <p>固定使用 2024 年起的分段，切换左图不会改变结论。</p>
      <ul>
        {tests.map((t) => (
          <li key={t.key} className={t.pass ? '' : 'unsatisfied'}>
            {t.pass ? <CheckCircle2 aria-label="通过" /> : <CircleMinus aria-label="未通过" />}
            <span>{t.label}</span>
            <b>{values[t.key]}</b>
          </li>
        ))}
      </ul>
      <div className="labDecision">
        <b>{v.summary}</b>
        <p>
          成本翻倍后累计 {gain(t.doubled.total)}。
          {ci ? '平均月超额 95% 区间为 ' + short(ci[0]) + ' 至 ' + points(ci[1]) + '。' : ''}
        </p>
      </div>
    </section>
  )
}
const def: Record<Key, string> = {
  primary: '主策略，20 只等权',
  equal: '同一期有成交的成分股等权',
  index: '官方全收益指数，不扣交易费',
  tracker: '510300 含分红，不扣交易费',
  simple: '按动量直接取前 20',
  quality: '按质量取前 20，同风格限额',
  matched: '复制主策略风格比例，组内等权',
  uncapped: '允许集中于同一联动风格',
  exQuality: '仅去掉质量权重，保留财务门槛',
  doubled: '买 30、卖 50 个基点',
  gross: '不扣买卖成本',
  delayed: '信号后第 2 个交易日收盘起算',
}
function Attribution({ section: s, info, span }: { section: Section; info: Lab; span: Span }) {
  const a = s.attribution,
    t = s.stats,
    r = s.rolling,
    active = t.primary
  const factors: Record<string, string> = {
    score: '总分',
    quality: '质量',
    momentum: '动量',
    value: '价值',
    safety: '稳健',
  }
  const names = Object.keys(alternatives) as Key[]
  return (
    <div className="labAttribution">
      <div className="labBetween">
        <h3>相对等权的月均差异</h3>
        <span className="labTag">
          {spans.find((v) => v.key === span)?.name} · {active.count} 个月
        </span>
      </div>
      <div className="labBreakdown">
        {(
          [
            ['同风格选股', a.selection],
            ['风格配置', a.allocation],
            ['成本差异', a.costs],
            ['月均净超额', s.checks.meanExcess],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b className={color(v)}>{short(v, 3)}</b>
          </div>
        ))}
      </div>
      <p>
        单位为百分点。先把同风格的标的等权，分开看配置和组内选股，再扣除两边的费用差。月均差异与累计收益之差的计算方式不同。
      </p>
      <div className="labTwo">
        <div>
          <h4>结果对时间有多敏感</h4>
          <p>
            {r
              ? '滚动 12 个月共有 ' +
                r.count +
                ' 个相互重叠的窗口，胜等权 ' +
                pc(r.win, 1) +
                '，最差相差 ' +
                points(r.worst) +
                '。'
              : '尚不足一整年。'}
          </p>
          <p>
            每次删除一个月，累计优势在 {short(s.sensitivity.min)} 至 {points(s.sensitivity.max)}{' '}
            之间。移除 {s.sensitivity.bestRemoved} 的信号期后表现最弱。
          </p>
        </div>
        <div>
          <h4>成本能上升多少</h4>
          <p>
            留后段内，固定比较对象不变，策略累计回报与 ETF 持平的成本约为默认的{' '}
            <b>{info.levels.tracker == null ? '超过 4' : fmt(info.levels.tracker, 3)} 倍</b>
            ，与等权持平约为 <b>{info.levels.equal == null ? '超过 4' : fmt(info.levels.equal, 3)} 倍</b>
            。零表示免交易费仍无优势。
          </p>
          <p>
            默认买入 15、卖出 25 个基点，按权重实际增减分别计费。主策略本段月均单边换手{' '}
            {pc(active.turnover)}。
          </p>
        </div>
      </div>
      <h4>与简单规则对照</h4>
      <div className="labTableBox">
        <table className="labTable">
          <thead>
            <tr>
              <th>规则或基准</th>
              <th>累计回报</th>
              <th>年化回报</th>
              <th>日最大回撤</th>
              <th>夏普</th>
              <th>月均换手</th>
              <th>口径</th>
            </tr>
          </thead>
          <tbody>
            {names
              .filter((k) => t[k])
              .map((k) => (
                <tr key={k} className={k === 'primary' ? 'picked' : ''}>
                  <td>{alternatives[k]}</td>
                  <td className={color(t[k].total)}>{gain(t[k].total)}</td>
                  <td>{gain(t[k].annual)}</td>
                  <td>{pc(t[k].drawdown)}</td>
                  <td>{fmt(t[k].sharpe)}</td>
                  <td>{['index', 'tracker'].includes(k) ? '—' : pc(t[k].turnover, 1)}</td>
                  <td>{def[k]}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p>
        本表夏普按月收益年化，现金基准为零。延后一天的起止日也顺延。以上对照用于检查原因，不自动选择历史冠军。
      </p>
      <div className="labTwo">
        <div>
          <h4>分数能预示下月强弱吗</h4>
          <div className="labTableBox">
            <table className="labTable">
              <thead>
                <tr>
                  <th>因子</th>
                  <th>平均秩相关</th>
                  <th>95% 区间</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(s.diagnostic).map(([k, x]) => (
                  <tr key={k}>
                    <td>{factors[k]}</td>
                    <td>{fmt(x.ic, 3)}</td>
                    <td>{x.interval?.map((v) => fmt(v, 3)).join(' ~ ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>每月评分与随后一个月毛回报的秩相关。两端须有成交，不代表实际可成交收益。</p>
        </div>
        <div>
          <h4>从高分到低分</h4>
          {s.buckets.map((v, i) => (
            <div className="labQuantile" key={i}>
              <span>第 {i + 1} 组</span>
              <div>
                <b
                  className={v < 0 ? 'negative' : ''}
                  style={{ width: pc(Math.abs(v) / Math.max(0.00001, ...s.buckets.map(Math.abs))) }}
                />
              </div>
              <strong>{gain(v)}</strong>
            </div>
          ))}
          <p>按当期总分等分成五组，比较各组下一期平均毛回报。若没有依次走低，应谨慎看待微小排名差异。</p>
        </div>
      </div>
      <div className="labTwo">
        <div>
          <h4>不同环境下的表现</h4>
          <div className="labTableBox">
            <table className="labTable">
              <thead>
                <tr>
                  <th>市场环境</th>
                  <th>月数</th>
                  <th>月均超额</th>
                  <th>胜等权</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(s.regimes).map(([key, g]) => (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>{g.n}</td>
                    <td>{short(g.mean)} 点</td>
                    <td>{pc(g.win, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>仅用信号日已知的 ETF 收盘与 200 日线、近 63 日涨跌分组。样本少时不推断周期拐点。</p>
        </div>
        <div>
          <h4>按进入年份复盘</h4>
          <div className="labTableBox">
            <table className="labTable">
              <thead>
                <tr>
                  <th>年份</th>
                  <th>月数</th>
                  <th>策略</th>
                  <th>等权</th>
                  <th>ETF</th>
                </tr>
              </thead>
              <tbody>
                {s.years.map((x) => (
                  <tr key={x.year}>
                    <td>{x.year}</td>
                    <td>{x.n}</td>
                    <td>{gain(x.gains.primary)}</td>
                    <td>{gain(x.gains.equal)}</td>
                    <td>{gain(x.gains.tracker)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
function Method({ info, change }: { info: Lab; change: (key: string) => void }) {
  const a = info.source,
    s = info.all
  return (
    <div className="labMethod">
      <div className="labBetween">
        <h3>证据与复算</h3>
        <select
          aria-label="选择研究版本"
          value={
            info.origin === 'reference' && info.run === info.reference?.run ? 'reference' : info.run
          }
          onChange={(e) => change(e.target.value)}
        >
          <option value="reference">随版本发布的研究</option>
          {info.versions.map((v) => (
            <option key={v.run} value={v.run}>
              {v.created ? '本机' : '内置'} · {v.asOf} · {v.run.slice(0, 8)}
            </option>
          ))}
        </select>
      </div>
      <p>
        研究编号 {info.protocol.id} · 数据截止 {info.asOf} · 生成于{' '}
        {new Date(info.created).toLocaleString('zh-CN')}
      </p>
      <code>{info.run}</code>
      {info.verification ? (
        <div className="labCheck">
          <div className="labBetween">
            <h4>截断复算一致</h4>
            <span>{info.verification.months} 个观察日</span>
          </div>
          <p>
            逐期移除之后的行情、权益变动和成分调整，再算{' '}
            {info.verification.observed.toLocaleString('zh-CN')} 条记录。通过资格筛选的{' '}
            {info.verification.eligible.toLocaleString('zh-CN')} 条记录及其余剔除理由、排名和权重均一致。
          </p>
          <p>
            在 {info.verification.waitingMonths} 个月的 {info.verification.pairs.toLocaleString('zh-CN')}{' '}
            个可比样本中，逐日读入收盘价，首次触发日期与批量回测一致。另有 {info.verification.skipped}{' '}
            个样本不具备起始条件。
          </p>
          <p>这项检查无法排除数据商事后修订。策略收益是否可靠，请看留后检验。</p>
          <details>
            <summary>复算记录与校验值</summary>
            <p>逐期信号与触发日期</p>
            <code>{info.verification.checkId}</code>
            <p>策略结果与候选记录</p>
            <code>{info.verification.result}</code>
            <p>备有该版本完整行情归档时，可在源码目录运行</p>
            <code>npm run verify:cutoff -- --run {info.run}</code>
          </details>
        </div>
      ) : (
        <p>旧版本尚无截断复算记录。请更新研究后查看。</p>
      )}
      <div className="labTwo">
        <div>
          <h4>1　当时有哪些公司</h4>
          <p>
            以 {a.original} 为基期，按 {a.rebalances} 次公告还原 {a.codes} 个历史代码。官方成分表截至{' '}
            {a.official}。共 {a.quoted} 个交易日，使用 {a.months} 次估值截面，核对 {a.objects}{' '}
            个来源文件。
          </p>
          <p>
            原始收盘来自
            {Object.entries(a.sourceCounts)
              .map(([k, v]) => k + ' ' + v + ' 条序列')
              .join('、')}
            。用新浪财经权益数据处理分红送转，以中证指数交易日对齐。历史价格和估值均可能被修订。
          </p>
        </div>
        <div>
          <h4>2　每期按什么选</h4>
          <p>
            滚动盈利、净资产与经营现金流须为正。与金融地产联动最强的组，现金转化按中性处理。回看 120
            日相对大盘联动性，归入最接近的行业风格，和官方行业分类可能不同。
          </p>
          <p>
            质量 40%，跳过近月的动量 30%，盈利收益率 20%，下行稳健
            10%。同风格和全池排名各占一半，小组不足 8 只回到全池。每只目标权重 5%，同一风格最多 4 只。
          </p>
        </div>
        <div>
          <h4>3　如何扣成本</h4>
          <p>
            用信号日前一日估值，次月首个交易日收盘起算。卖出遇阻保留风险并在后续可成交日重试，买入受阻留空。全期主策略未成交{' '}
            {s.stats.primary.blocked} 笔，后续卖出 {s.stats.primary.retried}{' '}
            笔。按真实换股比例处理等权样本中 {a.conversions.length} 次吸收合并。
          </p>
          <p>
            按收盘涨跌近似涨跌停，未完整模拟特殊处理、盘中流动性、个税、最低佣金与冲击成本。没有账户、杠杆或下单。
          </p>
        </div>
        <div>
          <h4>4　结论的边界</h4>
          <p>
            2024 年前后的两个历史时段分开报告。留后段属于历史重建，研究者可能见过部分历史行情。区间按 3
            个月一组重采样 4,000 次。结果只适用于当前规则、样本与成本假设。
          </p>
          <p>
            全期单月最低成交报价覆盖 {pc(s.checks.lowestPrice)}，估值核对覆盖{' '}
            {pc(s.checks.lowestValuation)}。发现同日收盘冲突 {a.conflicts.length}{' '}
            处。未核实的历史估值不进评分。
          </p>
        </div>
      </div>
      {info.origin === 'local' && (
        <>
          <p>在本机项目根目录离线复算这份归档，可使用下方命令。需要原始数据目录。</p>
          <code>npm run lab -- --replay {info.run}</code>
        </>
      )}
      <p>
        同一份历史数据不用于推断个人买卖时点。查阅
        <a
          href="https://github.com/Nextstrain9000/QuantDeck/blob/main/docs/protocol-01.md"
          target="_blank"
          rel="noreferrer"
        >
          预先登记的检验规则 <ExternalLink size={12} />
        </a>
        。
      </p>
    </div>
  )
}

const tabs = [
  { id: 'preview', name: '本期样本', icon: Landmark },
  { id: 'changes', name: '换榜归因', icon: GitCompareArrows },
  { id: 'periods', name: '逐月复盘', icon: FileClock },
  { id: 'attribution', name: '收益归因', icon: Activity },
  { id: 'waiting', name: '入场对照', icon: Clock3 },
  { id: 'forward', name: '前瞻检验', icon: CalendarCheck },
  { id: 'method', name: '核验方法', icon: BookOpen },
] as const
export function Strategy() {
  const { ask, toast } = useApp()
  const [info, load] = useState<Lab>(),
    [slice, show] = useState<Slice>(),
    [job, progress] = useState<Job>()
  const [section, choose] = useState<Span>('check'),
    [tab, select] = useState<(typeof tabs)[number]['id']>('preview'),
    [date, setDate] = useState('')
  const [changes, setChanges] = useState<ChangeFocus>()
  const [forward, setForward] = useState<ForwardReport>()
  const [version, setVersion] = useState(''),
    [retry, bump] = useState(0)
  const [error, fail] = useState(''),
    [detailError, note] = useState(''),
    [confirm, toggle] = useState(false),
    [pending, queue] = useState(false)
  useEffect(() => {
    let live = true
    fail('')
    api<Lab>('lab' + (version ? '?run=' + version : ''))
      .then((data) => {
        if (!live) return
        load(data)
        setDate(data.check.checks.worst)
      })
      .catch((e) => live && fail(err(e)))
    return () => {
      live = false
    }
  }, [version, retry])
  useEffect(() => {
    let live = true,
      timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const state = await api<Job>('lab/status')
        if (!live) return
        progress(state)
        if (state.busy) timer = setTimeout(poll, 1300)
        if (state.result && state.result !== info?.run && job?.busy) {
          setVersion('')
          bump((x) => x + 1)
        }
      } catch (e) {
        if (live) progress({ busy: false, done: 0, total: 0, phase: '', error: err(e) })
      }
    }
    void poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job?.busy])
  const wanted = info && (tab === 'periods' ? date : tab === 'changes' ? null : info.asOf)
  useEffect(() => {
    if (!info || !wanted) return
    let live = true
    show(undefined)
    note('')
    api<Slice>('lab/slice/' + wanted + '?run=' + info.run)
      .then((s) => {
        if (live && s.date === wanted && s.run === info.run) show(s)
      })
      .catch((e) => live && note(err(e)))
    return () => {
      live = false
    }
  }, [info, wanted])
  async function update(stop = false) {
    toggle(false)
    queue(true)
    try {
      const state = await api<Job>('lab/' + (stop ? 'cancel' : 'update'), {})
      progress(state)
    } catch (e) {
      toast(err(e))
    } finally {
      queue(false)
    }
  }
  const current = slice && slice.date === wanted && slice.run === info?.run ? slice : undefined
  if (error || !info)
    return (
      <div className="labCard labEmpty">
        {error || '正在读取验证结果…'}
        {error && (
          <Button
            onClick={() => {
              setVersion('')
              bump((i) => i + 1)
            }}
          >
            重新读取
          </Button>
        )}
      </div>
    )
  const q = info.check.stats
  return (
    <div className="researchLab">
      <section className="labCard labHero">
        <div className="labBetween">
          <div>
            <div className="labIdentity">
              <span className="labGlyph">
                <UnfoldVertical size={20} />
              </span>
              <h2>质量动量</h2>
              <span className={'labBadge ' + info.verdict.state}>
                <CircleAlert size={14} />
                {info.verdict.state === 'qualified'
                  ? '历史达标'
                  : info.verdict.state === 'failed'
                    ? '未通过验证'
                    : '证据不足'}
              </span>
            </div>
            <p>
              沪深 300 历史成分 · 月度筛选 · {info.origin === 'local' ? '本机归档' : '随版本发布'}{' '}
              {info.asOf} {info.stale ? '· 资料滞后' : ''}
            </p>
          </div>
          <div className="labButtons">
            <Button title="导出全部月度回报" onClick={() => exportPeriods(info)}>
              <Download />
              导出
            </Button>
            <Button onClick={() => (job?.busy ? update(true) : toggle(!confirm))} disabled={pending}>
              {job?.busy ? <Square /> : <RefreshCw />}
              {job?.busy ? '停止更新' : '更新研究'}
            </Button>
            <Button
              className="primary"
              disabled={
                (tab === 'forward' && !forward) || (tab === 'changes' && changes?.run !== info.run)
              }
              onClick={() => {
                if (tab === 'changes') {
                  if (changes?.run === info.run)
                    ask(changeQuestion(changes.name, changes.symbol), changes.material)
                  return
                }
                ask(
                  tab === 'forward'
                    ? '前瞻检验已有多少批到期？以登记后 20 日为主，说明与历史重建的区别，不能把尚未到期的结果外推。'
                    : tab === 'waiting'
                      ? '等均线确认是否比直接观察更好？用入场对照中的同终点回报、未触发和不确定性解释。'
                      : tab === 'periods'
                        ? '复盘所选月份，解释当时的选择、事后反例和需要复核的风险。'
                        : '质量动量是否值得继续跟踪？拆开选股、配置和成本影响，用留后检验与反例回答。',
                  JSON.stringify({
                    lab: {
                      ...labBrief(info, current),
                      focus: tab === 'waiting' || tab === 'forward' ? tab : undefined,
                      forward: tab === 'forward' ? forwardBrief(forward) : undefined,
                    },
                  }),
                )
              }}
            >
              <Sparkles />
              AI 复盘
            </Button>
          </div>
        </div>
        <div className="labHeadline">
          <b>留后段</b>
          <span>
            策略比 ETF {q.primary.total >= q.tracker.total ? '高' : '低'}{' '}
            {fmt(Math.abs(q.primary.total - q.tracker.total) * 100)} 个百分点，双倍成本下
            {q.doubled.total > q.equal.total ? '仍跑赢' : '未跑赢'}等权。
            {info.verdict.state !== 'qualified' ? '本期名单仅供研究。' : '仍需跟踪下一期。'}
          </span>
          <button
            className="more"
            onClick={() => {
              select('attribution')
              document.getElementById('labTabs')?.scrollIntoView({ behavior: 'smooth' })
            }}
          >
            看归因 <ArrowRight size={13} />
          </button>
        </div>
        {confirm && (
          <div className="labNotice">
            <p>
              首次更新会获取约 600 个证券及指数的多年数据，可能需要几分钟。资料保存在当前服务，本次不调用
              AI。会逐月截断复算，结果一致后才会更新。本次进度可以停止并保留。
            </p>
            <div className="labButtons">
              <Button onClick={() => toggle(false)}>取消</Button>
              <Button className="primary" onClick={() => update()}>
                开始核验
              </Button>
            </div>
          </div>
        )}
        {job?.busy && (
          <div className="labProgress" role="status">
            <span>
              {job.phase} · {job.subject}
            </span>
            <progress value={job.done} max={job.total || 1} />
            <span>
              {job.done} / {job.total}
            </span>
          </div>
        )}
        {job?.error && (
          <div className="labNotice" role="status">
            {job.error}
          </div>
        )}
        {job?.result && job.result === info.run && (
          <p>已核对本机资料，数据截至 {info.asOf}。指数、估值和行情到齐后才会推进日期。</p>
        )}
        {info.source.styleError && <p>{info.source.styleError}</p>}
      </section>
      <div className="labOverview">
        <Performance info={info} span={section} choose={choose} />
        <Verdict info={info} />
      </div>
      <section className="labCard labLower">
        <div className="labTabs" id="labTabs">
          {tabs.map(({ id, name, icon: Icon }) => (
            <button key={id} aria-pressed={tab === id} onClick={() => select(id)}>
              <Icon size={16} />
              {name}
            </button>
          ))}
        </div>
        {tab === 'changes' && <LabChanges key={info.run} info={info} onFocus={setChanges} />}
        {tab === 'periods' && <PeriodPicker info={info} date={date} set={setDate} />}
        {(tab === 'preview' || tab === 'periods') &&
          (current ? (
            <Candidates key={current.run + current.date} info={info} slice={current} />
          ) : (
            <div className="labEmpty">{detailError || '正在读取该期依据…'}</div>
          ))}
        {tab === 'attribution' && <Attribution section={info[section]} info={info} span={section} />}
        {tab === 'waiting' &&
          (info.waiting ? (
            <WaitingTest data={info.waiting} />
          ) : (
            <p>本次归档不含入场对照，更新研究后可查看。</p>
          ))}
        {tab === 'forward' && (
          <ForwardTest
            info={info}
            current={current}
            busy={!!job?.busy}
            finished={job?.finished}
            report={forward}
            onReport={setForward}
          />
        )}
        {tab === 'method' && <Method info={info} change={setVersion} />}
      </section>
    </div>
  )
}
