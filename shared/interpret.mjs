import { conflict, proofLines } from './proof.mjs'
import { entryLines, pinLines, wantsTiming } from './decision-context.mjs'
import { decisionSections } from './decision-text.mjs'
import { nextScenarios } from './accounting.mjs'
import { ticker } from './symbol.mjs'

const percent = (x) => (Number.isFinite(x) ? x.toFixed(2) + '%' : '暂无')
const pp = (x) => (Number.isFinite(x) ? x.toFixed(2) + ' 个百分点' : '暂无')
const amount = (x) =>
  Number.isFinite(x)
    ? Math.abs(x) > 1e8
      ? (x / 1e8).toFixed(2) + ' 亿元'
      : (x / 1e4).toFixed(2) + ' 万元'
    : '未披露'
function historyText(review, question) {
  if (!review) return ['本次没有构成完整窗口的可用历史，不能估算后续分布。']
  const h = /60\s*(?:天|日)/.test(question) ? 60 : /\b5\s*(?:天|日)/.test(question) ? 5 : 20
  const key = /补仓形态|加仓形态/.test(question)
    ? 'add'
    : /建仓形态/.test(question)
      ? 'entry'
      : 'windows'
  const w = review[key].find((w) => w.h === h)
  const a = w.all
  if (!a.n) return ['没有可用的完整历史窗口。']
  return [
    (key === 'entry' ? '建仓价格形态' : key === 'add' ? '补仓价格形态' : review.label) +
      '。从 ' +
      review.first +
      ' 到 ' +
      review.last +
      '，有 ' +
      a.n +
      ' 个不重叠的 ' +
      h +
      ' 日窗口。',
    '从下一次收盘起算，收益中位数 ' +
      percent(a.median) +
      '，不筛选形态时为 ' +
      percent(w.base.median) +
      '。' +
      a.wins +
      ' 组为正，最差收益 ' +
      percent(a.worst) +
      '。',
    a.paired
      ? '其中 ' +
        a.paired +
        ' 组与 ' +
        review.reference +
        ' 起止日一致，超额中位数 ' +
        pp(a.excess) +
        '。'
      : '未取得同日基准。',
    '前后两段中位数为 ' +
      percent(w.early.median) +
      ' 和 ' +
      percent(w.later.median) +
      '，' +
      w.status +
      '。只回看价格形态，未计成本，不能视为入场成功率。',
  ]
}
export function describeStudy(question, d, study, tracking) {
  const { supporting, opposing, next, caveats } = study.outline
  const t = conflict(study) ? { ...d.timing, label: '暂停判断，先核对公告' } : d.timing,
    f = d.reports[0],
    p = study.positions
  const blocks = []
  function section(title, items) {
    const clean = [...new Set(items.filter(Boolean))]
    if (clean.length)
      blocks.push(
        '**' +
          title +
          '**\n' +
          clean.map((line) => (/[。！？…！\n；]$/.test(line) ? line : line + '。')).join(''),
      )
  }
  if (tracking) {
    section('跟踪记录', [
      '最初记录于 ' +
        tracking.created +
        '，当时为' +
        tracking.origin.label +
        '，当前为' +
        t.label +
        '。',
      ...tracking.results.map(
        (x) =>
          x.h +
          ' 日回报 ' +
          percent(x.roi) +
          '，最大回撤 ' +
          percent(x.dd) +
          (x.excess != null ? '，同期超额 ' + pp(x.excess) : '') +
          '。',
      ),
      tracking.results.length < 3
        ? '尚有 ' + (3 - tracking.results.length) + ' 期未完成，不提前下结论。'
        : '',
    ])
  }
  if (conflict(study))
    section('先核对公告', [
      study.proof?.state === 'later'
        ? '公告晚于当前行情观察日，请等待下一份收盘行情。'
        : '公告的利润数字与财报接口存在差异，先核实原文，暂不按这一项判断。',
    ])
  if (
    study.proof &&
    (conflict(study) || /公告|原文|核对|核验|扣非|滚动|近四季|财报|利润|TTM/i.test(question))
  )
    section('公告复算', proofLines(study.proof))
  if (t.state === 'paused') section('暂停判断', t.reasons)
  const history = /回测|历史|复盘|相似|类似走势|形态|后来/.test(question)
  const timing = wantsTiming(question)
  if (study.capLine) section('观察价假设', [study.capLine])
  if (study.pin) section('定点追踪', pinLines(study.pin))
  const decision =
    study.entry || (timing && study.conditions?.[/加仓|补仓|回撤企稳/.test(question) ? 'add' : 'entry'])
  if (decision) section('入场观察', entryLines(decision))
  if (history) section('历史对照', historyText(study.review, question))
  for (const [title, lines] of decisionSections(study)) {
    if (title === '跨期策略核验' && !/策略|持仓|排名|回测|买|入场|建仓|补仓|加仓|投资/.test(question))
      continue
    if (title === '当前价格需要什么业绩' && history && !/估值|价格|盈利|利润|市盈率/.test(question))
      continue
    section(title, lines)
  }
  if (timing && t.ma20 && !conflict(study)) {
    const l = d.levels
    section('当前条件 · ' + t.label, [
      (d.fund ? '收益指数 ' : '复权收盘 ') +
        t.price +
        '，20 日线 ' +
        t.ma20 +
        '，60 日线 ' +
        t.ma60 +
        '，距高点 ' +
        percent(t.dd) +
        '。',
      ...t.reasons.slice(0, 2),
    ])
    if (l && !decision)
      section('下个观察日', [
        '超过 ' +
          l.next20.value +
          ' 才能站上滚动 20 日线。若不高于 ' +
          l.risk.value +
          '，从滚动高点回撤将达到 15%。',
        nextScenarios(l, t.financeOK, conflict(study))?.description || '可在情景推演中复核。',
      ])
  }
  if (d.fund) {
    const m = d.team,
      ref = m?.comparison?.at(-1)
    section('管理团队与申购', [
      m
        ? m.current.team +
          ' 自 ' +
          m.current.start +
          ' 起管理，任期累计 ' +
          percent(m.current.roi) +
          '。'
        : '缺少可靠的管理任期。',
      m?.dd != null ? '净值窗口 ' + m.start + ' 至 ' + m.end + ' 的回撤为 ' + percent(m.dd) + '。' : '',
      ref ? ref.label + '较同类平均 ' + pp(ref.edge) + '。' : '',
      d.fund.status + '，实际以销售渠道为准。',
    ])
    if (p)
      section('已披露的风险敞口', [
        p.date +
          ' 的 ' +
          p.stocks.length +
          ' 只重仓股占净值 ' +
          percent(p.cover) +
          '，其中前三只为 ' +
          p.stocks
            .slice(0, 3)
            .map((x) => x.name + ' ' + percent(x.weight))
            .join('、') +
          '。',
        opposing.find((x) => x.includes('静态影响')),
        '披露滞后，名单未覆盖其余资产。',
      ])
  }
  if (f && !f.stale && !conflict(study)) {
    if (/现金|回款|增长|ROE|估值|基本面|盈利|利润|财报/i.test(question)) {
      const v = d.valuation
      section('财报怎么读', [
        f.period +
          ' 累计归母 ' +
          amount(f.profit) +
          '，扣非 ' +
          amount(f.adjusted) +
          (d.bridge?.nonRecurring != null ? '，相差 ' + amount(d.bridge.nonRecurring) : '') +
          '。' +
          (f.roe == null ? '' : '加权 ROE ' + percent(f.roe) + '。'),
        !f.bank && f.operating != null
          ? '经营现金流 ' + amount(f.operating) + '，扣除长期资产购建支出后 ' + amount(f.free) + '。'
          : '',
        study.filing?.check?.debtRestructuring != null
          ? '公告单列债务重组损益 ' +
            amount(study.filing.check.debtRestructuring) +
            '，需要区分一次性损益。'
          : '',
        v?.hurdle != null
          ? '若 ' +
            v.metric +
            ' 回到同行中位数，要维持现价需对应的' +
            v.basis +
            '变动 ' +
            percent(v.hurdle) +
            '。'
          : v?.note,
      ])
    }
  }
  if ((!d.fund && !history) || /反对|反面|风险|利空/.test(question)) {
    section(
      '反对证据',
      opposing
        .filter(
          (s) =>
            !blocks.some(
              (b) =>
                b.includes(s) ||
                (s.startsWith('累计归母 ') && b.includes('累计归母 ')) ||
                (s.startsWith('报告列示债务') && b.includes('债务重组')),
            ),
        )
        .slice(0, 2),
    )
    section('支持证据', supporting.filter((s) => !blocks.some((b) => b.includes(s))).slice(0, 2))
  }
  section(
    '接下来核对',
    next
      .filter(
        (s) =>
          !blocks.some(
            (b) =>
              b.includes(s) ||
              (s.startsWith('下一次收盘超过') && b.includes('滚动 20 日线')) ||
              (s.startsWith('若下次收盘') && b.includes('从滚动高点回撤')),
          ),
      )
      .slice(0, 2),
  )
  if (!blocks.length) section('核对范围', [...t.reasons, ...caveats.slice(0, 2)])
  return blocks.join('\n\n')
}

// These checks are deliberately narrow. Only compare explicitly labelled
// numerical claims, in the same period and unit. Do not score free text.
export function answerWarnings(text, d, study) {
  const warnings = []
  if (!text.includes(d.name) && !text.toLowerCase().includes(ticker(d.symbol).toLowerCase()))
    warnings.push('回答未写明当前标的，请核对是否与 ' + d.name + ' 相关。')
  const stamp = text.match(/(?:行情观察日|观察日|复权收盘日)[为：:\s]*(\d{4}-\d{2}-\d{2})/)?.[1]
  if (stamp && stamp !== d.timing.date)
    warnings.push('回答中的观察日不同于程序所用行情日 ' + d.timing.date + '。')
  if (
    (conflict(study) ||
      study?.partial ||
      ['blocked', 'paused', 'price', 'watch'].includes(study?.entry?.state) ||
      ['wait', 'risk', 'paused'].includes(d.timing.state)) &&
    /(?:建议|应当|可以|适合|应该)(?:现在|立即|直接|马上|当前|立刻)(?:买入|建仓|加仓|补仓)/.test(
      text.replace(/(?:不|未|没有)(?:建议|应当|可以|适合|应该)/g, ''),
    )
  )
    warnings.push(
      '回答含有与当前规则冲突的操作表述，程序状态为' +
        (conflict(study) || study?.partial ? '暂停判断' : study?.entry?.label || d.timing.label) +
        '。',
    )
  if (!d.bridge || !d.reports[0]) return warnings
  const pattern =
    /(累计|单季|滚动四季|TTM)\s*(扣非|归母)(?:净利(?:润)?)?[为是约\s：:]*(亏损)?\s*([+\-−]?[\d,]+(?:\.\d+)?)\s*(亿元|万元|元)/gi
  for (const [, period, field, loss, number, unit] of text.replaceAll('**', '').matchAll(pattern)) {
    const column =
      period === '累计' ? d.reports[0] : period === '单季' ? d.bridge.quarterly : d.bridge.ttm
    const value = column[field === '扣非' ? 'adjusted' : 'profit']
    if (!Number.isFinite(value)) continue
    const scale = unit === '亿元' ? 1e8 : unit === '万元' ? 1e4 : 1
    const v = Number(number.replaceAll(',', '').replace('−', '-')) * scale
    const precision = (number.split('.')[1] || '').length
    if (
      Number.isFinite(v) &&
      Math.abs((loss ? -Math.abs(v) : v) - value) > scale * 0.501 * 10 ** -precision
    )
      warnings.push(period + field + '与资料不符。程序记录为 ' + amount(value) + '，请核对口径。')
  }
  return [...new Set(warnings)].slice(0, 3)
}

// Only compare claims with an unambiguous nearby name and unit. A risk
// threshold by itself is not a measured drawdown.
export function drawdownWarnings(text, rows) {
  const out = new Set()
  const values = rows.filter((x) => x?.name && Number.isFinite(x.near?.drawdown60))
  for (const piece of text.replace(/[\s*]/g, (v) => (v === '\n' ? v : '')).split(/[。；;！!？?\n]/)) {
    const named = values.filter((x) => piece.includes(x.name) || piece.includes(ticker(x.symbol)))
    if (named.length !== 1) continue
    const row = named[0]
    const rule =
      /(距(?:近)?60日高点(?:以来)?(?:的)?(?:回撤)?|60日(?:当前)?回撤|当前回撤|(?:近一年|近1年|区间|期间)最大回撤|回撤)(?:为|约为|约|达|是|至|：|:)?([+−-]?\d+(?:\.\d+)?)%/g
    for (const [whole, label, reported] of piece.matchAll(rule)) {
      if (
        /阈值|警戒线|风险线|红线|假如|如果|假设|触发线|接近|超过|大于|不少于|至少|低于|不低于/.test(
          piece,
        )
      )
        continue
      const actual = Math.abs(Number(reported.replace('−', '-')))
      const max = label.includes('最大')
      const expected = max ? row.dd : row.near.drawdown60
      const digits = (reported.split('.')[1] || '').length
      if (label === '回撤' && !(actual === 15 && piece.includes('排除'))) continue
      if (
        !whole ||
        !Number.isFinite(expected) ||
        Math.abs(actual - Math.abs(expected)) <= 0.501 * 10 ** -digits
      )
        continue
      out.add(
        row.name +
          '的' +
          (max ? '区间最大回撤' : '当前距 60 日高点的回撤') +
          '为 ' +
          expected.toFixed(2) +
          '%，请区分实测值、不同区间和风险门槛。',
      )
    }
  }
  return [...out].slice(0, 3)
}

export function relativeMultiple(row) {
  const peer = row?.peer
  if (!peer || peer.count < 4 || !['PE', 'PB'].includes(peer.metric) || !(peer.median > 0)) return null
  const multiple = peer.metric === 'PB' ? row.pb : row.pe
  if (!(multiple > 0)) return null
  const change = (multiple / peer.median - 1) * 100
  const direction = Math.abs(change) < 0.005 ? '持平' : change > 0 ? '溢价' : '折价'
  const statement =
    peer.metric +
    ' ' +
    multiple.toFixed(2) +
    ' 倍，同行 ' +
    peer.count +
    ' 家中位数 ' +
    peer.median.toFixed(2) +
    ' 倍，相对' +
    direction +
    (direction === '持平' ? '' : ' ' + Math.abs(change).toFixed(2) + '%')
  return { direction, change, metric: peer.metric, statement }
}
export function multipleWarnings(text, rows) {
  const out = new Set()
  const values = rows.filter((x) => x?.name && relativeMultiple(x))
  for (const sentence of text.replace(/[ \t*]/g, '').split(/[。；;！!？?\n]/)) {
    const named = values.filter((x) => sentence.includes(x.name) || sentence.includes(ticker(x.symbol)))
    if (named.length !== 1 || /若|假设|未必|可能|并非|是否|预计|假如/.test(sentence)) continue
    const row = named[0],
      v = relativeMultiple(row)
    const parts = sentence.split(/，(?=[^，]{0,12}(?:ROE|增速|现金流|回撤))/i)
    for (const piece of parts) {
      if (!/PE|PB|市盈率|市净率|估值/i.test(piece) || !/同业|行业|同行|可比|中位/.test(piece)) continue
      if (
        (/PB|市净率/i.test(piece) && v.metric !== 'PB') ||
        (/PE|市盈率/i.test(piece) && v.metric !== 'PE')
      )
        continue
      const low = /(?<!不)(?:低于|低过|低出)(?:同行|同业|行业|可比|中位)|(?:折价|折扣)/.test(piece)
      const high = /(?<!不)(?:高于|超过|高出)(?:同行|同业|行业|可比|中位)|溢价/.test(piece)
      if ((low && v.change > 0.005) || (high && v.change < -0.005))
        out.add(row.name + '的估值比较方向需复核。程序记录为 ' + v.statement + '。')
    }
  }
  return [...out].slice(0, 3)
}
