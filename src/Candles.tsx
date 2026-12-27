import { useState, useRef, useEffect } from 'react'
import { fmt, type Bar } from './data'
import { avg } from '../shared/engine.mjs'
import { Empty } from './ui'
// Render true OHLC candles. Width follows the containing dialog, volumes share its time axis.
export function Candles({ bars, count }: { bars: Bar[]; count: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, width] = useState(540),
    [index, select] = useState(-1)
  useEffect(() => {
    const observer = new ResizeObserver((es) => width(Math.max(220, es[0].contentRect.width)))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const xs = bars.slice(-count),
    n = xs.length
  if (!n || xs.some((b) => !(b.low! > 0 && b.high! > 0 && b.open! > 0)))
    return (
      <div ref={ref}>
        <Empty>暂无完整高低开收数据</Empty>
      </div>
    )
  const moving = (len: number) =>
    xs.map((_, i) => {
      const end = bars.length - n + i + 1
      return end < len ? null : avg(bars.slice(end - len, end).map((d) => d.price))
    })
  const fast = moving(5),
    slow = moving(20)
  const values = [...fast, ...slow].filter((v): v is number => v !== null)
  const max = Math.max(...xs.map((b) => b.high!), ...values),
    min = Math.min(...xs.map((b) => b.low!), ...values),
    volume = Math.max(1, ...xs.map((b) => b.volume ?? 0))
  const step = (w - 59) / n,
    x = (i: number) => 55 + step * (i + 0.5),
    y = (v: number) => 10 + ((max - v) / (max - min || 1)) * 145
  const selected = xs[index] ?? xs[n - 1]
  const digits = max < 10 ? 3 : 2
  const ma = (list: (number | null)[]) =>
    list
      .map((value, i) => {
        if (value === null) return ''
        return (i === 0 || list[i - 1] === null ? 'M' : 'L') + x(i) + ',' + y(value)
      })
      .join(' ')
  return (
    <div className="candles" ref={ref}>
      <div className="actions wrap">
        <b>{selected.date}</b>
        {['开', '高', '低', '收'].map((k, i) => (
          <span key={k}>
            {k} {fmt([selected.open, selected.high, selected.low, selected.price][i], digits)}
          </span>
        ))}
        <span>量 {fmt(selected.volume, 0)}</span>
      </div>
      <svg
        width="100%"
        height="230"
        onPointerLeave={() => select(-1)}
        onPointerMove={(e) =>
          select(
            Math.min(
              n - 1,
              Math.max(
                0,
                Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - 55) / step),
              ),
            ),
          )
        }
      >
        {Array.from({ length: 5 }, (_, i) => {
          const v = min + (i * (max - min)) / 4
          return (
            <g key={i}>
              <line x1="54" x2={w} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeDasharray="4 4" />
              <text x="0" y={y(v) + 3}>
                {fmt(v, digits)}
              </text>
            </g>
          )
        })}
        {xs.map((b, i) => {
          const c = b.price >= b.open! ? 'var(--up)' : 'var(--down)',
            h = ((b.volume ?? 0) / volume) * 34,
            bw = Math.max(0.7, step * 0.68)
          return (
            <g key={b.date} fill={c}>
              <line x1={x(i)} x2={x(i)} y1={y(b.high!)} y2={y(b.low!)} stroke={c} />
              <rect
                x={x(i) - bw / 2}
                width={bw}
                y={Math.min(y(b.price), y(b.open!))}
                height={Math.max(1, Math.abs(y(b.price) - y(b.open!)))}
              />
              <rect x={x(i) - bw / 2} width={bw} y={202 - h} height={h} opacity=".56" />
            </g>
          )
        })}
        <path d={ma(fast)} fill="none" stroke="#e7a436" strokeWidth="1.25" />
        <path d={ma(slow)} fill="none" stroke="#8264ef" strokeWidth="1.25" />
        <text x="0" y="177" style={{ fill: '#e7a436' }}>
          MA5
        </text>
        <text x="0" y="196" style={{ fill: '#8264ef' }}>
          MA20
        </text>
        {[0, 0.333, 0.667, 1].map((t) => {
          const i = Math.round(t * (n - 1))
          return (
            <text key={t} x={x(i)} y="224" textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}>
              {xs[i].date.slice(5)}
            </text>
          )
        })}
        {xs[index] && (
          <line
            x1={x(index)}
            x2={x(index)}
            y1="5"
            y2="203"
            stroke="var(--second)"
            strokeDasharray="3 3"
          />
        )}
      </svg>
    </div>
  )
}
