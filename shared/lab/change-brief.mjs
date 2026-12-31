// Send a single selected explanation and bounded counts. Never attach the full pool,
// local files, per-input hashes, historic outcome rows or registration details.
export function changeBrief(report, selected) {
  const row = report.rows.find((r) => r.symbol === selected)
  if (!row) throw Error('请重新选择对照标的')
  const h = report.history
  return {
    focus: 'changes',
    rule: report.id,
    status: report.to.verdict,
    changes: {
      before: report.before,
      after: report.after,
      fromCut: report.fromCut,
      toCut: report.toCut,
      counts: report.counts,
      row,
      history: h
        ? {
            state: h.state,
            sharedSignals: h.sharedSignals,
            changedRows: h.changedRows,
            rankingChanges: h.rankingChanges,
            listChanges: h.listChanges,
            months: h.months,
            performanceChanges: h.performanceChanges,
            waitChanges: h.waitChanges,
          }
        : null,
    },
    limits:
      '只解释当前选中的证券。before/after 为前后两次横截面。score 和 cutoff 是百分制得分与当期入选线。ownOnly 只替换本股，peersOnly 只替换其余股票。own 和 peers 为两种替换次序的平均贡献。factors 是对同一分差的另一种拆解，不能再相加。金融地产现金转化按中性处理。没有历史对照时不能声称资料未修订。没有评分资格不能补成零分。输入变化不代表经营改善，换榜不能用作交易信号。',
  }
}

const fmt = (x) => (Number.isFinite(x) ? x.toFixed(3) : '—')
const signed = (x) => (x > 0 ? '+' : '') + fmt(x)
const rank = (r) =>
  !r ? '不在成分中' : r.rank ? '第 ' + r.rank + ' 名，' + (r.selected ? '入选' : '未入选') : r.state
export function describeChange(lab) {
  const d = lab.changes,
    r = d.row,
    s = r.split
  const lines = [
    '**' + r.name + ' · ' + r.symbol + '**',
    d.before + '　' + rank(r.before) + '，得分 ' + fmt(r.before?.score),
    d.after + '　' + rank(r.after) + '，得分 ' + fmt(r.after?.score),
  ]
  if (s) {
    lines.push(
      '**什么改变了排名**',
      explainStatus(r),
      '只更新该股资料，' + rank(s.ownOnly) + '。只更新其余成分，' + rank(s.peersOnly) + '。',
      '分数变化 ' +
        signed(r.delta) +
        ' 分，其中本股输入 ' +
        signed(s.own) +
        ' 分，其余成分变化 ' +
        signed(s.peers) +
        ' 分。',
    )
    if (r.before?.group !== r.after?.group)
      lines.push('联动组从' + r.before.group + '变为' + r.after.group + '，可能影响同组百分位与名额。')
    if (r.factors.length)
      lines.push(
        '按因子拆解同一分差，' +
          r.factors.map((f) => f.label + ' ' + signed(f.points)).join('，') +
          '。',
      )
  } else lines.push(r.reason + '。')
  if (d.history) {
    const h = d.history
    lines.push(
      '**核对旧记录**',
      (h.state === 'incomplete' ? '可比较的历史不完整。' : '') +
        '在 ' +
        h.sharedSignals +
        ' 个共同信号日中，入选状态变化 ' +
        h.listChanges +
        ' 条，' +
        h.months +
        ' 个可比批次中收益或核算记录变化 ' +
        h.performanceChanges +
        ' 期。',
    )
  } else lines.push('同一份研究的两次截面，无法核对数据源是否事后修订。')
  lines.push(lab.status + '。本项只能解释相对排名，不能据此判断公司经营已改善或应该交易。')
  return lines.join('\n\n')
}

export function explainStatus(r) {
  const a = r.before,
    b = r.after,
    c = r.split
  if (!c) return r.reason || '样本不足'
  if (a.selected === b.selected) {
    if (c.ownOnly.selected !== b.selected || c.peersOnly.selected !== b.selected)
      return '最终入选状态没变，但只替换一部分数据时会改变结论。'
    return '两种交叉复算都不改变入选状态。'
  }
  const own = c.ownOnly.selected === b.selected,
    peer = c.peersOnly.selected === b.selected
  const action = b.selected ? '入选' : '移出名单'
  if (own && peer) return '只更新本股或只更新其他成分，都足以让它' + action + '。'
  if (!own && !peer) return '同时更新本股和其他成分后才会' + action + '。'
  return own
    ? '只更新本股数据就会' + action + '，只更新其他成分不会。'
    : '只更新其他成分就会' + action + '，仅更新本股数据不会。'
}
