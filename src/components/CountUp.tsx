import { useEffect, useRef, useState } from 'react'

type Props = {
  value: number
  format: (n: number) => string
  /** Animation length in ms. */
  duration?: number
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Shows a number that eases from its previous value to the new one.
 * Purely visual: the final frame always shows the exact `value`, and with
 * "reduce motion" on it shows the value straight away.
 */
export default function CountUp({ value, format, duration = 800 }: Props) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0))
  const shownRef = useRef(shown)
  const frame = useRef<number>()

  useEffect(() => {
    const from = shownRef.current
    const finish = () => {
      if (frame.current) cancelAnimationFrame(frame.current)
      shownRef.current = value
      setShown(value)
    }
    if (
      from === value ||
      prefersReducedMotion() ||
      typeof requestAnimationFrame !== 'function' ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      finish()
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - p, 3)
      const next = p === 1 ? value : from + (value - from) * eased
      shownRef.current = next
      setShown(next)
      if (p < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
    // Safety net: if the browser pauses animation frames (app in background),
    // still land on the exact value shortly after the animation should end.
    const fallback = window.setTimeout(finish, duration + 150)
    return () => {
      window.clearTimeout(fallback)
      if (frame.current) cancelAnimationFrame(frame.current)
    }
  }, [value, duration])

  // Plain text, no wrapper element: existing CSS styles the parent <strong>,
  // and some of it targets any <span> inside these cards as a small label.
  return <>{format(shown)}</>
}
