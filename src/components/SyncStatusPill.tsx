import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, RefreshCw } from 'lucide-react'
import { GlobalSyncState, syncManager } from '../lib/syncManager'

type Shown = { kind: 'error' | 'uploading' | 'done'; text: string }

/**
 * Sync status, kept quiet on purpose:
 * - Routine background checks show nothing.
 * - When your own changes are being uploaded, a small "Syncing…" pill appears,
 *   then briefly turns into "All synced".
 * - Errors are always shown.
 */
export default function SyncStatusPill() {
  const [shown, setShown] = useState<Shown | null>(null)
  const [leaving, setLeaving] = useState(false)
  const hideTimer = useRef<number | undefined>(undefined)
  const uploading = useRef(false)
  useEffect(() => {
    const clearHideTimer = () => {
      if (hideTimer.current !== undefined) {
        window.clearTimeout(hideTimer.current)
        hideTimer.current = undefined
      }
    }
    const scheduleHide = (ms: number) => {
      clearHideTimer()
      hideTimer.current = window.setTimeout(() => {
        setLeaving(true)
        hideTimer.current = window.setTimeout(() => {
          setShown(null)
          setLeaving(false)
          hideTimer.current = undefined
        }, 260)
      }, ms)
    }
    const unsubscribe = syncManager.subscribe((next: GlobalSyncState) => {
      if (next.status === 'error') {
        uploading.current = false
        clearHideTimer()
        setLeaving(false)
        setShown({ kind: 'error', text: next.error || 'Sync failed' })
        scheduleHide(5000)
        return
      }
      if (next.status === 'syncing' && next.progress?.phase === 'uploading') {
        uploading.current = true
        clearHideTimer()
        setLeaving(false)
        const left = next.progress.remaining
        setShown({
          kind: 'uploading',
          text: left && left > 1 ? `Syncing ${left} changes…` : 'Syncing…',
        })
        return
      }
      if (next.status === 'syncing') return
      if (next.status === 'synced' && uploading.current) {
        uploading.current = false
        clearHideTimer()
        setLeaving(false)
        setShown({ kind: 'done', text: 'All synced' })
        scheduleHide(1600)
        return
      }
      // Anything else (idle, signed out, cancelled): quietly hide.
      uploading.current = false
      clearHideTimer()
      setShown(null)
      setLeaving(false)
    })
    return () => {
      clearHideTimer()
      unsubscribe()
    }
  }, [])
  if (!shown) return null
  const cls = shown.kind === 'error' ? 'error' : shown.kind === 'done' ? 'success' : ''
  return (
    <div
      className={`globalSyncPill spzSyncPill ${cls}${leaving ? ' leaving' : ''}`}
      role={shown.kind === 'error' ? 'alert' : 'status'}
      aria-live={shown.kind === 'error' ? 'assertive' : 'polite'}
    >
      {shown.kind === 'error' ? (
        <AlertCircle size={16} />
      ) : shown.kind === 'done' ? (
        <Check size={16} className="spzSyncTick" />
      ) : (
        <RefreshCw size={15} className="spin" />
      )}
      <span>{shown.text}</span>
    </div>
  )
}
