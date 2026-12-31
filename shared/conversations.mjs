import { conflict } from './proof.mjs'
import { relativeMultiple } from './interpret.mjs'
import { nextScenarios } from './accounting.mjs'
import { norm, ticker } from './symbol.mjs'

export function focusOf(raw) {
  return (
    raw?.target ||
    raw?.dossier?.symbol ||
    raw?.quote?.symbol ||
    (raw?.code ? 'f' + raw.code : raw?.metrics?.symbol) ||
    ''
  )
}
export function mentions(message, selected = '') {
  const hits = message.matchAll(
    /(?:^|[^A-Za-z0-9.])((?:sh|sz|bj|f)?\d{6}|hk\d{5}|us:[a-z]{1,6}(?:\.[a-z])?)(?![A-Za-z0-9.])/gi,
  )
  const result = new Set()
  for (const m of hits) {
    let raw = m[1]
    if (/^\d{6}$/.test(raw)) {
      if (selected && selected.endsWith(raw) && !/基金\s*\d{6}|\d{6}\s*基金/.test(message))
        raw = selected
      else if (message.includes('基金')) raw = 'f' + raw
    }
    const s = norm(raw)
    if (s) result.add(s)
  }
  return [...result]
}
export function focusCode(message) {
  return mentions(message)[0] || ''
}

// Never send free-form question text to the public search API. A short
// explicit security name can be looked up and must resolve unambiguously.
export function namedInstrument(message) {
  if (
    !/股票|基金|这只|这支|这个股|建仓|补仓|加仓|市盈率|财报|估值|走势|现金流|基本面|回撤|夏普|股价|股息|值得买|买入|适合投资|净值/.test(
      message,
    )
  )
    return ''
  const compact = message
    .trim()
    .replace(
      /^(?:请|能不能|帮我|麻烦|想问下|我想知道|我想了解|一下|看看|分析|研究|解读|评估|下|股票|基金|关于|\s)+/,
      '',
    )
  const candidate = compact.match(
    /^([\p{Script=Han}]{2,10}?)(?=这只|这支|这个股|值得|适合|什么时候|何时|是否|的(?:财报|估值|走势|市盈率|风险|现金流|基本面|回撤|夏普)|可以(?:买|加仓|建仓)|现在能|[，,。？?]|$)/u,
  )?.[1]
  if (
    !candidate ||
    /这|那|它|该股|板块|当前|哪个|哪些|我的|如何|怎么|投资|公司|股票|基金|现金流|行业|趋势|情况|风险|列表|榜单|市场|组合|机会|科技股|经济|补仓|建仓|加仓|跟踪|上面|解释|比较|角度|策略|宏观|提醒|关键|证据|盈利|财报|增长|价格|前面|上一|核心|何时|什么|对象|今日|历史|筛选|今天|建议|条件|这个|分析|继续|你好|谢谢/.test(
      candidate,
    )
  )
    return ''
  return candidate
}
export function identify(symbol, name = '') {
  const code = ticker(symbol)
  return [name === code || name === symbol ? '' : name, code].filter(Boolean).join(' · ')
}
export function requestText(question, content, history, quick) {
  const obj = JSON.parse(content || '{}')
  const d = obj.dossier
  if (obj.candidates || obj.selected) {
    obj.drawdownRule =
      '区间最大回撤为整段历史内峰至谷的最大跌幅。当前距60日高点是最新值除以最近60日最高收盘值减一，择时只用后者。15%是风险阈值，不能作为实际跌幅引用。每次写回撤都注明相应口径。'
    for (const item of [...(obj.candidates || []), ...(obj.screen?.examples || []), obj.selected].filter(
      Boolean,
    )) {
      if (Number.isFinite(item.dd)) {
        item.区间最大回撤百分数 = item.dd
        delete item.dd
      }
      if (item.near) {
        const { close, ma20, ma60, drawdown60 } = item.near
        item.当前走势 = { close, ma20, ma60, 当前距60日高点百分数: drawdown60 }
        delete item.near
      }
      const valuation = relativeMultiple(item)
      if (valuation) {
        item.估值对照 = valuation.statement
        delete item.peer
      }
      if (item.peer && item.peer.count < 4)
        item.peer = { count: item.peer.count, limit: '同行不足4家，不能推断估值偏离' }
    }
  }
  const subject = obj.lab?.focus === 'changes' ? obj.lab.changes?.row : null
  const label = subject
    ? '本轮唯一换榜研究对象为「' +
      identify(subject.symbol, subject.name) +
      '」（' +
      subject.symbol +
      '）。它和该股均指此证券。以本轮对照日期及数据为准。\n'
    : d
      ? '本轮唯一研究对象为' +
        (d.symbol.startsWith('f') ? '基金' : '证券') +
        '「' +
        identify(d.symbol, d.name) +
        '」（' +
        d.symbol +
        '）。这只、该股、它均指该对象。\n'
      : ''
  if (d) {
    if (relativeMultiple(d)) {
      d.估值对照 = relativeMultiple(d).statement
      delete d.peer.discount
    }
    // Trim only the outbound copy, after complete financial and filing checks.
    if (Array.isArray(d.reports)) d.reports = d.reports.slice(0, 3)
    delete d.anchor
    delete obj.customHurdle
    delete obj.entryOptions
    delete obj.point
    const plan = obj.verification?.entryPlan
    obj.ruleBook = {
      nextScenario:
        !plan && /建仓|补仓|加仓|入场|推演|均线|时点/.test(question)
          ? nextScenarios(d.levels, d.timing?.financeOK, conflict(obj.verification))?.description
          : undefined,
      conclusion: conflict(obj.verification)
        ? '公告冲突或日期未对齐，暂停判断'
        : obj.verification?.incomplete
          ? '资料不完整，暂停判断'
          : plan?.current || d.timing?.label,
      finance: d.timing?.eligibility,
      priceChecks: d.timing?.checks,
      note: conflict(obj.verification)
        ? '先解释公告数字或日期差异，暂停依赖盈利数字的结论和入场信号。'
        : plan
          ? '定点追踪的 entryPlan 是本轮优先条件。即使基础行情形态满足，也不得越过滚动扣非、经营现金流、公告与申购风险或价格上限。注意历史等待比较未使用这些约束。'
          : '只有此处的财务与价格规则是硬性条件。营收同比、单季趋势、过去同类形态和情景假设是研究线索，不是额外门槛。财务门槛均看最新累计报表。财务、价格、基金申购检查需同时成立。严格保留当前程序结论。',
    }
    d.timing = { ...d.timing, checks: undefined, eligibility: undefined }
    if (d.levels)
      d.levels = {
        now: d.levels.now,
        next20: d.levels.next20,
        next60: d.levels.next60,
        riskAt15: d.levels.risk,
        priceUnit: d.fund ? '收益指数，不能作申购净值' : '复权收盘价',
        description: '下一观察日滚动均线与假设收盘临界点，不是目标价',
      }
    delete d.checkpoints
  }
  if (quick && d) {
    d.reports = d.reports.slice(0, 1)
    if (d.team) d.team.prior = []
    if (!/收益|回报|夏普|波动|历史/.test(question)) delete d.periods
  }
  // Remove secondary data as whole fields. Never slice off the subject or break JSON.
  let material = content ? JSON.stringify(obj) : ''
  if (material.length > 10600) {
    if (d) {
      d.reports = d.reports.slice(0, 1)
      delete obj.pulse
      delete obj.selected
    }
    if (obj.candidates)
      for (const r of obj.candidates) {
        delete r.peer
        delete r.sortino
        delete r.ma20vs60
      }
    if (obj.tracking?.changes) obj.tracking.changes = obj.tracking.changes.slice(0, 2)
    if (d?.team) d.team.prior = []
    material = JSON.stringify(obj)
  }
  if (material.length > 10600 && obj.verification) {
    const v = obj.verification
    if (v.analog) {
      v.analog.window = v.analog.window.filter((w) => w.days === 20)
      delete v.analog.relativeRisk
      delete v.analog.currentTeamRisk
    }
    if (v.evidence)
      for (const k of ['supporting', 'opposing', 'next', 'caveats'])
        v.evidence[k] = v.evidence[k]?.slice(0, 2)
    if (d?.team) {
      delete d.team.notes
      delete d.team.comparison
    }
    material = JSON.stringify(obj)
  }
  if (material.length > 10600) throw Error('研究资料过长，请缩小对比范围')
  const prev = history
    .filter((m) => !m.error && (m.role === 'assistant' || m.role === 'user'))
    .slice(-4)
    .map((m) => m.role + ' ' + m.text.slice(0, 480))
    .join('\n')
  return (
    label +
    (prev ? '同一会话的历史记录\n' + prev + '\n' : '') +
    (material ? '研究资料\n' + material + '\n' : '') +
    '本轮问题\n' +
    question
  )
}

export function screenIntent(question) {
  const scope = /QDII|海外基金|境外基金/i.test(question)
    ? 'qdii'
    : /债券基金|债基|纯债/.test(question)
      ? 'zq'
      : /指数基金|指数型|ETF联接/i.test(question)
        ? 'zs'
        : /混合型|混合基金/.test(question)
          ? 'hh'
          : /选基|基金|股基/.test(question)
            ? 'gp'
            : /港股/.test(question)
              ? 'hk'
              : /美股/.test(question)
                ? 'us'
                : 'cn'
  const domestic = scope === 'cn',
    stock = ['cn', 'us', 'hk'].includes(scope)
  const theme = domestic
    ? ['科技成长', '新能源', '医药医疗', '消费', '先进制造', '资源周期', '金融'].find((k) =>
        question.includes(k),
      ) ||
      (/科技股|科技板块|半导体|人工智能/.test(question)
        ? '科技成长'
        : /医药股|医疗股/.test(question)
          ? '医药医疗'
          : /银行股/.test(question)
            ? '金融'
            : '')
    : ''
  const mode = /稳健|低波|回撤小|控制回撤|保守/.test(question)
    ? '稳健'
    : /趋势|动量|强势/.test(question)
      ? '趋势'
      : stock && /低估|估值低|价值股/.test(question)
        ? '价值'
        : domestic && /质量|盈利能力|现金流|高ROE/i.test(question)
          ? '质量'
          : domestic && (/成长/.test(question) || theme === '科技成长')
            ? '成长'
            : '综合'
  const timing =
    /建仓|补仓|加仓/.test(question) && /筛选|寻找|选出|哪些|机会|选股|列表|推荐|可以.*的/.test(question)
  const requested = !!(
    timing ||
    theme ||
    /选股|选基|股基榜|股票榜|基金榜|有哪些.*(股票|股|基金)|哪只.*(股|基金)|最值得.*(研究|投资)|最有投资价值|(?:筛选|找出|推荐|寻找|挑选|排名|精选|机会).*(?:股|基金|标的|候选)|(?:股票|美股|港股|基金|板块).*(?:机会|排名|推荐|排行|前[三五十]|排名靠前)|(?:沪深\s?300|QDII|债基).*(?:榜|机会)/i.test(
      question,
    )
  )
  return { scope, theme, mode, requested, timing, stock, domestic }
}

export function alertMaterial(title, body, evidence) {
  const value = { title, body, evidence }
  const full = JSON.stringify(value)
  if (full.length <= 7500) return full
  const partial = {
    title: title.slice(0, 512),
    body: body.slice(0, 2500),
    symbol: evidence?.symbol,
    partial: true,
  }
  if (evidence)
    for (const k of [
      'date',
      'changed',
      'checks',
      'timing',
      'fin',
      'previous',
      'team',
      'peer',
      'entries',
      'adds',
      'growthTech',
      'entrants',
    ]) {
      if (evidence[k] != null && JSON.stringify({ ...partial, [k]: evidence[k] }).length <= 7500)
        partial[k] = evidence[k]
    }
  return JSON.stringify(partial)
}

// A card is the start of a new evidence context, even inside a room for the
// same security. Only subsequent follow-ups may draw on this card's turns.
export function recentTurns(messages) {
  const start = messages.findLastIndex((m) => m.raw && m.role !== 'user')
  const recent = messages.slice(Math.max(0, start - 1, messages.length - 6))
  return recent.filter((m, i, all) => {
    const answer = m.role === 'user' ? all[i + 1] : m
    return !!answer?.attached && !answer.error
  })
}
