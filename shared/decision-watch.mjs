import { conflict, proofLabel } from './proof.mjs'
// Alerts refer to new, verifiable evidence. A missing series never changes the prior conclusion.
const valid = Number.isFinite
const percent = (v) => (v * 100).toFixed(1) + '%'
export function evidencePoint(d, study) {
  const snapshot = { date: d.timing.date }
  const lens = study?.lens,
    style = study?.style,
    s = study?.strategy
  if (study?.proof)
    snapshot.proof = {
      date: snapshot.date,
      period: d.reports?.[0]?.period,
      state: study.proof.state,
      label: proofLabel(study.proof),
      blocked: conflict(study),
    }
  if (!conflict(study) && lens && !lens.error && lens.date === d.timing.date) {
    snapshot.value = {
      date: lens.date,
      period: lens.period,
      metric: lens.metric,
      percentile: lens.percentile,
      turnaround: lens.turnaround,
      required: lens.defaults.central.needed,
      multiple: lens.defaults.central.multiple,
      adjusted: lens.recurring,
      operating: lens.cash,
      free: lens.free,
    }
  }
  if (style && !style.error && style.all) {
    const stats = style.within ? style.team : style.all
    snapshot.style = {
      through: stats.to,
      n: stats.n,
      within: style.within,
      tenure: style.tenure,
      mean: stats.mean,
      interval: stats.ci,
      fit: stats.fit,
      statement: style.statement,
    }
  }
  if (s?.member && !s.stale && s.asOf <= d.timing.date) {
    snapshot.lab = {
      date: s.asOf,
      rule: s.rule,
      status: s.status,
      rank: s.preview?.rank,
      selected: !!s.preview?.selected,
    }
  }
  return snapshot
}
export function evidenceChanges(previous, point) {
  const changes = []
  if (previous?.date && point.date < previous.date) return { changes, saved: previous }
  const saved = { ...previous, date: point.date }
  const oldProof = previous?.proof,
    newProof = point.proof
  if (
    newProof &&
    (!oldProof || (newProof.period >= oldProof.period && newProof.date >= oldProof.date)) &&
    !(oldProof?.blocked && newProof.state === 'partial')
  ) {
    saved.proof = newProof
    if (newProof.blocked && (!oldProof?.blocked || newProof.state !== oldProof.state))
      changes.push(newProof.label)
    if (!newProof.blocked && oldProof?.blocked) changes.push('公告重新核对一致，请重新评估')
  }
  const a = previous?.value,
    b = point.value
  if (!saved.proof?.blocked && b && (!a || (b.date >= a.date && b.period >= a.period))) {
    saved.value = b
    if (a && a.metric === b.metric) {
      for (const [key, name] of [
        ['adjusted', '滚动扣非利润'],
        ['operating', '滚动经营现金流'],
        ['free', '滚动自由现金流'],
      ]) {
        if (!valid(a[key]) || !valid(b[key])) continue
        if (a[key] > 0 && b[key] <= 0) changes.push(name + '转为非正')
        if (a[key] <= 0 && b[key] > 0) changes.push(name + '转正，复核持续性')
      }
      if (valid(a.percentile) && valid(b.percentile) && b.date > a.date) {
        if (a.percentile > 0.25 && b.percentile <= 0.25)
          changes.push(b.metric + '进入自身历史低四分位，核对盈利是否下修')
        if (a.percentile < 0.75 && b.percentile >= 0.75)
          changes.push(b.metric + '进入自身历史高四分位，核对估值压力')
      }
    }
  }
  const before = previous?.style,
    after = point.style
  if (after && (!before || after.through >= before.through)) {
    saved.style = after
    if (
      before &&
      after.through > before.through &&
      after.within === before.within &&
      before.tenure === after.tenure &&
      before.statement !== after.statement
    )
      changes.push('基金风格对照变化，' + after.statement)
  }
  const old = previous?.lab,
    current = point.lab
  if (current && (!old || current.date >= old.date)) {
    saved.lab = current
    if (old && old.rule === current.rule) {
      if (old.status !== current.status) changes.push('策略验证变化，' + current.status)
      if (current.date > old.date && old.selected !== current.selected)
        changes.push((current.selected ? '进入' : '离开') + '策略预览，仅供复核')
    }
  }
  return { changes, saved }
}
export function watchText(snapshot) {
  const details = [],
    v = snapshot?.value,
    t = snapshot?.style,
    r = snapshot?.lab
  if (snapshot?.proof) details.push(snapshot.proof.date + ' · ' + snapshot.proof.label + '。')
  if (v && !snapshot?.proof?.blocked) {
    const note = v.turnaround
      ? '先看经常性盈利能否恢复'
      : valid(v.percentile)
        ? v.metric + ' 正倍数历史分位 ' + percent(v.percentile)
        : '历史倍数样本有限'
    details.push(
      v.date +
        ' · ' +
        note +
        '。假设 3 年价格年化 8%、期末 ' +
        v.metric +
        ' ' +
        v.multiple.toFixed(2) +
        ' 倍，需' +
        (v.metric === 'PB' ? '净资产' : '年归母利润') +
        ' ' +
        (v.required / 1e8).toFixed(2) +
        ' 亿元。',
    )
  }
  if (t)
    details.push(
      t.through +
        ' · ' +
        (t.within ? '当前团队' : '基金整体') +
        '检验 ' +
        t.n +
        ' 个月，' +
        t.statement +
        '。',
    )
  if (r)
    details.push(
      r.date + ' · ' + r.rule + ' ' + (r.rank ? '预览第 ' + r.rank + ' 名，' : '') + r.status + '。',
    )
  return details
}
