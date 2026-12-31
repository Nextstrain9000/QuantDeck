import { useEffect, useState } from 'react'
import { ArrowUpRight, CalendarCheck, Download, LockKeyhole, ShieldCheck } from 'lucide-react'
import { Button, useApp } from './ui'
import { api, err, color, fmt } from './data'
import { gain, short, type Lab, type Slice } from './labData'

type Receipt<T> = { value: T; digest: string }
type Pick = { symbol: string; name: string; rank: number; score: number; group: string; close: number }
type Locked = {
  month: string
  lockedAt: string
  day: string
  asOf: string
  verdict: string
  picks: Pick[]
  peers: string[]
}
type Mark = {
  h: number
  start: string
  stop: string
  gain: number
  equal: number
  relative: number
  tracker: number
  index: number
  blocked: { symbol: string; why: string }[]
  carried: number
  unfilled: number
  peerCarried: number
}
type Revision = {
  h: number
  symbols: string[]
  resultChanged: boolean
  eventsChanged: boolean
  recomputed: {
    gain: number
    equal: number
    relative: number
    tracker: number
    index: number
    start: string
    stop: string
  }
}
type Batch = {
  lock: Receipt<Locked>
  marks: Receipt<Mark>[]
  progress?: {
    asOf: string
    elapsed: number
    start: string | null
    error?: string
    reviews?: Revision[]
    lastIssue?: { asOf: string; error: string }
    legacy?: number[]
  }
}
export type ForwardReport = {
  run: string
  asOf: string
  month: string
  reason: string | null
  broken: string[]
  records: Batch[]
  aggregate: { h: number; count: number; wins: number; mean: number | null; underReview?: number }[]
}

function download(data: ForwardReport) {
  const href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = href
  a.download = 'QuantDeck-QD-FWD-01-' + data.month + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}
function Roster({ picks }: { picks: Pick[] }) {
  const { inspect } = useApp()
  return (
    <div className="forwardPicks">
      {picks.map((r) => (
        <button
          key={r.symbol}
          title={r.group + ' · ' + fmt(r.score * 100, 1) + ' 分 · 收盘 ' + fmt(r.close)}
          onClick={() => inspect(r.symbol)}
        >
          <small>{r.rank}</small>
          <span>{r.name}</span>
          <small>{r.symbol.slice(2)}</small>
          <ArrowUpRight size={13} />
        </button>
      ))}
    </div>
  )
}
function Track({ batch }: { batch: Batch }) {
  const { lock, marks, progress } = batch,
    l = lock.value
  const when = new Date(l.lockedAt).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <article className="forwardTrack">
      <div className="labBetween">
        <h3>
          <CalendarCheck size={16} />
          {l.day} {when} 锁定
        </h3>
        <span className="labTag">
          {progress?.error
            ? '需要复核'
            : marks.length === 3
              ? '已完成'
              : progress
                ? '已观察 ' + Math.min(60, progress.elapsed) + ' 个交易日'
                : '等待下一个交易日'}
        </span>
      </div>
      <p>
        名单截至 {l.asOf}，对照池 {l.peers.length} 只。{l.verdict}。
        {progress &&
          (progress.start ? '起算日 ' + progress.start + '，' : '') + '已核对至 ' + progress.asOf + '。'}
      </p>
      {progress?.error && (
        <div className="labNotice" role="status">
          {progress.error}
        </div>
      )}
      {!progress?.error && progress?.lastIssue && (
        <p>此前在 {progress.lastIssue.asOf} 发现差异，当前复算已一致。首次到期的数值保持不变。</p>
      )}
      {!!progress?.legacy?.length && (
        <p>旧版的 {progress.legacy.join('、')} 日记录只核对结果，无法逐只比较当时的行情。</p>
      )}
      <div className="forwardSteps">
        {[5, 20, 60].map((h) => {
          const m = marks.find((r) => r.value.h === h)?.value
          const review = progress?.reviews?.find((r) => r.h === h)
          return (
            <div key={h} className={h === 20 ? 'focus' : ''}>
              <div className="labBetween">
                <b>
                  {h} 日{h === 20 ? ' · 主窗口' : ''}
                </b>
                <small>{m?.stop || '未到期'}</small>
              </div>
              {m ? (
                <>
                  <strong className={color(m.relative)}>
                    {short(m.relative, review ? 4 : 2)} <small>个百分点</small>
                  </strong>
                  <small>{review ? '原始记录 · ' : ''}相比当期成分等权</small>
                  <p>
                    名单 {gain(m.gain)} · 等权 {gain(m.equal)}
                    <br />
                    510300 {gain(m.tracker)} · 全收益 {gain(m.index)}
                  </p>
                  <p>
                    名单和对照分别有 {m.blocked.length} / {m.unfilled} 只未计入，沿用旧价 {m.carried} /{' '}
                    {m.peerCarried} 个股日。
                  </p>
                  {m.blocked.length > 0 && (
                    <p>{m.blocked.map((b) => b.symbol.slice(2) + ' ' + b.why).join('、')}</p>
                  )}
                  {review && (
                    <div className="labNotice forwardRevision">
                      <b>新资料复算</b>
                      <p>
                        {review.resultChanged
                          ? '相对等权 ' +
                            short(review.recomputed.relative, 4) +
                            ' 个百分点，较原值变化 ' +
                            short(review.recomputed.relative - m.relative, 4) +
                            ' 个百分点。'
                          : '输入有变化，汇总结果未变。'}
                      </p>
                      {review.resultChanged && (
                        <p>
                          名单 {gain(review.recomputed.gain)} · 等权 {gain(review.recomputed.equal)}
                          <br />
                          510300 {gain(review.recomputed.tracker)} · 全收益{' '}
                          {gain(review.recomputed.index)}
                        </p>
                      )}
                      {review.eventsChanged && <p>换股信息有修订。</p>}
                      {review.symbols.length > 0 && (
                        <details>
                          <summary>{review.symbols.length} 条行情有变化</summary>
                          <p>{review.symbols.join('、')}</p>
                        </details>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <progress
                    aria-label={h + ' 日进度'}
                    max={h}
                    value={Math.min(h, progress?.elapsed || 0)}
                  />
                  <small>
                    {progress?.error
                      ? '等待数据核对'
                      : progress
                        ? '还需 ' + Math.max(0, h - progress.elapsed) + ' 个交易日'
                        : '从下一交易日收盘开始计时'}
                  </small>
                </>
              )}
            </div>
          )
        })}
      </div>
      <details>
        <summary>查看锁定的 {l.picks.length} 只股票与校验摘要</summary>
        <Roster picks={l.picks} />
        <p className="forwardHash">
          <ShieldCheck size={14} /> SHA-256 · {lock.digest}
        </p>
      </details>
    </article>
  )
}
export function ForwardTest({
  info,
  current,
  busy,
  finished,
  report,
  onReport,
}: {
  info: Lab
  current?: Slice
  busy: boolean
  finished?: number
  report?: ForwardReport
  onReport: (r: ForwardReport | undefined) => void
}) {
  const [error, fail] = useState(''),
    [confirm, show] = useState(false),
    [pending, save] = useState(false),
    [retry, bump] = useState(0)
  useEffect(() => {
    let live = true
    onReport(undefined)
    fail('')
    show(false)
    api<ForwardReport>('lab/forward')
      .then((r) => {
        if (live) onReport(r)
      })
      .catch((e) => {
        if (live) fail(err(e))
      })
    return () => {
      live = false
    }
  }, [info.run, finished, retry, onReport])
  async function lock() {
    save(true)
    fail('')
    try {
      onReport(await api<ForwardReport>('lab/forward', { run: info.run }))
      show(false)
    } catch (e) {
      fail(err(e))
    } finally {
      save(false)
    }
  }
  if (!report)
    return (
      <div className="labEmpty" role="status">
        {error || '正在读取前瞻记录…'}
        {error && <Button onClick={() => bump((n) => n + 1)}>重新读取</Button>}
      </div>
    )
  const reason = info.run !== report.run ? '正在查看旧版本，请切回最新研究' : report.reason
  const n = report.records.length
  const preview = current?.rows.filter((r) => r.selected) as Pick[] | undefined
  return (
    <div className="labForward">
      <div className="labBetween">
        <div>
          <h3>锁定名单，等新行情验证</h3>
          <p>QD-FWD-01 · 每月一批 · 主看 20 日相对等权差异</p>
        </div>
        <div className="labButtons">
          {n > 0 && (
            <Button onClick={() => download(report)}>
              <Download />
              导出前瞻记录
            </Button>
          )}
          {!reason && !confirm && (
            <Button className="primary" disabled={busy || !preview?.length} onClick={() => show(true)}>
              <LockKeyhole />
              锁定本月名单
            </Button>
          )}
        </div>
      </div>
      {reason && <p className="forwardReason">{reason}。</p>}
      {error && (
        <div className="labNotice" role="alert">
          {error}
          <Button onClick={() => bump((n) => n + 1)}>重新读取</Button>
        </div>
      )}
      {report.broken.length > 0 && (
        <div role="alert" className="labNotice">
          {report.broken.join('、')} 的记录不完整或摘要不符，未纳入汇总。请检查本机归档。
        </div>
      )}
      {confirm && !reason && preview && (
        <div className="forwardConfirm">
          <h4>核对 {info.asOf} 的盘后预览</h4>
          <p>
            {info.verdict.summary}。以下是待验证的研究样本。确认后本月不能替换，不会下单或开启交易提醒。
          </p>
          <Roster picks={preview} />
          <div className="labButtons">
            <Button disabled={pending} onClick={() => show(false)}>
              取消
            </Button>
            <Button className="primary" disabled={busy || pending} onClick={lock}>
              <LockKeyhole />
              {pending ? '保存中…' : '确认锁定 ' + preview.length + ' 只'}
            </Button>
          </div>
        </div>
      )}
      {n > 0 && (
        <>
          <h4>全部 {n} 批 · 各期相对等权</h4>
          {report.aggregate.some((a) => a.underReview) && (
            <p className="labNotice">汇总保留首次到期的原值，包含待复核记录。请先检查下方的修订差异。</p>
          )}
          <div className="forwardSummary">
            {report.aggregate.map((a) => (
              <div key={a.h}>
                <b>{a.h} 日</b>
                <span>
                  {a.count
                    ? '平均 ' + short(a.mean) + ' 个百分点，胜出 ' + a.wins + '/' + a.count + ' 批'
                    : '暂无到期批次'}
                  {!!a.underReview && ' · 其中 ' + a.underReview + ' 批待复核'}
                </span>
              </div>
            ))}
          </div>
          {report.records.map((batch) => (
            <Track key={batch.lock.digest} batch={batch} />
          ))}
        </>
      )}
      <div className="forwardGuide">
        <div>
          <b>01　固定当时信息</b>
          <p>锁定 20 只等权样本、当时的成分对照与检验结论。每批独立，不追溯登记。</p>
        </div>
        <div>
          <b>02　同一天起算</b>
          <p>从登记日之后首个交易日收盘起算。股票计 0.15% 买入成本，受限部分留空。期末按收盘估值。</p>
        </div>
        <div>
          <b>03　更新后对账</b>
          <p>点击上方“更新研究”核对 5、20、60 日结果。510300 与全收益指数按零成本。观察期可能重叠。</p>
        </div>
      </div>
      <p>这些记录由你选择登记时间，样本可能偏少。结果保存在当前服务，已有检验结论不会因此自动改变。</p>
    </div>
  )
}
