import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

export type SwipeAction = {
  label: string
  icon: ReactNode
  tone: 'edit' | 'delete'
  onClick: () => void
}

type Props = {
  /** Classes for the visible row; keep the row's existing classes here. */
  className: string
  actions: SwipeAction[]
  /** Show a one-time "peek" so people discover they can swipe. */
  hint?: boolean
  children: ReactNode
}

const ACTION_WIDTH = 68
const HINT_KEY = 'spenza-swipe-hint-seen'

// Only one row is open at a time: opening a row closes the previous one.
let closeOpenRow: (() => void) | null = null

/**
 * A row that slides left to reveal its actions.
 * - Touch: swipe left to open, right (or tap the row) to close. Vertical
 *   scrolling still works because the row only claims clearly sideways drags.
 * - Mouse: a "More actions" button appears on devices with a mouse.
 * - Keyboard: tabbing to an action opens the row; tabbing away closes it.
 */
export default function SwipeRow({ className, actions, hint = false, children }: Props) {
  const maxOpen = ACTION_WIDTH * actions.length
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const gesture = useRef<{
    id: number
    x: number
    y: number
    start: number
    mode: 'pending' | 'swipe' | 'scroll'
    lastX: number
    lastT: number
    velocity: number
  } | null>(null)
  const justSwiped = useRef(false)
  const offsetRef = useRef(0)
  offsetRef.current = offset

  const close = useCallback(() => setOffset(0), [])
  const open = useCallback(() => {
    if (closeOpenRow && closeOpenRow !== close) closeOpenRow()
    closeOpenRow = close
    setOffset(-maxOpen)
  }, [close, maxOpen])
  const isOpen = offset !== 0

  // Close when tapping anywhere outside the open row.
  useEffect(() => {
    if (!isOpen || dragging) return
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [isOpen, dragging, close])

  useEffect(
    () => () => {
      if (closeOpenRow === close) closeOpenRow = null
    },
    [close],
  )

  // One-time peek on the first row, so the gesture can be discovered.
  useEffect(() => {
    if (!hint) return
    let seen = true
    try {
      seen = localStorage.getItem(HINT_KEY) === '1'
    } catch {
      /* storage unavailable: skip the hint */
    }
    if (seen || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const peek = window.setTimeout(() => setOffset(-Math.round(ACTION_WIDTH * 0.8)), 1100)
    const back = window.setTimeout(() => {
      setOffset(0)
      try {
        localStorage.setItem(HINT_KEY, '1')
      } catch {
        /* ignore */
      }
    }, 1750)
    return () => {
      window.clearTimeout(peek)
      window.clearTimeout(back)
    }
  }, [hint])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // A touch swipe is not followed by a click, so clear the "ignore next click"
    // flag whenever a new touch starts; otherwise the next real tap would be lost.
    justSwiped.current = false
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      start: offsetRef.current,
      mode: 'pending',
      lastX: e.clientX,
      lastT: e.timeStamp,
      velocity: 0,
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId || g.mode === 'scroll') return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (g.mode === 'pending') {
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
        g.mode = 'scroll'
        return
      }
      if (Math.abs(dx) < 8) return
      g.mode = 'swipe'
      setDragging(true)
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* pointer already gone: the swipe still works without capture */
      }
    }
    const dt = Math.max(1, e.timeStamp - g.lastT)
    g.velocity = (e.clientX - g.lastX) / dt
    g.lastX = e.clientX
    g.lastT = e.timeStamp
    let next = g.start + dx
    // Gentle resistance past the ends.
    if (next > 0) next = next * 0.25
    if (next < -maxOpen) next = -maxOpen + (next + maxOpen) * 0.25
    setOffset(next)
  }

  const endGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    gesture.current = null
    if (!g || g.id !== e.pointerId || g.mode !== 'swipe') return
    justSwiped.current = true
    setDragging(false)
    const current = offsetRef.current
    const flickLeft = g.velocity < -0.45
    const flickRight = g.velocity > 0.45
    if (flickLeft || (!flickRight && current < -maxOpen / 2)) open()
    else close()
  }

  const onClickCapture = (e: React.MouseEvent) => {
    // A swipe must not also count as a tap on the row.
    if (justSwiped.current) {
      justSwiped.current = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (isOpen) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  const revealed = Math.max(0, -offset)
  const progress = maxOpen ? Math.min(1, revealed / maxOpen) : 0

  return (
    <div
      ref={root}
      className={`spzSwipe${isOpen ? ' open' : ''}${dragging ? ' dragging' : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close()
      }}
    >
      <div
        className="spzSwipeActions"
        style={{ width: revealed }}
        onFocus={() => {
          if (offsetRef.current === 0) open()
        }}
      >
        {actions.map((a, i) => {
          // Each circle grows in as the row is dragged; later circles start a little later.
          const grow = Math.max(0, Math.min(1, progress * 1.25 - i * 0.2))
          return (
            <button
              type="button"
              key={a.label}
              className={`spzSwipeAction ${a.tone}`}
              aria-label={a.label}
              title={a.label}
              onClick={() => {
                close()
                a.onClick()
              }}
            >
              <span
                className="spzSwipeCircle"
                aria-hidden="true"
                style={{ transform: `scale(${grow})`, transitionDelay: dragging || !isOpen ? '0ms' : `${i * 45}ms` }}
              >
                {a.icon}
              </span>
            </button>
          )
        })}
      </div>
      <div
        className={`${className} spzSwipeFront${dragging ? ' dragging' : ''}`}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onClickCapture={onClickCapture}
      >
        {children}
        <button
          type="button"
          className="spzSwipeMore"
          aria-label={isOpen ? 'Hide actions' : 'More actions'}
          aria-expanded={isOpen}
          onClick={(e) => {
            e.stopPropagation()
            if (isOpen) close()
            else open()
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="12" cy="19" r="1.8" />
          </svg>
        </button>
      </div>
    </div>
  )
}
