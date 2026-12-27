import React, { useState, useEffect, useRef, useId, useContext, createContext } from 'react'
import { ArrowRight, ChevronDown, CircleAlert, LoaderCircle, Inbox, X } from 'lucide-react'
import {
  changeSeries,
  fmt,
  pct,
  type AI,
  type Workspace,
  type Series,
  type Quotes,
  type Portfolio,
  type Article,
  type TMsg,
} from './data'

export type Dialog = { type: string; s?: string; id?: string }
export type Ctx = {
  db: Workspace
  q: Quotes
  series: Series
  p: Portfolio
  news: Article[]
  failed: string[]
  loading: boolean
  newsBusy: boolean
  page: string
  setPage: (s: string) => void
  open: (d: Dialog | null) => void
  edit: (a: object, msg?: string) => Promise<boolean>
  load: (s: string, force?: boolean) => Promise<void>
  refresh: () => void
  fetchNews: () => void
  toast: (s: string) => void
  symbol: string
  inspect: (s: string) => void
  ai: AI
  setAI: (a: AI) => void
  ask: (message: string, data?: string) => void
  thread: TMsg[]
  setThread: React.Dispatch<React.SetStateAction<TMsg[]>>
  thinking: boolean
  dark: boolean
  toggle: () => void
}
export const AppContext = createContext<Ctx>(null!)
export const useApp = () => useContext(AppContext)
export function Button({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={'btn ' + className} {...props}>
      {children}
    </button>
  )
}
export function Icon({
  label,
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button className={'icon ' + className} aria-label={label} title={label} {...props}>
      {children}
    </button>
  )
}
export function More({ text = '查看全部', onClick }: { text?: string; onClick: () => void }) {
  return (
    <button className="more" onClick={onClick}>
      {text}
      <ArrowRight size={15} />
    </button>
  )
}
export function Empty({
  children,
  busy = false,
  error = false,
}: {
  children: React.ReactNode
  busy?: boolean
  error?: boolean
}) {
  return (
    <div className="empty">
      {busy ? <LoaderCircle className="spin" /> : error ? <CircleAlert /> : <Inbox />}
      {children}
    </div>
  )
}
export function Panel({
  title,
  actions,
  children,
  className = '',
}: {
  title: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={'panel ' + className}>
      <header className="panelHead">
        <h2>{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  )
}
export function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{title}</span>
      {children}
    </label>
  )
}
export function Modal({
  title,
  children,
  wide = false,
}: {
  title: string
  children: React.ReactNode
  wide?: boolean
}) {
  const { open } = useApp()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={() => open(null)}
      onClick={(e) => {
        if (e.target === ref.current) open(null)
      }}
    >
      <div className="modalBody">
        <header className="panelHead">
          <h2>{title}</h2>
          <Icon label="关闭" onClick={() => open(null)}>
            <X />
          </Icon>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Tabs({
  options,
  value,
  onChange,
}: {
  options: string[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="tabs">
      {options.map((k) => (
        <button key={k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>
          {k}
        </button>
      ))}
    </div>
  )
}
export function Mode() {
  const { db, edit } = useApp()
  return (
    <label className="mode">
      {db.demo ? '演示组合' : '我的组合'}
      <ChevronDown size={14} />
      <select
        aria-label="切换组合"
        value={db.demo ? 'demo' : 'mine'}
        onChange={(e) => edit({ type: 'mode', demo: e.target.value === 'demo' })}
      >
        <option value="demo">演示组合</option>
        <option value="mine">我的组合</option>
      </select>
    </label>
  )
}
export function Spark({ values, c }: { values: number[]; c: string }) {
  const id = 'g' + useId().replaceAll(':', '')
  if (values.length < 2) return <span>—</span>
  const min = Math.min(...values),
    max = Math.max(...values)
  const path = values
    .map(
      (v, i) =>
        (i ? 'L' : 'M') +
        (i * 100) / (values.length - 1) +
        ',' +
        (31 - ((v - min) / (max - min || 1)) * 27),
    )
    .join(' ')
  return (
    <svg viewBox="0 0 100 36" className="spark" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={c} stopOpacity=".21" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + 'V36H0Z'} fill={'url(#' + id + ')'} />
      <path
        d={path}
        stroke={c}
        strokeWidth="1.65"
        strokeLinejoin="round"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
export function Curve({
  xs,
  base = [],
  dates,
  unit = '%',
  labels = ['组合收益', '沪深300'],
  digits = 2,
}: {
  xs: number[]
  base?: number[]
  dates: string[]
  unit?: string
  labels?: string[]
  digits?: number
}) {
  const id = 'chart' + useId().replaceAll(':', '')
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640),
    [index, setIndex] = useState<number | null>(null)
  useEffect(() => {
    const obs = new ResizeObserver((e) => {
      setW(Math.max(220, Math.round(e[0].contentRect.width)))
    })
    obs.observe(ref.current!)
    return () => obs.disconnect()
  }, [])
  const h = 213,
    left = unit === '%' ? 42 : digits > 2 ? 62 : 69,
    end = w - 13,
    top = 12,
    bottom = h - 27
  const all = [...xs, ...base]
  const min = Math.min(...all),
    max = Math.max(...all)
  const gap = (max - min || 1) / 4.7,
    mag = 10 ** Math.floor(Math.log10(gap))
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => v >= gap / mag) ?? 10) * mag
  const low = Math.floor(min / step) * step,
    high = Math.max(low + step, Math.ceil(max / step) * step)
  const y = (n: number) => bottom - ((n - low) / (high - low)) * (bottom - top)
  const x = (i: number) => left + (i / (xs.length - 1)) * (end - left)
  const path = (arr: number[]) =>
    arr.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ')
  const yCount = Math.round((high - low) / step)
  const ticks = Math.min(xs.length, w < 470 ? 4 : 7)
  const selected = index !== null && index < xs.length ? index : xs.length - 1
  const pos = x(selected)
  const label = (v: number) => (unit === '%' ? pct(v) : fmt(v, digits) + unit)
  return (
    <div ref={ref} className="curve">
      {xs.length > 1 ? (
        <>
          <svg
            width="100%"
            height={h}
            role="img"
            aria-label={labels[0] + '走势图'}
            viewBox={'0 0 ' + w + ' ' + h}
            onPointerMove={(e) => {
              const px = e.clientX - e.currentTarget.getBoundingClientRect().left
              setIndex(
                Math.max(
                  0,
                  Math.min(xs.length - 1, Math.round(((px - left) / (end - left)) * (xs.length - 1))),
                ),
              )
            }}
            onPointerLeave={() => setIndex(null)}
          >
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="var(--blue)" stopOpacity=".20" />
                <stop offset="1" stopColor="var(--blue)" stopOpacity=".008" />
              </linearGradient>
            </defs>
            {Array.from({ length: yCount + 1 }, (_, i) => {
              const val = low + i * step
              return (
                <g key={i}>
                  <line
                    x1={left}
                    x2={end}
                    y1={y(val)}
                    y2={y(val)}
                    stroke="var(--grid)"
                    strokeDasharray="4 4"
                  />
                  <text x={0} y={y(val) + 4}>
                    {Number(val.toFixed(Math.max(0, Math.min(5, 1 - Math.floor(Math.log10(step))))))}
                    {unit}
                  </text>
                </g>
              )
            })}
            {Array.from({ length: ticks }, (_, i) => {
              const j = Math.round((i / (ticks - 1)) * (xs.length - 1))
              return (
                <text
                  key={i}
                  x={x(j)}
                  y={h - 3}
                  textAnchor={i === ticks - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
                >
                  {dates[j]?.slice(5).replace('-', '/')}
                </text>
              )
            })}
            <path fill={'url(#' + id + ')'} d={path(xs) + ' V' + bottom + 'H' + left + 'Z'} />
            {base.length > 1 && (
              <path
                d={path(base)}
                fill="none"
                stroke="var(--grayline)"
                strokeDasharray="5 4"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            )}
            <path
              d={path(xs)}
              fill="none"
              stroke="var(--blue)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {index !== null && (
              <line
                x1={pos}
                x2={pos}
                y1={top}
                y2={bottom}
                stroke="var(--blue)"
                strokeOpacity=".5"
                strokeDasharray="4 3"
              />
            )}
            <circle cx={pos} cy={y(xs[selected])} r="7.5" fill="var(--blue)" opacity=".12" />
            <circle
              cx={pos}
              cy={y(xs[selected])}
              r="4.5"
              fill="var(--blue)"
              stroke="var(--card)"
              strokeWidth="2"
            />
          </svg>
          {index !== null && (
            <div
              className="tip"
              style={{ left: Math.min(w - 176, Math.max(0, pos + (pos > w / 2 ? -180 : 12))) }}
            >
              <small>{dates[selected]}</small>
              <b>
                {labels[0]}　{label(xs[selected])}
              </b>
              {base.length > 0 && (
                <span>
                  {labels[1]}　{label(base[selected])}
                </span>
              )}
            </div>
          )}
        </>
      ) : (
        <Empty>暂无足够的历史数据</Empty>
      )}
    </div>
  )
}
export const periods: Record<string, number> = { 近1月: 22, 近3月: 64, 近6月: 127, 近1年: 253 }
export function Returns({
  values,
  base,
  dates,
  title = '收益走势',
  labels = ['我的组合', '沪深300'],
  children,
}: {
  values: number[]
  base: number[]
  dates: string[]
  title?: string
  labels?: string[]
  children?: React.ReactNode
}) {
  const [range, set] = useState('近6月')
  const n = periods[range]
  const xs = changeSeries(values.slice(-n)),
    bs = changeSeries(base.slice(-n))
  return (
    <Panel
      title={title}
      actions={<Tabs options={Object.keys(periods)} value={range} onChange={set} />}
      className="returns"
    >
      <div className="legend">
        <span>
          <i />
          {labels[0]} <b>{pct(xs.at(-1))}</b>
        </span>
        {bs.length > 0 && (
          <span>
            <i />
            {labels[1]} <b>{pct(bs.at(-1))}</b>
          </span>
        )}
      </div>
      <Curve xs={xs} base={bs} dates={dates.slice(-n)} labels={labels} />
      {children}
    </Panel>
  )
}
export function Metrics({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <div className="metrics">
      {items.map(([name, v]) => (
        <div key={name}>
          <small>{name}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}
