import { useEffect, useState } from 'react'
import { Bell, CalendarClock, CheckCheck, Trash2, X } from 'lucide-react'
import { SpenzaData } from '../lib/db'

type Props = {
  data: SpenzaData
  setData: React.Dispatch<React.SetStateAction<SpenzaData>>
  open: boolean
  onClose: () => void
}
type Notice = {
  id: string
  title: string
  message: string
  date: string
  kind: 'overdue' | 'due' | 'paid'
}

const today = () => new Date().toISOString().slice(0, 10)
const dayDiff = (from: string, to: string) =>
  Math.round(
    (new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86400000,
  )

export function buildNotifications(data: SpenzaData): Notice[] {
  const now = today()
  const notices: Notice[] = []
  data.bills.forEach((b) => {
    const oneTimePaid = b.recurrence === 'once' && !!b.lastPaidDate
    if (!oneTimePaid) {
      const diff = dayDiff(now, b.dueDate)
      if (diff < 0)
        notices.push({
          id: `${b.id}:overdue:${b.dueDate}`,
          title: `${b.name} is overdue`,
          message: `Due ${new Date(`${b.dueDate}T12:00:00`).toLocaleDateString()}`,
          date: b.dueDate,
          kind: 'overdue',
        })
      else if (diff <= b.reminderDays)
        notices.push({
          id: `${b.id}:due:${b.dueDate}`,
          title: diff === 0 ? `${b.name} is due today` : `${b.name} is due soon`,
          message:
            diff === 0 ? 'Payment is due today.' : `Due in ${diff} day${diff === 1 ? '' : 's'}.`,
          date: b.dueDate,
          kind: 'due',
        })
    }
    if (b.lastPaidDate && dayDiff(b.lastPaidDate, now) <= 14)
      notices.push({
        id: `${b.id}:paid:${b.lastPaidDate}`,
        title: `${b.name} paid`,
        message: `Marked paid on ${new Date(`${b.lastPaidDate}T12:00:00`).toLocaleDateString()}.`,
        date: b.lastPaidDate,
        kind: 'paid',
      })
  })
  return notices.sort((a, b) => b.date.localeCompare(a.date))
}

// Remembered across remounts (the bell lives on Home, which unmounts on other tabs),
// so switching tabs does not replay the animation.
let lastUnread: number | undefined
const TOASTED_KEY = 'spenza-toasted-notices'
const readToasted = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(TOASTED_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function NotificationBell({ data, onClick }: { data: SpenzaData; onClick: () => void }) {
  const dismissed = new Set(data.notificationDismissedIds || []),
    read = new Set(data.notificationReadIds || [])
  const unreadNotices = buildNotifications(data).filter(
    (n) => !dismissed.has(n.id) && !read.has(n.id),
  )
  const unread = unreadNotices.length
  const [ringing, setRinging] = useState(false)
  const [toast, setToast] = useState<Notice | null>(null)
  const [leaving, setLeaving] = useState(false)
  const firstUnreadId = unreadNotices.find((n) => n.kind !== 'paid')?.id

  // Ring and pop the badge when the unread count goes up.
  useEffect(() => {
    const grew = lastUnread === undefined ? unread > 0 : unread > lastUnread
    lastUnread = unread
    if (grew) setRinging(true)
  }, [unread])

  // Drop in a short reminder, once per new bill reminder, then let it leave on its own.
  useEffect(() => {
    if (!firstUnreadId) return
    const toasted = readToasted()
    if (toasted.includes(firstUnreadId)) return
    const notice = unreadNotices.find((n) => n.id === firstUnreadId)
    if (!notice) return
    const show = window.setTimeout(() => {
      // Remember it only once it is really shown, so it is never silently skipped.
      try {
        localStorage.setItem(TOASTED_KEY, JSON.stringify([...readToasted(), notice.id].slice(-50)))
      } catch {
        /* storage unavailable: show it anyway */
      }
      setLeaving(false)
      setToast(notice)
    }, 900)
    const leave = window.setTimeout(() => setLeaving(true), 5200)
    const hide = window.setTimeout(() => setToast(null), 5600)
    return () => [show, leave, hide].forEach((t) => window.clearTimeout(t))
    // unreadNotices is rebuilt each render; the id is what matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstUnreadId])

  return (
    <>
      <button
        className={`round notificationBell${ringing ? ' spzRinging' : ''}`}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        onClick={onClick}
        onAnimationEnd={(e) => {
          if (e.animationName === 'spzRing') setRinging(false)
        }}
      >
        <Bell size={18} />
        {unread > 0 && <span key={unread}>{unread > 9 ? '9+' : unread}</span>}
      </button>
      {toast && (
        <button
          type="button"
          className={`spzNoticeToast ${toast.kind}${leaving ? ' leaving' : ''}`}
          role="status"
          aria-live="polite"
          onClick={() => {
            setToast(null)
            onClick()
          }}
        >
          <i aria-hidden="true">
            <CalendarClock size={18} />
          </i>
          <b>{toast.title}</b>
          <small>{toast.message}</small>
        </button>
      )}
    </>
  )
}

export default function NotificationCenter({ data, setData, open, onClose }: Props) {
  if (!open) return null
  const dismissed = new Set(data.notificationDismissedIds || []),
    read = new Set(data.notificationReadIds || [])
  const notices = buildNotifications(data).filter((n) => !dismissed.has(n.id))
  const markRead = (id: string) =>
    setData((d) => ({
      ...d,
      notificationReadIds: Array.from(new Set([...(d.notificationReadIds || []), id])),
    }))
  const dismiss = (id: string) =>
    setData((d) => ({
      ...d,
      notificationDismissedIds: Array.from(new Set([...(d.notificationDismissedIds || []), id])),
    }))
  const readAll = () =>
    setData((d) => ({
      ...d,
      notificationReadIds: Array.from(
        new Set([...(d.notificationReadIds || []), ...notices.map((n) => n.id)]),
      ),
    }))
  const clearAll = () =>
    setData((d) => ({
      ...d,
      notificationDismissedIds: Array.from(
        new Set([...(d.notificationDismissedIds || []), ...notices.map((n) => n.id)]),
      ),
    }))
  return (
    <div className="notificationOverlay" onClick={onClose}>
      <section className="notificationPanel" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <span className="eyebrow">SPENZA</span>
            <h2>Notifications</h2>
          </div>
          <button className="close" onClick={onClose}>
            <X />
          </button>
        </header>
        {notices.length > 0 && (
          <div className="notificationTools">
            <button onClick={readAll}>
              <CheckCheck /> Mark all read
            </button>
            <button onClick={clearAll}>
              <Trash2 /> Clear all
            </button>
          </div>
        )}
        <div className="notificationList">
          {notices.map((n) => (
            <article
              key={n.id}
              className={`notificationItem ${read.has(n.id) ? 'read' : ''} ${n.kind}`}
              onClick={() => markRead(n.id)}
            >
              <div className="notificationIcon">
                <CalendarClock />
              </div>
              <div>
                <b>{n.title}</b>
                <p>{n.message}</p>
              </div>
              <button
                className="notificationDismiss"
                onClick={(e) => {
                  e.stopPropagation()
                  dismiss(n.id)
                }}
                aria-label="Clear notification"
              >
                <X />
              </button>
            </article>
          ))}
          {!notices.length && (
            <div className="notificationEmpty">
              <Bell />
              <b>You're all caught up</b>
              <span>Bill reminders and other Spenza alerts will appear here.</span>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
