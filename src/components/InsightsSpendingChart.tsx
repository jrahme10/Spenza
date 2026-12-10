import { useMemo, useState } from 'react'
import CountUp from './CountUp'

export type SpendingCategory = { name: string; value: number }
export type SpendingTrendBucket = {
  label: string
  total: number
  byCategory: Record<string, number>
  current: boolean
}

type Props = {
  categories: SpendingCategory[]
  total: number
  format: (n: number) => string
  trend: SpendingTrendBucket[]
  trendTitle: string
}

const COLORS = ['#e8891c', '#d9434e', '#7c4de0', '#2f6fe0', '#14a37f', '#d6409f', '#8a6d3b', '#4a90a4']
const RADIUS = 56
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * Animated spending breakdown for the Insights tab: a donut that draws in,
 * a tappable category list, and a small trend chart. Display only: every
 * figure is passed in from App, so it shows exactly the numbers the old list did.
 */
export default function InsightsSpendingChart({ categories, total, format, trend, trendTitle }: Props) {
  const [picked, setPicked] = useState<string | null>(null)
  // Forget a selection that no longer exists in this period.
  const selected = picked && categories.some((c) => c.name === picked) ? picked : null

  const segments = useMemo(() => {
    let offset = 0
    return categories.map((c, i) => {
      const fraction = total ? c.value / total : 0
      const length = Math.max(0, fraction * CIRCUMFERENCE - (categories.length > 1 ? 3 : 0))
      const segment = {
        ...c,
        color: COLORS[i % COLORS.length],
        pct: Math.round(fraction * 100),
        dash: `${length.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`,
        offset: (-offset).toFixed(2),
        delay: 120 + i * 110,
      }
      offset += fraction * CIRCUMFERENCE
      return segment
    })
  }, [categories, total])

  const selectedSegment = segments.find((s) => s.name === selected)
  const trendValues = trend.map((b) => (selected ? b.byCategory[selected] || 0 : b.total))
  const trendMax = Math.max(...trendValues, 0)

  return (
    <div className="spzInsights">
      <div className="spzDonutWrap">
        <svg
          className="spzDonut"
          viewBox="0 0 140 140"
          role="img"
          aria-label={`Spending by category: ${segments.map((s) => `${s.name} ${s.pct}%`).join(', ')}`}
        >
          <g transform="rotate(-90 70 70)" fill="none" strokeWidth="16">
            <circle cx="70" cy="70" r={RADIUS} className="spzDonutTrack" />
            {segments.map((s) => (
              <circle
                key={s.name}
                cx="70"
                cy="70"
                r={RADIUS}
                stroke={s.color}
                strokeLinecap={segments.length > 1 ? 'round' : 'butt'}
                className={selected && selected !== s.name ? 'spzDonutSeg dim' : 'spzDonutSeg'}
                style={{
                  strokeDasharray: s.dash,
                  strokeDashoffset: s.offset,
                  animationDelay: `${s.delay}ms`,
                }}
              />
            ))}
          </g>
        </svg>
        <div className="spzDonutCenter" aria-live="polite">
          <small>{selectedSegment ? selectedSegment.name : 'Spent'}</small>
          <strong>
            {selectedSegment ? format(selectedSegment.value) : <CountUp value={total} format={format} />}
          </strong>
        </div>
      </div>

      <div className="spzLegend">
        {segments.map((s, i) => (
          <button
            type="button"
            key={s.name}
            className={selected === s.name ? 'spzLegendRow selected' : 'spzLegendRow'}
            aria-pressed={selected === s.name}
            onClick={() => setPicked(selected === s.name ? null : s.name)}
            style={{ animationDelay: `${160 + i * 60}ms` }}
          >
            <i className="spzLegendDot" style={{ background: s.color }} />
            <em className="spzLegendName">{s.name}</em>
            <span className="spzLegendTrack" aria-hidden="true">
              <i style={{ width: `${s.pct}%`, background: s.color, animationDelay: `${s.delay}ms` }} />
            </span>
            <em className="spzLegendPct">{s.pct}%</em>
            <b>{format(s.value)}</b>
          </button>
        ))}
      </div>

      {trend.length > 0 && (
        <div className="spzTrend">
          <div className="spzTrendHead">
            <b>{selected ? `${selected} · ${trendTitle}` : trendTitle}</b>
            <em>{selected ? 'Tap again to show all' : 'Tap a category to focus'}</em>
          </div>
          <div
            className="spzTrendBars"
            role="img"
            aria-label={`${trendTitle}: ${trend.map((b, i) => `${b.label} ${format(trendValues[i])}`).join(', ')}`}
          >
            {trend.map((b, i) => {
              const v = trendValues[i]
              const h = trendMax ? Math.max(v ? 6 : 0, (v / trendMax) * 100) : 0
              return (
                <div className="spzTrendCol" key={`${b.label}-${i}`}>
                  <span className="spzTrendTrack" aria-hidden="true">
                    <i
                      className={b.current ? 'current' : ''}
                      style={{
                        height: `${h}%`,
                        background: b.current ? selectedSegment?.color || undefined : undefined,
                        animationDelay: `${200 + i * 60}ms`,
                      }}
                    />
                  </span>
                  <em>{b.label}</em>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
