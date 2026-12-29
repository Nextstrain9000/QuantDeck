import { useId, useRef, useState, useEffect } from 'react'
import { fmt } from './data'
import { gain, short, type Section } from './labData'

export function LabCurve({ section }: { section: Section }) {
  const [active, focus] = useState<number | null>(null),
    [relative, change] = useState(false)
  const root = useRef<HTMLDivElement>(null),
    id = useId()
  const [w, resize] = useState(660)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const watcher = new ResizeObserver(([e]) => resize(Math.max(180, Math.round(e.contentRect.width))))
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])
  const values = section.curve
  const dates = [section.stats.primary.first, ...values.map((r) => r.date)]
  const series = relative
    ? [
        {
          title: '策略减等权',
          color: 'var(--blue)',
          points: [0, ...values.map((r) => r.gains.primary - r.gains.equal)],
        },
      ]
    : [
        { title: '质量动量', color: 'var(--blue)', points: [0, ...values.map((r) => r.gains.primary)] },
        {
          title: '当期等权',
          color: 'var(--lab-orange)',
          points: [0, ...values.map((r) => r.gains.equal)],
        },
        {
          title: '沪深 300 ETF',
          color: 'var(--grayline)',
          points: [0, ...values.map((r) => r.gains.tracker)],
        },
      ]
  const data = series.flatMap((x) => x.points)
  const high = Math.max(0.02, ...data),
    low = Math.min(-0.02, ...data)
  const gap = (high - low) / 4
  const step =
    [0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.15, 0.2, 0.25, 0.4, 0.5, 1, 2, 4].find((v) => v >= gap) ||
    Math.ceil(gap)
  const top = Math.ceil(high / step) * step,
    bottom = Math.floor(low / step) * step
  const left = 48,
    right = w - 13,
    h = w < 450 ? 188 : 206
  const x = (i: number) => left + (i / values.length) * (right - left)
  const y = (v: number) => 10 + ((top - v) / (top - bottom)) * (h - 10)
  const point = active == null ? null : Math.max(0, Math.min(dates.length - 1, active))
  const line = (a: number[]) => a.map((v, i) => (i ? 'L' : 'M') + x(i) + ',' + y(v)).join(' ')
  const ticks = w < 360 ? 2 : w < 550 ? 3 : 5
  return (
    <div className="labCurve">
      <div className="labCurveHeader">
        <div className="labLegend">
          {series.map((s) => (
            <span key={s.title}>
              <i style={{ background: s.color }} />
              {s.title}
            </span>
          ))}
        </div>
        <div className="labSwitch small">
          {['累计', '相对等权'].map((title, i) => (
            <button
              key={title}
              aria-pressed={relative === !!i}
              onClick={() => {
                change(!!i)
                focus(null)
              }}
            >
              {title}
            </button>
          ))}
        </div>
      </div>
      <div
        ref={root}
        className="labPlot"
        role="slider"
        aria-label="逐月收益，左右键切换观察日期"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={dates.length - 1}
        aria-valuenow={point ?? dates.length - 1}
        aria-valuetext={
          dates[point ?? dates.length - 1] +
          ' ' +
          series.map((s) => s.title + gain(s.points[point ?? dates.length - 1])).join(' ')
        }
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
            e.preventDefault()
            focus(
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? values.length
                  : Math.max(
                      0,
                      Math.min(
                        values.length,
                        (point ?? values.length) + (e.key === 'ArrowLeft' ? -1 : 1),
                      ),
                    ),
            )
          }
          if (e.key === 'Escape') focus(null)
        }}
        onPointerMove={(e) => {
          const bounds = e.currentTarget.getBoundingClientRect()
          focus(
            Math.round(
              ((((e.clientX - bounds.left) * w) / bounds.width - left) / (right - left)) * values.length,
            ),
          )
        }}
        onPointerDown={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          focus(
            Math.round(((((e.clientX - b.left) * w) / b.width - left) / (right - left)) * values.length),
          )
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') focus(null)
        }}
        onBlur={() => focus(null)}
      >
        <svg width="100%" height={h + 30} viewBox={'0 0 ' + w + ' ' + (h + 30)} aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0%" x2="0%" y1="0%" y2="100%">
              <stop stopColor="var(--blue)" stopOpacity=".15" />
              <stop offset="1" stopColor="var(--blue)" stopOpacity=".005" />
            </linearGradient>
          </defs>
          {Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => {
            const v = top - step * i
            return (
              <g key={i}>
                <line
                  x1={left}
                  x2={right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke={Math.abs(v) < 0.0001 ? 'var(--grayline)' : 'var(--grid)'}
                  strokeDasharray={Math.abs(v) < 0.0001 ? undefined : '3 4'}
                />
                <text x={left - 9} y={y(v) + 4} textAnchor="end">
                  {fmt(Math.abs(v) < 0.0001 ? 0 : v * 100, step < 0.01 ? 1 : 0)}
                  {relative ? '' : '%'}
                </text>
              </g>
            )
          })}
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const k = Math.round((values.length * i) / ticks)
            return (
              <text
                x={x(k)}
                y={h + 22}
                key={i}
                textAnchor={!i ? 'start' : i === ticks ? 'end' : 'middle'}
              >
                {dates[k].slice(0, 7).replace('-', '.')}
              </text>
            )
          })}
          <path
            d={line(series[0].points) + ' L' + right + ',' + h + ' L' + left + ',' + h + 'Z'}
            fill={'url(#' + id + ')'}
          />
          {[...series].reverse().map((s) => (
            <path
              fill="none"
              stroke={s.color}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeWidth={s === series[0] ? 2.6 : 1.8}
              d={line(s.points)}
              key={s.title}
            />
          ))}
          {point != null && (
            <line
              x1={x(point)}
              x2={x(point)}
              y1={8}
              y2={h}
              stroke="var(--grayline)"
              strokeDasharray="4 3"
            />
          )}
          {series.map((s) => (
            <circle
              key={s.title}
              cx={x(point ?? values.length)}
              cy={y(s.points[point ?? values.length])}
              r={4}
              fill={s.color}
              stroke="var(--card)"
              strokeWidth={1.8}
            />
          ))}
        </svg>
        {point != null && (
          <div
            className="labTooltip"
            style={{
              left: Math.min(
                Math.max(0, x(point) + (x(point) > w / 2 ? -192 : 12)),
                Math.max(0, w - 176),
              ),
            }}
          >
            <b>{dates[point]}</b>
            {series.map((s) => (
              <div key={s.title}>
                <span>
                  <i style={{ background: s.color }} />
                  {s.title}
                </span>
                <strong>{relative ? short(s.points[point]) : gain(s.points[point])}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
      <small>
        {relative
          ? '纵轴为累计收益之差，单位为百分点。'
          : '月度结算点连线，收益含分红。最大回撤另按日计算。'}
      </small>
    </div>
  )
}
