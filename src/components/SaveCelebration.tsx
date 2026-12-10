import { useEffect, useRef, useState } from 'react'

export type Celebration = {
  /** Changes on every save so a second save restarts the animation. */
  id: number
  title: string
  detail: string
  /** Show "Add another" and "Done" and wait for a choice (new transactions only). */
  choices?: boolean
}

type Props = Celebration & {
  onDone: () => void
  onAddAnother?: () => void
}

const SPARK_COLORS = ['#18dfb1', '#ffb547', '#7c4de0', '#2f6fe0', '#ff7a85']
const SPARKS = Array.from({ length: 10 }, (_, i) => ({
  angle: i * 36,
  color: SPARK_COLORS[i % SPARK_COLORS.length],
}))

/**
 * A short "saved" moment shown after a transaction is stored.
 * It ignores taps (pointer-events: none) and removes itself, so it never
 * stands between the user and their next action.
 */
export default function SaveCelebration({ title, detail, onDone, choices, onAddAnother }: Props) {
  const [leaving, setLeaving] = useState(false)
  // Keep the latest callback without restarting the timers on every parent render.
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  useEffect(() => {
    // With choices, the card stays so the person can pick, but it still goes on its own
    // after a while so it never lingers forever.
    const leaveAfter = choices ? 7000 : 1250
    const leave = window.setTimeout(() => setLeaving(true), leaveAfter)
    const done = window.setTimeout(() => onDoneRef.current(), leaveAfter + 270)
    return () => {
      window.clearTimeout(leave)
      window.clearTimeout(done)
    }
  }, [choices])

  return (
    <div
      className={`${leaving ? 'spzCelebrate leaving' : 'spzCelebrate'}${choices ? ' choices' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="spzCelebrateCard">
        <div className="spzBurst" aria-hidden="true">
          {SPARKS.map((s) => (
            <span key={s.angle} className="spzBurstSpark" style={{ transform: `rotate(${s.angle}deg)` }}>
              <i style={{ background: s.color }} />
            </span>
          ))}
          <span className="spzCheck">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </div>
        <b>{title}</b>
        <span>{detail}</span>
        {choices && (
          <div className="spzCelebrateActions">
            {onAddAnother && (
              <button type="button" className="spzCelebrateAgain" onClick={onAddAnother}>
                Add another
              </button>
            )}
            <button type="button" className="spzCelebrateDone" onClick={() => onDoneRef.current()}>
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
