import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  ScanLine,
  Bell,
  CalendarClock,
  Search,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Home,
  Pencil,
  Plus,
  Settings,
  Trash2,
  WalletCards,
  X,
  CalendarDays,
  CalendarRange,
} from 'lucide-react'
import ReceiptScanner from './components/ReceiptScanner'
import HomeSmartInsight from './components/HomeSmartInsight'
import NotePhotoPicker from './components/NotePhotoPicker'
import BackupManager from './components/BackupManager'
import ThemeControl from './components/ThemeControl'
import BillsManager from './components/BillsManager'
import SecuritySettings from './components/SecuritySettings'
import CloudSyncSettings from './components/CloudSyncSettings'
import PwaUpdateSettings from './components/PwaUpdateSettings'
import FamilyManager from './components/FamilyManager'
import AppLockGate from './components/AppLockGate'
import NotificationCenter, { NotificationBell } from './components/NotificationCenter'
import TransactionCalendar from './components/TransactionCalendar'
import BudgetPlanner from './components/BudgetPlanner'
import FloatingSpenzaChat, { type ChatTransactionDraft } from './components/FloatingSpenzaChat'
import TransactionCategoryPicker from './components/TransactionCategoryPicker'
import CountUp from './components/CountUp'
import SwipeRow from './components/SwipeRow'
import SaveCelebration, { type Celebration } from './components/SaveCelebration'
import InsightsSpendingChart, {
  type SpendingCategory,
  type SpendingTrendBucket,
} from './components/InsightsSpendingChart'
import {
  Bill,
  Currency,
  defaultData,
  loadData,
  saveData,
  SpenzaData,
  Transaction,
  TransactionType,
  uid,
  Wallet,
} from './lib/db'
import { localRepository } from './lib/repository'
import { isPayable, nextDueDate } from './lib/billSchedule'
import { deterministicUuid, localDateString } from './lib/localDate'
import { syncManager } from './lib/syncManager'

const money = (n: number, c: Currency | 'USD' = 'USD') =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: c,
    maximumFractionDigits: c === 'LBP' ? 0 : 2,
  }).format(n)
const today = () => new Date().toISOString().slice(0, 10)
type Dialog = {
  title: string
  message: string
  kind?: 'danger' | 'info'
  confirmLabel?: string
  onConfirm?: () => void
}
type WalletForm = {
  id?: string
  name: string
  currency: Currency
  openingBalance: string
  originalCurrency?: Currency
}
type ReceiptSource = { amount: number; currency?: Currency }
type InsightPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly'
// Calendar-date helpers for Insights. Weeks start on Monday.
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const atNoon = (iso: string) => new Date(`${iso}T12:00:00`)
const daysInMonth = (year: number, month0: number) => new Date(year, month0 + 1, 0).getDate()
function shiftDateBy(iso: string, period: InsightPeriod, direction: number): string {
  const d = atNoon(iso)
  const day = d.getDate()
  if (period === 'daily') d.setDate(day + direction)
  else if (period === 'weekly') d.setDate(day + 7 * direction)
  else if (period === 'monthly') {
    d.setDate(1)
    d.setMonth(d.getMonth() + direction)
    d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth())))
  } else {
    const month = d.getMonth()
    d.setDate(1)
    d.setFullYear(d.getFullYear() + direction)
    d.setMonth(month)
    d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth())))
  }
  return ymd(d)
}
function periodBounds(period: InsightPeriod, iso: string): { start: string; end: string } {
  const d = atNoon(iso)
  if (period === 'daily') return { start: iso, end: iso }
  if (period === 'weekly') {
    const start = new Date(d)
    start.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    const end = new Date(start)
    end.setDate(start.getDate() + 6)
    return { start: ymd(start), end: ymd(end) }
  }
  if (period === 'monthly') {
    const y = d.getFullYear(), m = d.getMonth()
    const mm = String(m + 1).padStart(2, '0')
    return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(daysInMonth(y, m)).padStart(2, '0')}` }
  }
  const y = d.getFullYear()
  return { start: `${y}-01-01`, end: `${y}-12-31` }
}
type HomePeriod = InsightPeriod | 'custom'
const palette = ['#22d3ae', '#7650ea', '#2d94ee', '#17a9a5', '#a150e3']

export default function App() {
  const [data, setData] = useState<SpenzaData>(defaultData)
  const [ready, setReady] = useState(false)
  const [tab, setTab] = useState('Home')
  const [activityWalletId, setActivityWalletId] = useState<string | null>(null)
  const [activityTypeFilter, setActivityTypeFilter] = useState<'all' | TransactionType>(() => {
    const v = localStorage.getItem('spenza-activity-type') as ('all' | TransactionType) | null
    return v && ['all', 'income', 'expense', 'transfer'].includes(v) ? v : 'all'
  })
  const [activityPeriod, setActivityPeriod] = useState<HomePeriod>(() => {
    const v = localStorage.getItem('spenza-activity-period') as HomePeriod | null
    return v && ['daily', 'monthly', 'yearly', 'custom'].includes(v) ? v : 'daily'
  })
  const [activityDate, setActivityDate] = useState(
    () => localStorage.getItem('spenza-activity-date') || today(),
  )
  const [insightWalletId, setInsightWalletId] = useState(
    () => localStorage.getItem('spenza-insight-wallet-id') || '',
  )
  const [insightCategory, setInsightCategory] = useState(
    () => localStorage.getItem('spenza-insight-category') || 'all',
  )
  const [insightPeriod, setInsightPeriod] = useState<InsightPeriod>(() => {
    const v = localStorage.getItem('spenza-insight-period') as InsightPeriod | null
    return v === 'weekly' || v === 'monthly' || v === 'yearly' ? v : 'daily'
  })
  const [insightDate, setInsightDate] = useState(
    () => localStorage.getItem('spenza-insight-date') || today(),
  )
  const [homeWalletId, setHomeWalletId] = useState(
    () => localStorage.getItem('spenza-home-wallet-id') || '',
  )
  const [homePeriod, setHomePeriod] = useState<HomePeriod>(() => {
    const v = localStorage.getItem('spenza-home-period')
    return v === 'todate' || v === 'yearly'
      ? 'daily'
      : v && ['daily', 'monthly', 'custom'].includes(v)
        ? (v as HomePeriod)
        : 'daily'
  })
  const [homeDate, setHomeDate] = useState(
    () => localStorage.getItem('spenza-home-date') || today(),
  )
  const [rateInput, setRateInput] = useState(String(defaultData.usdToLbpRate || 89500))
  const [open, setOpen] = useState(false)
  const [celebration, setCelebration] = useState<Celebration | null>(null)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [dialogBusy, setDialogBusy] = useState(false)
  const [walletForm, setWalletForm] = useState<WalletForm | null>(null)
  const [receiptSource, setReceiptSource] = useState<ReceiptSource | null>(null)
  const [type, setType] = useState<TransactionType>('expense')
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('Food')
  const [walletId, setWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [noteImages, setNoteImages] = useState<string[]>([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [homeCalendarOpen, setHomeCalendarOpen] = useState(false)
  const [activityCalendarOpen, setActivityCalendarOpen] = useState(false)
  const [insightCalendarOpen, setInsightCalendarOpen] = useState(false)
  const [collapsedActivityGroups, setCollapsedActivityGroups] = useState<Set<string>>(
    () => new Set(),
  )
  const [homeRecentLimit, setHomeRecentLimit] = useState<number>(12)
  const [activitySearch, setActivitySearch] = useState('')
  const [activityAccountFilter, setActivityAccountFilter] = useState(
    () => localStorage.getItem('spenza-activity-account') || 'all',
  )
  const [activityCategoryFilter, setActivityCategoryFilter] = useState(
    () => localStorage.getItem('spenza-activity-category') || 'all',
  )
  useEffect(() => {
    loadData()
      .then((d) => {
        setData(d)
        setRateInput(String(d.usdToLbpRate || 89500))
        setReady(true)
      })
      .catch(() => setReady(true))
  }, [])
  useEffect(() => {
    if (ready) saveData(data)
  }, [data, ready])
  useEffect(() => {
    if (!ready || !data.sync.pendingChanges.length) return
    const timer = window.setTimeout(() => {
      void syncManager.run().then((result) => {
        if (result.status === 'synced' && result.data) setData(result.data)
      })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [ready, data.sync.pendingChanges])
  useEffect(() => {
    if (!ready) return
    const sync = () => {
      if (document.visibilityState === 'hidden') return
      void syncManager.run().then((result) => {
        if (result.status === 'synced' && result.data) setData(result.data)
      })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync()
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', onVisibility)
    const timer = window.setInterval(sync, 15000)
    sync()
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(timer)
    }
  }, [ready])
  useEffect(() => {
    if (!ready) return
    if (
      insightWalletId !== 'all' &&
      insightWalletId &&
      !data.wallets.some((w) => w.id === insightWalletId)
    )
      setInsightWalletId(data.wallets[0]?.id || 'all')
    if (!insightWalletId && data.wallets[0]) setInsightWalletId(data.wallets[0].id)
  }, [data.wallets, insightWalletId, ready])
  useEffect(() => {
    if (!ready) return
    if (!homeWalletId && data.wallets[0]) {
      setHomeWalletId(data.wallets[0].id)
      return
    }
    if (homeWalletId && !data.wallets.some((w) => w.id === homeWalletId)) {
      const fallback = data.wallets[0]?.id || ''
      setHomeWalletId(fallback)
      if (fallback) localStorage.setItem('spenza-home-wallet-id', fallback)
      else localStorage.removeItem('spenza-home-wallet-id')
    }
  }, [data.wallets, homeWalletId, ready])
  useEffect(() => {
    if (homeWalletId) localStorage.setItem('spenza-home-wallet-id', homeWalletId)
    else localStorage.removeItem('spenza-home-wallet-id')
  }, [homeWalletId])
  useEffect(() => {
    localStorage.setItem('spenza-home-period', homePeriod)
    localStorage.setItem('spenza-home-date', homeDate)
  }, [homePeriod, homeDate])
  useEffect(() => {
    localStorage.setItem('spenza-activity-period', activityPeriod)
    localStorage.setItem('spenza-activity-date', activityDate)
  }, [activityPeriod, activityDate])
  useEffect(() => {
    localStorage.setItem('spenza-insight-period', insightPeriod)
    localStorage.setItem('spenza-insight-date', insightDate)
  }, [insightPeriod, insightDate])
  useEffect(() => {
    localStorage.setItem('spenza-activity-type', activityTypeFilter)
  }, [activityTypeFilter])
  useEffect(() => {
    localStorage.setItem('spenza-activity-account', activityAccountFilter)
  }, [activityAccountFilter])
  useEffect(() => {
    localStorage.setItem('spenza-activity-category', activityCategoryFilter)
  }, [activityCategoryFilter])
  useEffect(() => {
    if (insightWalletId) localStorage.setItem('spenza-insight-wallet-id', insightWalletId)
    else localStorage.removeItem('spenza-insight-wallet-id')
  }, [insightWalletId])
  useEffect(() => {
    localStorage.setItem('spenza-insight-category', insightCategory)
  }, [insightCategory])
  useEffect(() => {
    const spenzaInfiniteScroll = () => {
      if (window.innerHeight + window.scrollY < document.documentElement.scrollHeight - 420) return
      if (tab === 'Home') setHomeRecentLimit((v) => v + 12)
    }
    window.addEventListener('scroll', spenzaInfiniteScroll, { passive: true })
    return () => window.removeEventListener('scroll', spenzaInfiniteScroll)
  }, [tab])
  const defaultWalletId = localStorage.getItem('spenza-default-wallet-id') || ''
  const setDefaultWalletId = (id: string) => {
    if (id) localStorage.setItem('spenza-default-wallet-id', id)
    else localStorage.removeItem('spenza-default-wallet-id')
    if (id) {
      setHomeWalletId(id)
      setInsightWalletId(id)
    }
  }
  const rate = data.usdToLbpRate || 89500
  const convert = (value: number, from: Currency, to: Currency) =>
    from === to ? value : from === 'USD' ? value * rate : value / rate
  const normalize = (value: number, currency: Currency) =>
    currency === 'LBP' ? Math.round(value) : Math.round(value * 100) / 100
  const pairRate = (from: Currency, to: Currency) =>
    from === to ? 1 : from === 'USD' ? rate : 1 / rate
  const walletBalance = (id: string) => {
    const w = data.wallets.find((x) => x.id === id)
    if (!w) return 0
    return data.transactions.reduce((b, t) => {
      if (t.type === 'income' && t.walletId === id) return b + t.amount
      if (t.type === 'expense' && t.walletId === id) return b - t.amount
      if (t.type === 'transfer') {
        if (t.walletId === id) return b - t.amount
        if (t.toWalletId === id) return b + (t.exchangeRate ? t.amount * t.exchangeRate : t.amount)
      }
      return b
    }, w.openingBalance)
  }
  const walletUsed = (id: string) =>
    data.transactions.some((t) => t.walletId === id || t.toWalletId === id)
  const resetForm = () => {
    const defaultWallet =
      data.wallets.find((w) => w.id === localStorage.getItem('spenza-default-wallet-id')) ||
      data.wallets.find((w) => w.id === homeWalletId) ||
      data.wallets[0]
    setEditing(null)
    setType('expense')
    setTitle('')
    setAmount('')
    const storedLastCategory = localStorage.getItem('spenza-last-transaction-category') || ''
    const mostRecentTransactionCategory = [...data.transactions]
      .filter((transaction) => transaction.type !== 'transfer' && data.categories.includes(transaction.category))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0]?.category || ''
    const lastCategory =
      data.categories.find((item) => item === storedLastCategory) ||
      data.categories.find((item) => item === mostRecentTransactionCategory) ||
      data.categories[0] ||
      'Other'
    setCategory(lastCategory)
    if (lastCategory) localStorage.setItem('spenza-last-transaction-category', lastCategory)
    setWalletId(defaultWallet?.id || '')
    setToWalletId(
      data.wallets.find((w) => w.id !== defaultWallet?.id)?.id || defaultWallet?.id || '',
    )
    setDate(today())
    setNote('')
    setNoteImages([])
    setReceiptSource(null)
  }
  const selectCategory = (value: string) => {
    setCategory(value)
    if (value.trim()) localStorage.setItem('spenza-last-transaction-category', value)
  }
  const showAdd = () => {
    resetForm()
    setOpen(true)
  }
  const applyChatTransaction = (draft: ChatTransactionDraft) => {
    const preferredWallet = defaultWalletId
      ? data.wallets.find((w) => w.id === defaultWalletId && w.currency === draft.currency) ||
        data.wallets.find((w) => w.currency === draft.currency) ||
        data.wallets.find((w) => w.id === defaultWalletId) ||
        data.wallets[0]
      : data.wallets.find((w) => w.id === homeWalletId) || data.wallets[0]
    if (!preferredWallet) {
      setDialog({ title: 'Create a wallet first', message: 'Add at least one wallet before saving a transaction.', kind: 'info' })
      return false
    }
    setEditing(null)
    setType(draft.type)
    setWalletId(preferredWallet.id)
    setToWalletId(data.wallets.find((w) => w.id !== preferredWallet.id)?.id || preferredWallet.id)
    setReceiptSource({ amount: draft.amount, currency: draft.currency })
    applyReceiptAmount({ amount: draft.amount, currency: draft.currency }, preferredWallet.id)
    setTitle(draft.title)
    setCategory(data.categories.find((item) => item.toLowerCase() === draft.category.toLowerCase()) || data.categories.find((item) => item.toLowerCase() === 'other') || data.categories[0] || 'Other')
    setDate(draft.date || today())
    setNote(draft.note || '')
    setNoteImages([])
    setOpen(true)
    return true
  }
  const edit = (t: Transaction) => {
    setEditing(t.id)
    setType(t.type)
    setTitle(t.title)
    setAmount(String(t.amount))
    setCategory(t.category)
    setWalletId(t.walletId)
    setToWalletId(t.toWalletId || '')
    setDate(t.date)
    setNote(t.note || '')
    setNoteImages(t.noteImages || [])
    setReceiptSource(null)
    setOpen(true)
  }
  const applyReceiptAmount = (source: ReceiptSource, targetWalletId: string) => {
    const wallet = data.wallets.find((w) => w.id === targetWalletId)
    if (!wallet || !source.currency) {
      setAmount(String(source.amount))
      return
    }
    const converted = convert(source.amount, source.currency, wallet.currency)
    setAmount(wallet.currency === 'LBP' ? String(Math.round(converted)) : converted.toFixed(2))
  }
  useEffect(() => {
    if (receiptSource) applyReceiptAmount(receiptSource, walletId)
  }, [walletId, data.usdToLbpRate])
  const handleReceipt = (result: {
    amount: number
    currency: Currency
    merchant: string
    date: string
    category: string
    description: string
  }) => {
    setType('expense')
    const source = { amount: result.amount, currency: result.currency }
    setReceiptSource(source)
    applyReceiptAmount(source, walletId)
    setTitle(result.merchant.trim())
    const matchedCategory =
      data.categories.find((item) => item.toLowerCase() === result.category.toLowerCase()) ||
      data.categories.find((item) => item.toLowerCase() === 'other') ||
      data.categories[0] ||
      'Other'
    setCategory(matchedCategory)
    if (result.date) setDate(result.date)
    setNote(
      result.description.trim() ||
        (result.merchant.trim()
          ? `Receipt · ${result.merchant.trim()} · ${result.currency}`
          : `Receipt scanned in ${result.currency}`),
    )
  }
  const transferRate = () => {
    const from = data.wallets.find((w) => w.id === walletId)
    const to = data.wallets.find((w) => w.id === toWalletId)
    if (!from || !to) return 1
    return pairRate(from.currency, to.currency)
  }
  const addCategory = (raw?: string) => {
    const name = raw?.trim()
    if (!name) return
    const existing = data.categories.find((c) => c.toLowerCase() === name.toLowerCase())
    if (existing) {
      setCategory(existing)
      return
    }
    setData((d) => ({ ...d, categories: [...d.categories, name] }))
    setCategory(name)
  }
  const editCategory = (oldValue: string, newValue: string) => {
    const oldName = oldValue.trim()
    const nextName = newValue.trim()
    if (!oldName || !nextName || oldName === nextName) return
    const isParent = !oldName.includes(' > ')
    const rename = (value: string) =>
      value === oldName
        ? nextName
        : isParent && value.startsWith(oldName + ' > ')
          ? nextName + value.slice(oldName.length)
          : value
    setData((d) => ({
      ...d,
      categories: d.categories
        .map(rename)
        .filter((c, i, a) => a.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i),
      transactions: d.transactions.map((t) => {
        const changed = rename(t.category)
        return changed !== t.category
          ? { ...t, category: changed, updatedAt: new Date().toISOString() }
          : t
      }),
      bills: d.bills.map((b) => {
        const changed = rename(b.category)
        return changed !== b.category
          ? { ...b, category: changed, updatedAt: new Date().toISOString() }
          : b
      }),
    }))
    setCategory((c) => rename(c))
  }
  const deleteCategory = (value: string) => {
    const target = value.trim()
    if (!target) return
    const isParent = !target.includes(' > ')
    const matches = (item: string) =>
      item === target || (isParent && item.startsWith(target + ' > '))
    const remaining = data.categories.filter((c) => !matches(c))
    setData((d) => ({ ...d, categories: d.categories.filter((c) => !matches(c)) }))
    setCategory((current) => (matches(current) ? remaining[0] || 'Other' : current))
  }
  const submit = async () => {
    const n = Number(amount)
    if (!n || n <= 0) return
    if (!walletId) {
      setDialog({
        title: 'Create a wallet first',
        message: 'Add at least one wallet before saving a transaction.',
        kind: 'info',
      })
      return
    }
    if (type === 'transfer' && !toWalletId) {
      setDialog({
        title: 'Choose a destination wallet',
        message: 'Transfers need both a source wallet and a destination wallet.',
        kind: 'info',
      })
      return
    }
    if (type === 'transfer' && walletId === toWalletId) {
      setDialog({
        title: 'Choose a different account',
        message: 'The source and destination accounts must be different for a transfer.',
        kind: 'info',
      })
      return
    }
    const now = new Date().toISOString()
    const old = data.transactions.find((t) => t.id === editing)
    const displayTitle = title.trim() || (type === 'expense' ? category : 'Transaction')
    const tx: Transaction = {
      id: editing || uid(),
      type,
      title: displayTitle,
      category: type === 'transfer' ? 'Transfer' : category,
      amount: n,
      walletId,
      toWalletId: type === 'transfer' ? toWalletId : undefined,
      exchangeRate: type === 'transfer' ? transferRate() : undefined,
      date,
      note: note.trim() || undefined,
      noteImages: noteImages.length ? noteImages : undefined,
      createdAt: old?.createdAt || now,
      updatedAt: now,
    }
    const next = await localRepository.upsertTransaction(tx)
    if (type !== 'transfer' && data.categories.includes(category)) {
      localStorage.setItem('spenza-last-transaction-category', category)
    }
    setData(next)
    setOpen(false)
    resetForm()
    const savedCurrency = data.wallets.find((w) => w.id === tx.walletId)?.currency || 'USD'
    const sign = tx.type === 'expense' ? '−' : tx.type === 'income' ? '+' : ''
    const kindLabel = tx.type === 'expense' ? 'Expense' : tx.type === 'income' ? 'Income' : 'Transfer'
    setCelebration({
      id: Date.now(),
      title: editing ? 'Changes saved' : `${kindLabel} saved`,
      detail: `${sign}${money(tx.amount, savedCurrency)} · ${tx.type === 'transfer' ? 'Transfer' : tx.title}`,
      choices: !editing,
    })
  }
  const remove = (id: string) => {
    const tx = data.transactions.find((t) => t.id === id)
    setDialog({
      title: 'Delete transaction?',
      message: `${tx?.title || 'This transaction'} will be permanently removed from your activity and balances.`,
      kind: 'danger',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        const next = await localRepository.deleteTransaction(id)
        setData(next)
      },
    })
  }
  const addWallet = () =>
    setWalletForm({ name: '', currency: 'USD', openingBalance: '0', originalCurrency: 'USD' })
  const editWallet = (w: Wallet) =>
    setWalletForm({
      id: w.id,
      name: w.name,
      currency: w.currency,
      openingBalance: String(w.openingBalance),
      originalCurrency: w.currency,
    })
  const changeWalletCurrency = (next: Currency) => {
    if (!walletForm || walletForm.currency === next) return
    const current = walletForm.currency
    const opening = Number(walletForm.openingBalance)
    setWalletForm({
      ...walletForm,
      currency: next,
      openingBalance: Number.isNaN(opening)
        ? walletForm.openingBalance
        : String(normalize(convert(opening, current, next), next)),
    })
  }
  const saveWallet = async () => {
    if (!walletForm) return
    const name = walletForm.name.trim()
    const opening = Number(walletForm.openingBalance)
    if (!name || Number.isNaN(opening)) return
    if (walletForm.id) {
      const existing = data.wallets.find((w) => w.id === walletForm.id)
      if (!existing) return
      const newCurrency = walletForm.currency
      const oldCurrency = existing.currency
      const now = new Date().toISOString()
      const currencyFor = (id?: string) => {
        if (!id) return undefined
        if (id === existing.id) return newCurrency
        return data.wallets.find((w) => w.id === id)?.currency
      }
      const transactions = data.transactions
        .filter((t) => t.walletId === existing.id || t.toWalletId === existing.id)
        .map((t) => {
          if (t.type !== 'transfer') {
            return {
              ...t,
              amount: normalize(convert(t.amount, oldCurrency, newCurrency), newCurrency),
              updatedAt: now,
            }
          }
          const sourceBefore =
            t.walletId === existing.id ? oldCurrency : currencyFor(t.walletId) || oldCurrency
          const sourceAfter = t.walletId === existing.id ? newCurrency : sourceBefore
          const destinationAfter =
            t.toWalletId === existing.id ? newCurrency : currencyFor(t.toWalletId) || sourceAfter
          const convertedAmount =
            t.walletId === existing.id
              ? normalize(convert(t.amount, oldCurrency, newCurrency), newCurrency)
              : t.amount
          return {
            ...t,
            amount: convertedAmount,
            exchangeRate: pairRate(sourceAfter, destinationAfter),
            updatedAt: now,
          }
        })
      const wallet: Wallet = {
        ...existing,
        name,
        currency: newCurrency,
        openingBalance: opening,
        updatedAt: now,
      }
      const next = await localRepository.upsertWalletAndTransactions(wallet, transactions)
      setData(next)
    } else {
      const id = uid()
      const wallet: Wallet = { id, name, currency: walletForm.currency, openingBalance: opening }
      const next = await localRepository.upsertWallet(wallet)
      setData(next)
      if (!walletId) setWalletId(id)
    }
    setWalletForm(null)
  }
  const deleteWallet = (id: string) => {
    const wallet = data.wallets.find((w) => w.id === id)
    if (!wallet) return
    const transactionCount = data.transactions.filter(
      (t) => t.walletId === id || t.toWalletId === id,
    ).length
    const billCount = data.bills.filter((b) => b.walletId === id).length
    const detail = [
      transactionCount ? `${transactionCount} transaction${transactionCount === 1 ? '' : 's'}` : '',
      billCount ? `${billCount} bill${billCount === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' and ')
    setDialog({
      title: 'Delete account?',
      message: `${wallet.name} will be permanently deleted${detail ? ` together with ${detail}` : ''}.`,
      kind: 'danger',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        const next = await localRepository.deleteWallet(id)
        if (localStorage.getItem('spenza-default-wallet-id') === id)
          localStorage.removeItem('spenza-default-wallet-id')
        setData(next)
      },
    })
  }
  const resetAll = () =>
    setDialog({
      title: 'Reset Spenza?',
      message:
        'All local wallets and transactions will be permanently cleared. This cannot be undone.',
      kind: 'danger',
      confirmLabel: 'Reset data',
      onConfirm: () => {
        setData(defaultData)
        setRateInput(String(defaultData.usdToLbpRate || 89500))
      },
    })
  const confirmDialog = async () => {
    const action = dialog?.onConfirm
    if (!action || dialogBusy) return
    setDialogBusy(true)
    try {
      await action()
      setDialog((current) => (current?.onConfirm === action ? null : current))
    } finally {
      setDialogBusy(false)
    }
  }
  const commitRate = () => {
    const n = Number(rateInput)
    if (n > 0) {
      localStorage.setItem('spenza-usd-to-lbp-rate', String(n))
      setData((d) => ({ ...d, usdToLbpRate: n }))
      setRateInput(String(n))
    } else setRateInput(String(rate))
  }
  const openWalletActivity = (id: string) => {
    setHomeWalletId(id)
    setHomeRecentLimit(12)
    setTab('Home')
  }
  const openAllActivity = () => {
    setTab('Home')
  }
  const insightBounds = periodBounds(insightPeriod, insightDate)
  const inInsightPeriod = (txDate: string) =>
    txDate >= insightBounds.start && txDate <= insightBounds.end
  const shiftInsightPeriod = (direction: number) =>
    setInsightDate(shiftDateBy(insightDate, insightPeriod, direction))
  const inActivityPeriod = (txDate: string) =>
    activityPeriod === 'daily' || activityPeriod === 'custom' ? txDate === activityDate : true
  // Called as a plain function (not <TxRow />) so rows keep their identity between renders;
  // otherwise every app update would rebuild every row and reset swipe state.
  // A stable colour per category, so the same category always looks the same.
  const categoryColor = (name: string) => {
    const palette = ['#e8891c', '#2f6fe0', '#d9434e', '#7c4de0', '#14a37f', '#d6409f', '#8a6d3b', '#4a90a4']
    if (/^salary|income/i.test(name)) return '#0a7d5f'
    let hash = 0
    for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
    return palette[hash % palette.length]
  }
  const renderTxRow = (t: Transaction, recent = false, hint = false) => {
    const w = data.wallets.find((x) => x.id === t.walletId)
    const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '-' : '−'
    const photos = t.noteImages?.length || 0
    const description =
      t.title && t.title !== t.category && t.title !== 'Transaction' ? t.title : ''
    return (
      <SwipeRow
        key={t.id}
        className={`tx ${t.type}`}
        hint={hint}
        actions={[
          { label: 'Edit', tone: 'edit', icon: <Pencil />, onClick: () => edit(t) },
          { label: 'Delete', tone: 'delete', icon: <Trash2 />, onClick: () => remove(t.id) },
        ]}
      >
        {recent ? (
          <div
            className="txIcon txLetter"
            style={{ ['--c' as string]: categoryColor(t.category) }}
            aria-hidden="true"
          >
            {(t.category || t.title || '?').charAt(0).toUpperCase()}
          </div>
        ) : (
          <div className={`txIcon ${t.type}`}>
            {t.type === 'income' ? (
              <ArrowDownLeft />
            ) : t.type === 'transfer' ? (
              <ArrowLeftRight />
            ) : (
              <ArrowUpRight />
            )}
          </div>
        )}
        <div className="txMain">
          <b>{recent ? description || t.category : t.title}</b>
          <span>
            {recent ? (
              `${t.type === 'transfer' ? 'Transfer' : t.category} · ${w?.name || 'No wallet'}`
            ) : (
              <>
                {t.note ? `${t.note} · ` : ''}
                {w?.name || 'No wallet'}
                {photos ? ` · 📷 ${photos}` : ''}
              </>
            )}
          </span>
        </div>
        <div className="txAmount">
          <strong className={t.type === 'income' ? 'positive' : ''}>
            {sign}
            {money(t.amount, w?.currency || 'USD')}
          </strong>
          <small>
            {recent && t.createdAt && t.date === localDateString()
              ? new Date(t.createdAt).toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })
              : t.date}
          </small>
        </div>
      </SwipeRow>
    )
  }
  const selectedWallet = data.wallets.find((w) => w.id === walletId)
  const activityWallet = activityWalletId
    ? data.wallets.find((w) => w.id === activityWalletId)
    : undefined
  const newestTransactionFirst = (a: Transaction, b: Transaction) =>
    b.date.localeCompare(a.date) ||
    String(b.createdAt || b.updatedAt || '').localeCompare(String(a.createdAt || a.updatedAt || ''))
  const activitySearchNormalized = activitySearch.trim().toLowerCase()
  const activityTransactions = (
    activityWalletId
      ? data.transactions.filter(
          (t) => t.walletId === activityWalletId || t.toWalletId === activityWalletId,
        )
      : data.transactions
  )
    .filter((t) => {
      const wallet = data.wallets.find((w) => w.id === t.walletId)
      const toWallet = data.wallets.find((w) => w.id === t.toWalletId)
      const matchesSearch =
        !activitySearchNormalized ||
        [t.title, t.category, t.note, wallet?.name, toWallet?.name, String(t.amount)].some((v) =>
          String(v || '')
            .toLowerCase()
            .includes(activitySearchNormalized),
        )
      const matchesAccount =
        activityAccountFilter === 'all' ||
        t.walletId === activityAccountFilter ||
        t.toWalletId === activityAccountFilter
      const matchesCategory =
        activityCategoryFilter === 'all' || t.category === activityCategoryFilter
      return (
        (activityTypeFilter === 'all' || t.type === activityTypeFilter) &&
        inActivityPeriod(t.date) &&
        matchesAccount &&
        matchesCategory &&
        matchesSearch
      )
    })
    .slice()
    .sort(newestTransactionFirst)
  const activityDisplayCurrency: Currency =
    (activityAccountFilter !== 'all'
      ? data.wallets.find((w) => w.id === activityAccountFilter)
      : activityWallet
    )?.currency || 'USD'
  const activityAmountInDisplayCurrency = (t: Transaction) => {
    const source =
      data.wallets.find((w) => w.id === t.walletId)?.currency || activityDisplayCurrency
    return convert(t.amount, source, activityDisplayCurrency)
  }
  const activityIncome = activityTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + activityAmountInDisplayCurrency(t), 0)
  const activityExpense = activityTransactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + activityAmountInDisplayCurrency(t), 0)
  const activityNet = activityIncome - activityExpense
  const insightWallet = data.wallets.find((w) => w.id === insightWalletId)
  const insightAllAccounts = insightWalletId === 'all'
  // Older/imported transactions may store category labels with different casing or whitespace.
  const matchesInsightCategory = (transaction: Transaction) =>
    insightCategory === 'all' ||
    transaction.category.trim().toLocaleLowerCase() === insightCategory.trim().toLocaleLowerCase()
  const insightCurrency: Currency = insightAllAccounts ? 'USD' : insightWallet?.currency || 'USD'
  const insightTransactions = data.transactions.filter(
    (t) =>
      (insightAllAccounts || t.walletId === insightWalletId) &&
      inInsightPeriod(t.date) &&
      matchesInsightCategory(t),
  )
  const insightAmount = (t: Transaction) => {
    const sourceCurrency =
      data.wallets.find((w) => w.id === t.walletId)?.currency || insightCurrency
    return convert(t.amount, sourceCurrency, insightCurrency)
  }
  const insightExpenses = insightTransactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + insightAmount(t), 0)
  const insightIncome = insightTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + insightAmount(t), 0)
  const insightTransfers = insightTransactions
    .filter((t) => t.type === 'transfer')
    .reduce((sum, t) => sum + insightAmount(t), 0)
  // Keep account currencies separate when Insights is set to All accounts.
  const insightTotalsByCurrency = (() => {
    const totals: Record<Currency, { income: number; expenses: number }> = {
      USD: { income: 0, expenses: 0 },
      LBP: { income: 0, expenses: 0 },
    }
    for (const transaction of insightTransactions) {
      if (transaction.type !== 'income' && transaction.type !== 'expense') continue
      const currency =
        data.wallets.find((wallet) => wallet.id === transaction.walletId)?.currency || insightCurrency
      totals[currency][transaction.type === 'income' ? 'income' : 'expenses'] += transaction.amount
    }
    const currencies = [
      ...new Set(
        data.wallets
          .filter((wallet) => insightAllAccounts || wallet.id === insightWalletId)
          .map((wallet) => wallet.currency),
      ),
    ]
    return currencies
      .map((currency) => [currency, totals[currency]] as [Currency, { income: number; expenses: number }])
      .sort(([a], [b]) => (a === 'USD' ? -1 : b === 'USD' ? 1 : 0))
  })()
  const insightCategoryTotals: SpendingCategory[] = (() => {
    const rows = data.categories
      .map((c) => ({
        name: c,
        value: insightTransactions
          .filter((t) => t.type === 'expense' && t.category === c)
          .reduce((sum, t) => sum + insightAmount(t), 0),
      }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value)
    // Spending in categories that are no longer in the list still counts in the total.
    const listed = rows.reduce((sum, c) => sum + c.value, 0)
    const rest = insightExpenses - listed
    if (rest > 0.005) {
      const existing = rows.find((c) => c.name === 'Uncategorized')
      if (existing) existing.value += rest
      else rows.push({ name: 'Uncategorized', value: rest })
    }
    return rows
  })()
  const insightTrend: SpendingTrendBucket[] = (() => {
    const count = insightPeriod === 'daily' ? 7 : insightPeriod === 'weekly' ? 7 : insightPeriod === 'monthly' ? 6 : 5
    const buckets: { label: string; start: string; end: string }[] = []
    for (let i = count - 1; i >= 0; i--) {
      const iso = shiftDateBy(insightDate, insightPeriod, -i)
      const b = periodBounds(insightPeriod, iso)
      const d = atNoon(iso)
      const label =
        insightPeriod === 'daily'
          ? d.toLocaleDateString('en-US', { weekday: 'short' })
          : insightPeriod === 'weekly'
            ? atNoon(b.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            : insightPeriod === 'monthly'
              ? d.toLocaleDateString('en-US', { month: 'short' })
              : String(d.getFullYear())
      buckets.push({ label, start: b.start, end: b.end })
    }
    return buckets.map((b, i) => {
      const byCategory: Record<string, number> = {}
      let total = 0
      for (const t of data.transactions) {
        if (t.type !== 'expense' || t.date < b.start || t.date > b.end) continue
        if (!insightAllAccounts && t.walletId !== insightWalletId) continue
        if (insightCategory !== 'all' && t.category !== insightCategory) continue
        const value = insightAmount(t)
        total += value
        const name = data.categories.includes(t.category) ? t.category : 'Uncategorized'
        byCategory[name] = (byCategory[name] || 0) + value
      }
      return { label: b.label, total, byCategory, current: i === buckets.length - 1 }
    })
  })()
  const insightTrendTitle =
    insightPeriod === 'daily'
      ? 'Last 7 days'
      : insightPeriod === 'weekly'
        ? 'Last 7 weeks'
        : insightPeriod === 'monthly'
          ? 'Last 6 months'
          : 'Last 5 years'
  const insightPeriodLabel =
    insightPeriod === 'daily'
      ? insightDate
      : insightPeriod === 'weekly'
        ? `${atNoon(insightBounds.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${atNoon(insightBounds.end).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
        : insightPeriod === 'monthly'
          ? new Date(`${insightDate.slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-US', {
              month: 'long',
              year: 'numeric',
            })
          : insightDate.slice(0, 4)
  // Compare with the previous period, and work out an average per day for this one.
  const sumInsightExpensesIn = (start: string, end: string) =>
    data.transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.date >= start &&
          t.date <= end &&
          (insightAllAccounts || t.walletId === insightWalletId) &&
          matchesInsightCategory(t),
      )
      .reduce((sum, t) => sum + insightAmount(t), 0)
  const insightPrevBounds = periodBounds(insightPeriod, shiftDateBy(insightDate, insightPeriod, -1))
  const insightPreviousIncome = data.transactions
    .filter(
      (t) =>
        t.type === 'income' &&
        t.date >= insightPrevBounds.start &&
        t.date <= insightPrevBounds.end &&
        (insightAllAccounts || t.walletId === insightWalletId) &&
        matchesInsightCategory(t),
    )
    .reduce((sum, t) => sum + insightAmount(t), 0)
  const insightIncomeChangePct =
    insightPreviousIncome > 0
      ? Math.round(((insightIncome - insightPreviousIncome) / insightPreviousIncome) * 100)
      : null
  const insightPrevExpenses = sumInsightExpensesIn(insightPrevBounds.start, insightPrevBounds.end)
  const insightChangePct =
    insightPrevExpenses > 0
      ? Math.round(((insightExpenses - insightPrevExpenses) / insightPrevExpenses) * 100)
      : null
  const insightPrevWord = {
    daily: 'yesterday',
    weekly: 'last week',
    monthly: 'last month',
    yearly: 'last year',
  }[insightPeriod]
  const insightDays = (() => {
    const todayIso = today()
    const end = todayIso < insightBounds.end ? todayIso : insightBounds.end
    if (end <= insightBounds.start) return 1
    return Math.round((atNoon(end).getTime() - atNoon(insightBounds.start).getTime()) / 86400000) + 1
  })()
  const insightAvgPerDay = insightExpenses / Math.max(1, insightDays)
  const conversionLabel =
    receiptSource?.currency && selectedWallet && receiptSource.currency !== selectedWallet.currency
      ? `${money(receiptSource.amount, receiptSource.currency)} → ${money(Number(amount) || 0, selectedWallet.currency)} at 1 USD = ${rate.toLocaleString()} LBP`
      : null
  const inHomePeriod = (txDate: string) => {
    if (homePeriod === 'custom') return txDate === homeDate
    if (homePeriod === 'daily') return txDate.slice(0, 7) === homeDate.slice(0, 7)
    return txDate.slice(0, 4) === homeDate.slice(0, 4)
  }
  const shiftHomePeriod = (direction: number) => {
    const d = new Date(`${homeDate}T12:00:00`)
    if (homePeriod === 'custom') d.setDate(d.getDate() + direction)
    else if (homePeriod === 'daily') d.setMonth(d.getMonth() + direction)
    else d.setFullYear(d.getFullYear() + direction)
    setHomeDate(d.toISOString().slice(0, 10))
  }
  const homePeriodLabel =
    homePeriod === 'custom'
      ? new Date(`${homeDate}T12:00:00`).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : homePeriod === 'daily'
        ? new Date(`${homeDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric',
          })
        : homeDate.slice(0, 4)
  const homeWallet =
    data.wallets.find((w) => w.id === homeWalletId) ||
    data.wallets.find((w) => w.id === defaultWalletId) ||
    data.wallets[0]
  const homeCalendarDates = new Set(
    homeWallet
      ? data.transactions
          .filter((t) => t.walletId === homeWallet.id || t.toWalletId === homeWallet.id)
          .map((t) => t.date)
      : [],
  )
  const activityCalendarDates = new Set(
    (activityWalletId
      ? data.transactions.filter(
          (t) => t.walletId === activityWalletId || t.toWalletId === activityWalletId,
        )
      : data.transactions
    )
      .filter((t) => activityTypeFilter === 'all' || t.type === activityTypeFilter)
      .map((t) => t.date),
  )
  const insightCalendarDates = new Set(
    data.transactions
      .filter((t) => (insightWalletId === 'all' || t.walletId === insightWalletId) &&
        matchesInsightCategory(t))
      .map((t) => t.date),
  )
  const homePeriodTx = homeWallet
    ? data.transactions
        .filter(
          (t) =>
            (t.walletId === homeWallet.id || t.toWalletId === homeWallet.id) &&
            inHomePeriod(t.date),
        )
        .slice()
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            String(b.createdAt || b.updatedAt || '').localeCompare(
              String(a.createdAt || a.updatedAt || ''),
            ),
        )
    : []
  const homeIncome = homePeriodTx
    .filter((t) => t.type === 'income' && t.walletId === homeWallet?.id)
    .reduce((s, t) => s + t.amount, 0)
  const homeExpense = homePeriodTx
    .filter((t) => t.type === 'expense' && t.walletId === homeWallet?.id)
    .reduce((s, t) => s + t.amount, 0)
  const homeTransferOut = homePeriodTx
    .filter((t) => t.type === 'transfer' && t.walletId === homeWallet?.id)
    .reduce((s, t) => s + t.amount, 0)
  const homeTransferIn = homePeriodTx
    .filter((t) => t.type === 'transfer' && t.toWalletId === homeWallet?.id)
    .reduce((s, t) => s + (t.exchangeRate ? t.amount * t.exchangeRate : t.amount), 0)
  const homeNet = homeIncome - homeExpense - homeTransferOut + homeTransferIn
  // Spending change against the previous month (daily view) or year (monthly view).
  const homeSpentChange = (() => {
    if (!homeWallet || homePeriod === 'custom') return null
    const prev = new Date(`${homeDate}T12:00:00`)
    if (homePeriod === 'daily') prev.setMonth(prev.getMonth() - 1)
    else prev.setFullYear(prev.getFullYear() - 1)
    const key = prev.toISOString().slice(0, homePeriod === 'daily' ? 7 : 4)
    const prevSpent = data.transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.walletId === homeWallet.id &&
          t.date.slice(0, key.length) === key,
      )
      .reduce((sum, t) => sum + t.amount, 0)
    if (prevSpent <= 0) return null
    return Math.round(((homeExpense - prevSpent) / prevSpent) * 100)
  })()
  const homeSpentChangeWord = homePeriod === 'daily' ? 'last month' : 'last year'
  // Bills that are due today or overdue and not yet paid.
  const homeDueBill = (() => {
    const now = today()
    return (
      data.bills.find(
        (b) =>
          b.dueDate <= now &&
          (!b.lastPaidDate || (b.recurrence !== 'once' && now >= b.dueDate)),
      ) || null
    )
  })()
  const homeDueBillCurrency = homeDueBill
    ? data.wallets.find((w) => w.id === homeDueBill.walletId)?.currency || 'USD'
    : 'USD'
  const homeTodayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  const payingHomeBill = useRef(false)
  // Mark a bill paid straight from Home. Same rules and records as the Bills tab.
  const markHomeBillPaid = async (bill: Bill) => {
    if (payingHomeBill.current || !isPayable(bill)) return
    const wallet = data.wallets.find((w) => w.id === bill.walletId)
    if (!wallet) return
    payingHomeBill.current = true
    try {
      const paidDate = localDateString()
      const now = new Date().toISOString()
      const paymentId = await deterministicUuid(`spenza:bill-payment:${bill.id}:${bill.dueDate}`)
      const tx: Transaction = {
        id: paymentId,
        type: 'expense',
        title: bill.name,
        category: bill.category,
        amount: bill.amount,
        walletId: bill.walletId,
        date: paidDate,
        note: bill.note ? `${bill.note} · Paid from Bills` : 'Paid from Bills',
        createdAt: now,
        updatedAt: now,
      }
      const updatedBill: Bill = {
        ...bill,
        lastPaidDate: paidDate,
        dueDate: bill.recurrence === 'once' ? bill.dueDate : nextDueDate(bill.dueDate, bill.recurrence),
        updatedAt: now,
      }
      const next = await localRepository.payBill(tx, updatedBill)
      setData(next)
      setCelebration({
        id: Date.now(),
        title: 'Bill paid',
        detail:
          bill.recurrence === 'once'
            ? `−${money(bill.amount, wallet.currency)} · ${bill.name}`
            : `−${money(bill.amount, wallet.currency)} · next due ${new Date(
                `${updatedBill.dueDate}T12:00:00`,
              ).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
      })
    } finally {
      payingHomeBill.current = false
    }
  }
  const openQuickAdd = (kind: 'expense' | 'income' | 'transfer' | 'scan') => {
    showAdd()
    setType(kind === 'scan' ? 'expense' : kind)
  }
  const homeAvailableIncome = homeWallet
    ? data.transactions
        .filter((t) => t.type === 'income' && t.walletId === homeWallet.id)
        .reduce((s, t) => s + t.amount, 0)
    : 0
  const homeAvailableExpense = homeWallet
    ? data.transactions
        .filter((t) => t.type === 'expense' && t.walletId === homeWallet.id)
        .reduce((s, t) => s + t.amount, 0)
    : 0
  const homeAvailable = homeAvailableIncome - homeAvailableExpense
  const categoryTotals = data.categories
    .map((c) => ({
      name: c,
      value: homePeriodTx
        .filter((t) => t.type === 'expense' && t.walletId === homeWallet?.id && t.category === c)
        .reduce((s, t) => s + t.amount, 0),
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
  const categoryTotal = categoryTotals.reduce((s, x) => s + x.value, 0)
  let running = 0
  const gradientParts = categoryTotals.slice(0, 5).map((x, i) => {
    const start = categoryTotal ? (running / categoryTotal) * 100 : 0
    running += x.value
    const end = categoryTotal ? (running / categoryTotal) * 100 : 0
    return `${palette[i % palette.length]} ${start}% ${end}%`
  })
  const donutBackground = gradientParts.length
    ? `conic-gradient(${gradientParts.join(',')})`
    : 'conic-gradient(var(--surface3) 0 100%)'
  const activityGroups = activityTransactions.reduce<Record<string, Transaction[]>>((acc, t) => {
    ;(acc[t.date] ??= []).push(t)
    return acc
  }, {})
  const activityMonthGroups = activityTransactions.reduce<Record<string, Transaction[]>>(
    (acc, t) => {
      const key = t.date.slice(0, 7)
      ;(acc[key] ??= []).push(t)
      return acc
    },
    {},
  )
  const activityYearGroups = activityTransactions.reduce<
    Record<string, Record<string, Transaction[]>>
  >((years, t) => {
    const year = t.date.slice(0, 4)
    const month = t.date.slice(0, 7)
    ;((years[year] ??= {})[month] ??= []).push(t)
    return years
  }, {})
  const toggleActivityGroup = (key: string) =>
    setCollapsedActivityGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const monthLabel = (key: string) =>
    new Date(`${key}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const renderActivityRows = (items: Transaction[]) =>
    items
      .slice()
      .sort(newestTransactionFirst)
      .map((t) => renderTxRow(t))
  const renderMonthlyGroups = () =>
    Object.entries(activityMonthGroups)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([month, items]) => {
        const key = `month:${month}`
        const open = !collapsedActivityGroups.has(key)
        return (
          <section className="activityPeriodGroup monthGroup" key={month}>
            <button
              className="activityGroupHeader"
              onClick={() => toggleActivityGroup(key)}
              aria-expanded={open}
            >
              <span>
                <b>{monthLabel(month)}</b>
                <small>
                  {items.length} transaction{items.length === 1 ? '' : 's'}
                </small>
              </span>
              <ChevronRight className={open ? 'expanded' : ''} />
            </button>
            <div className={`activityGroupBody ${open ? 'expanded' : ''}`}>
              <div>{renderActivityRows(items)}</div>
            </div>
          </section>
        )
      })
  const renderYearlyGroups = () =>
    Object.entries(activityYearGroups)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([year, months]) => {
        const yearKey = `year:${year}`
        const yearOpen = !collapsedActivityGroups.has(yearKey)
        return (
          <section className="activityPeriodGroup yearGroup" key={year}>
            <button
              className="activityGroupHeader yearHeader"
              onClick={() => toggleActivityGroup(yearKey)}
              aria-expanded={yearOpen}
            >
              <span>
                <b>{year}</b>
                <small>
                  {Object.values(months).reduce((sum, items) => sum + items.length, 0)} transactions
                </small>
              </span>
              <ChevronRight className={yearOpen ? 'expanded' : ''} />
            </button>
            <div className={`activityGroupBody ${yearOpen ? 'expanded' : ''}`}>
              <div>
                {Object.entries(months)
                  .sort(([a], [b]) => b.localeCompare(a))
                  .map(([month, items]) => {
                    const monthKey = `year-month:${month}`
                    const monthOpen = !collapsedActivityGroups.has(monthKey)
                    return (
                      <section className="nestedMonthGroup" key={month}>
                        <button
                          className="activityGroupHeader monthHeader"
                          onClick={() => toggleActivityGroup(monthKey)}
                          aria-expanded={monthOpen}
                        >
                          <span>
                            <b>
                              {new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', {
                                month: 'long',
                              })}
                            </b>
                            <small>
                              {items.length} transaction{items.length === 1 ? '' : 's'}
                            </small>
                          </span>
                          <ChevronRight className={monthOpen ? 'expanded' : ''} />
                        </button>
                        <div className={`activityGroupBody ${monthOpen ? 'expanded' : ''}`}>
                          <div>{renderActivityRows(items)}</div>
                        </div>
                      </section>
                    )
                  })}
              </div>
            </div>
          </section>
        )
      })
  if (!ready)
    return (
      <div className="shell">
        <main className="phone reference-layout">
          <div className="spzSkeleton" role="status" aria-label="Loading Spenza">
            <div className="spzSkHead">
              <i className="spzSk" style={{ width: '46%', height: 22 }} />
              <i className="spzSk round" />
            </div>
            <i className="spzSk" style={{ height: 52, borderRadius: 16 }} />
            <i className="spzSk card" />
            <div className="spzSkStats">
              <i className="spzSk" />
              <i className="spzSk" />
              <i className="spzSk" />
            </div>
            {[0, 1, 2, 3, 4].map((n) => (
              <div className="spzSkRow" key={n}>
                <i className="spzSk icon" />
                <div>
                  <i className="spzSk" style={{ width: '55%' }} />
                  <i className="spzSk" style={{ width: '35%', height: 10 }} />
                </div>
                <i className="spzSk" style={{ width: 58 }} />
              </div>
            ))}
          </div>
        </main>
      </div>
    )
  return (
    <div className="shell">
      <main className="phone reference-layout">
        {tab === 'Home' && (
          <section className="homeScreen">
            <header className="refHeader spzHomeHeader">
              <div>
                <small className="spzHomeDate">{homeTodayLabel}</small>
                <h1>Good Morning! 👋</h1>
              </div>
              <div className="homeHeaderActions">
                <NotificationBell data={data} onClick={() => setNotificationsOpen(true)} />
              </div>
            </header>
            {data.wallets.length ? (
              <div className="spzAccountRow">
                <label className="spzAccountPick">
                  <span className="spzAvatar" aria-hidden="true">
                    {(homeWallet?.name || 'Account')
                      .split(' ')
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join('')
                      .toUpperCase()}
                  </span>
                  <span className="spzAccountText">
                    <select
                      value={homeWallet?.id || ''}
                      aria-label="Account"
                      onChange={(e) => {
                        setHomeWalletId(e.target.value)
                        setHomeRecentLimit(12)
                      }}
                    >
                      {data.wallets.map((w) => (
                        <option key={w.id} value={w.id} title={w.currency}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
                <div className="spzSegment" role="group" aria-label="Choose view">
                  <button
                    type="button"
                    className={homePeriod === 'daily' ? 'selected' : ''}
                    onClick={() => {
                      setHomePeriod('daily')
                      setHomeRecentLimit(12)
                    }}
                  >
                    Day
                  </button>
                  <button
                    type="button"
                    className={homePeriod === 'monthly' ? 'selected' : ''}
                    onClick={() => {
                      setHomePeriod('monthly')
                      setHomeRecentLimit(12)
                    }}
                  >
                    Month
                  </button>
                  <button
                    type="button"
                    className={homePeriod === 'custom' ? 'selected' : ''}
                    onClick={() => setHomeCalendarOpen(true)}
                    aria-label="Calendar"
                  >
                    <CalendarClock size={15} />
                  </button>
                </div>
                <button
                  className="homeAccountsIcon spzWalletsIcon"
                  aria-label="Open accounts"
                  title="Accounts"
                  onClick={() => setTab('Wallets')}
                >
                  <WalletCards />
                </button>
              </div>
            ) : (
              <button type="button" className="homeEmptyWalletCta" onClick={addWallet}>
                <span className="homeEmptyWalletIcon">
                  <Plus size={22} />
                </span>
                <span>
                  <b>Add your first wallet</b>
                  <small>Create an account to start tracking income and expenses.</small>
                </span>
              </button>
            )}
            <section className="spzHero" aria-label="Net for this period">
              <div className="spzHeroTop">
                <button onClick={() => shiftHomePeriod(-1)} aria-label="Previous period">
                  <ChevronLeft />
                </button>
                <span>
                  Net · {homePeriodLabel}
                </span>
                <button onClick={() => shiftHomePeriod(1)} aria-label="Next period">
                  <ChevronRight />
                </button>
              </div>
              <div className="spzHeroAmount">
                <strong>
                  {homeWallet ? (
                    <CountUp value={homeNet} format={(n) => money(n, homeWallet.currency)} />
                  ) : (
                    '—'
                  )}
                </strong>
                {homeSpentChange !== null && (
                  <em className={`spzHomeChange ${homeSpentChange > 0 ? 'up' : 'down'}`}>
                    {homeSpentChange > 0 ? '+' : '−'}
                    {Math.abs(homeSpentChange)}% vs {homeSpentChangeWord}
                  </em>
                )}
              </div>
              {homeWallet && homeIncome > 0 && (
                <div
                  className="spzFlow spzFlowHero"
                  role="img"
                  aria-label={`Spent ${money(homeExpense, homeWallet.currency)} of ${money(homeIncome, homeWallet.currency)} income`}
                >
                  <div className="spzFlowBar">
                    <i className="spent" style={{ flexGrow: Math.min(homeExpense, homeIncome) }} />
                    <i className="left" style={{ flexGrow: Math.max(homeIncome - homeExpense, 0) }} />
                  </div>
                </div>
              )}
              <div className="spzHeroStats">
                <div>
                  <span>Income</span>
                  <strong className="income">
                    {homeWallet ? (
                      <CountUp value={homeIncome} format={(n) => money(n, homeWallet.currency)} />
                    ) : (
                      '—'
                    )}
                  </strong>
                </div>
                <div>
                  <span>Spent</span>
                  <strong className="spent">
                    {homeWallet ? (
                      <CountUp value={homeExpense} format={(n) => money(n, homeWallet.currency)} />
                    ) : (
                      '—'
                    )}
                  </strong>
                </div>
              </div>
            </section>
            {homeWallet && (
              <div className="spzQuickCard">
                <div className="spzQuickRow" role="group" aria-label="Quick add">
                  {(
                    [
                      { kind: 'expense', label: 'Expense', icon: <ArrowUpRight size={20} /> },
                      { kind: 'income', label: 'Income', icon: <ArrowDownLeft size={20} /> },
                      { kind: 'transfer', label: 'Transfer', icon: <ArrowLeftRight size={20} /> },
                      { kind: 'scan', label: 'Scan', icon: <ScanLine size={20} /> },
                    ] as const
                  ).map((q) => (
                    <button
                      type="button"
                      key={q.kind}
                      className={`spzQuick ${q.kind}`}
                      onClick={() => openQuickAdd(q.kind)}
                    >
                      <span aria-hidden="true">{q.icon}</span>
                      <small>{q.label}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {homeDueBill && (
              <div className={`spzBillBanner${homeDueBill.dueDate < today() ? ' overdue' : ''}`}>
                <CalendarClock size={18} aria-hidden="true" />
                <div>
                  <b>
                    {homeDueBill.name} · {money(homeDueBill.amount, homeDueBillCurrency)}
                  </b>
                  <small>{homeDueBill.dueDate < today() ? 'Overdue' : 'Due today'}</small>
                </div>
                <button type="button" onClick={() => markHomeBillPaid(homeDueBill)}>
                  Mark paid
                </button>
              </div>
            )}
            <HomeSmartInsight
              wallets={data.wallets}
              transactions={data.transactions}
              date={homeDate}
              rate={rate}
            />
            <section className="activity homeActivity">
              <div className="refSectionHead">
                <h2>Recent Transactions</h2>
              </div>
              {homePeriodTx.length ? (
                <>
                  {homePeriod === 'daily'
                    ? Object.entries(
                        homePeriodTx.slice(0, homeRecentLimit).reduce(
                          (groups, tx) => {
                            ;(groups[tx.date] ??= []).push(tx)
                            return groups
                          },
                          {} as Record<string, Transaction[]>,
                        ),
                      )
                        .sort(([a], [b]) => b.localeCompare(a))
                        .map(([day, items]) => {
                          const dayTotal = items.reduce((total, t) => {
                            if (!homeWallet) return total
                            if (t.type === 'income' && t.walletId === homeWallet.id)
                              return total + t.amount
                            if (t.type === 'expense' && t.walletId === homeWallet.id)
                              return total - t.amount
                            if (t.type === 'transfer') {
                              if (t.walletId === homeWallet.id) return total - t.amount
                              if (t.toWalletId === homeWallet.id)
                                return total + (t.exchangeRate ? t.amount * t.exchangeRate : t.amount)
                            }
                            return total
                          }, 0)
                          return (
                            <section className="homeDayGroup" key={day}>
                              <div className="homeDayHeader">
                                <span>
                                  {day === localDateString()
                                    ? 'Today'
                                    : day === localDateString(new Date(Date.now() - 86400000))
                                      ? 'Yesterday'
                                      : new Date(day + 'T12:00:00').toLocaleDateString('en-US', {
                                          weekday: 'short',
                                          month: 'short',
                                          day: 'numeric',
                                        })}
                                </span>
                                {homeWallet && (
                                  <strong className={dayTotal >= 0 ? 'positive' : 'negative'}>
                                    {money(dayTotal, homeWallet.currency)}
                                  </strong>
                                )}
                              </div>
                              {items.map((t) => (
                                renderTxRow(t, true, t.id === homePeriodTx[0]?.id)
                              ))}
                            </section>
                          )
                        })
                    : homePeriodTx
                        .slice(0, homeRecentLimit)
                        .map((t) => renderTxRow(t, true, t.id === homePeriodTx[0]?.id))}
                </>
              ) : (
                <div className="empty compact">No transactions for this account and period.</div>
              )}
            </section>
          </section>
        )}
        {tab === 'Wallets' && (
          <section className="page refPage">
            <div className="centerPageHead withAction">
              <h1>Accounts</h1>
              <button className="iconAdd" onClick={addWallet}>
                <Plus />
              </button>
            </div>
            {data.wallets.length ? (
              <div className="walletGrid refWalletGrid">
                {data.wallets.map((w, i) => (
                  <article className={`accountTone${i % 4}`} key={w.id}>
                    <div className="walletCardTop">
                      <span>{w.currency}</span>
                      <div className="walletActions">
                        <button
                          className="walletEdit"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            editWallet(w)
                          }}
                        >
                          <Pencil />
                        </button>
                        <button
                          className="walletDelete"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            deleteWallet(w.id)
                          }}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </div>
                    <h2 onClick={() => openWalletActivity(w.id)}>
                      {w.name}
                      {defaultWalletId === w.id && <em className="defaultWalletBadge">Default</em>}
                    </h2>
                    <strong onClick={() => openWalletActivity(w.id)}>
                      {money(walletBalance(w.id), w.currency)}
                    </strong>
                    <small>Opening {money(w.openingBalance, w.currency)}</small>
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty">No accounts yet.</div>
            )}
          </section>
        )}
        {tab === 'Insights' && (
          <section className="page refPage">
            <div className="centerPageHead">
              <h1>Insights</h1>
            </div>
            {data.wallets.length ? (
              <>
                <div className="filters refFilters periodFilters">
                  {(['daily', 'weekly', 'monthly', 'yearly'] as InsightPeriod[]).map((p) => (
                    <button
                      key={p}
                      className={insightPeriod === p ? 'selected' : ''}
                      onClick={() => setInsightPeriod(p)}
                    >
                      {{ daily: 'Day', weekly: 'Week', monthly: 'Month', yearly: 'Year' }[p]}
                    </button>
                  ))}
                  <button
                    className="calendarFilterButton"
                    onClick={() => setInsightCalendarOpen(true)}
                  >
                    <span>Calendar</span>
                  </button>
                </div>
                <div className="insightNavigator">
                  <button type="button" aria-label="Previous date" onClick={() => shiftInsightPeriod(-1)}>
                    <ChevronLeft />
                  </button>
                  <label>
                    <span>{insightPeriodLabel}</span>
                    <input
                      type="date"
                      value={insightDate}
                      onChange={(e) => setInsightDate(e.target.value)}
                    />
                  </label>
                  <button type="button" aria-label="Next date" onClick={() => shiftInsightPeriod(1)}>
                    <ChevronRight />
                  </button>
                </div>
                <div className="insightSelectors">
                  <label>
                    Account
                    <select
                      value={insightWalletId}
                      onChange={(e) => setInsightWalletId(e.target.value)}
                    >
                      <option value="all">All accounts</option>
                      {data.wallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.currency})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Category
                    <select
                      value={insightCategory}
                      onChange={(e) => setInsightCategory(e.target.value)}
                    >
                      <option value="all">All categories</option>
                      {data.categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <BudgetPlanner
                  wallets={data.wallets}
                  transactions={data.transactions}
                  categories={data.categories}
                  date={insightDate}
                  rate={rate}
                />
                {(insightWallet || insightAllAccounts) && (
                  <article className="categoryPanel insightCashflowPanel">
                    <div className="refSectionHead compact">
                      <h2>Income & Cash Flow</h2>
                    </div>
                    <div className="spzInsightMeta">
                      <span
                        className={
                          insightIncomeChangePct === null
                            ? ''
                            : insightIncomeChangePct >= 0
                              ? 'down'
                              : 'up'
                        }
                      >
                        {insightIncomeChangePct === null
                          ? `No income ${insightPrevWord}`
                          : `${insightIncomeChangePct > 0 ? '+' : '−'}${Math.abs(insightIncomeChangePct)}% income vs ${insightPrevWord}`}
                      </span>
                      <span>Transfers excluded</span>
                    </div>
                    <div className="insightCashflowGrid">
                      {([
                        { key: 'income', label: 'Income' },
                        { key: 'expenses', label: 'Expenses' },
                        { key: 'net', label: 'Net' },
                      ] as const).map((metric) => (
                        <div className={`insightCashflowMetric ${metric.key}`} key={metric.key}>
                          <span>{metric.label}</span>
                          {insightTotalsByCurrency.length ? (
                            insightTotalsByCurrency.map(([currency, totals]) => {
                              const value =
                                metric.key === 'income'
                                  ? totals.income
                                  : metric.key === 'expenses'
                                    ? totals.expenses
                                    : totals.income - totals.expenses
                              return (
                                <strong key={currency} className={value < 0 ? 'negative' : ''}>
                                  {money(value, currency)}
                                </strong>
                              )
                            })
                          ) : (
                            <strong>{money(0, insightCurrency)}</strong>
                          )}
                        </div>
                      ))}
                    </div>
                  </article>
                )}
                {(insightWallet || insightAllAccounts) && (
                  <>
                    <article className="categoryPanel">
                      <div className="refSectionHead compact">
                        <h2>Expenses by Category</h2>
                      </div>
                      {insightExpenses > 0 && (
                        <div className="spzInsightMeta">
                          <span
                            className={
                              insightChangePct === null
                                ? ''
                                : insightChangePct > 0
                                  ? 'up'
                                  : 'down'
                            }
                          >
                            {insightChangePct === null
                              ? `No spending ${insightPrevWord}`
                              : `${insightChangePct > 0 ? '+' : '−'}${Math.abs(insightChangePct)}% vs ${insightPrevWord}`}
                          </span>
                          {insightPeriod !== 'daily' && (
                            <span>
                              avg {money(insightAvgPerDay, insightCurrency)} / day
                            </span>
                          )}
                        </div>
                      )}
                      {insightExpenses > 0 && (
                        <InsightsSpendingChart
                          categories={insightCategoryTotals}
                          total={insightExpenses}
                          format={(n) => money(n, insightCurrency)}
                          trend={insightTrend}
                          trendTitle={insightTrendTitle}
                        />
                      )}
                      {!insightExpenses && (
                        <div className="empty compact">No expense data for this period.</div>
                      )}
                    </article>
                  </>
                )}
              </>
            ) : (
              <div className="empty">Create an account to see insights.</div>
            )}
          </section>
        )}
        {tab === 'Bills' && <BillsManager data={data} setData={setData} />}
        {tab === 'Settings' && (
          <section className="page refPage settingsPage">
            <div className="centerPageHead">
              <h1>Settings</h1>
            </div>
            <h3 className="settingsGroupTitle">Preferences</h3>
            <section className="settingsList">
              <div className="settingsRow">
                <div>
                  <span>Currency Rate</span>
                  <small>USD / LBP conversion</small>
                </div>
                <label className="inlineRate">
                  LBP{' '}
                  <input
                    type="number"
                    inputMode="decimal"
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    onBlur={commitRate}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
                    }}
                    placeholder="89500"
                  />
                </label>
              </div>
              <div className="settingsRow defaultWalletSetting">
                <div>
                  <span>Default Account</span>
                  <small>Used automatically for new transactions and bills</small>
                </div>
                <select
                  className="defaultWalletSelect"
                  value={defaultWalletId}
                  onChange={(e) => setDefaultWalletId(e.target.value)}
                >
                  <option value="">None</option>
                  {data.wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.currency})
                    </option>
                  ))}
                </select>
              </div>
              <ThemeControl />
              <div className="settingsRow">
                <div>
                  <span>Data Storage</span>
                  <small>Stored locally on this device</small>
                </div>
                <b>Local Only</b>
              </div>
            </section>
            <h3 className="settingsGroupTitle">Cloud Sync</h3>
            <CloudSyncSettings data={data} setData={setData} />
            <h3 className="settingsGroupTitle">Family & Shared</h3>
            <FamilyManager />
            <PwaUpdateSettings />
            <h3 className="settingsGroupTitle">Security</h3>
            <section className="settingsList">
              <SecuritySettings data={data} setData={setData} />
            </section>
            <h3 className="settingsGroupTitle">Backup & Restore</h3>
            <BackupManager />
            <h3 className="settingsGroupTitle">Data</h3>
            <button className="danger settingsDanger" onClick={resetAll}>
              Reset local data
            </button>
          </section>
        )}
        {insightCalendarOpen && (
          <TransactionCalendar
            title="Insights calendar"
            value={insightDate}
            markedDates={insightCalendarDates}
            onSelect={(d) => {
              setInsightDate(d)
              setInsightPeriod('daily')
              setInsightCalendarOpen(false)
            }}
            onClose={() => setInsightCalendarOpen(false)}
          />
        )}
        {homeCalendarOpen && (
          <TransactionCalendar
            title={homeWallet ? `${homeWallet.name} transactions` : 'Transactions'}
            value={homeDate}
            markedDates={homeCalendarDates}
            onSelect={(d) => {
              setHomeDate(d)
              setHomePeriod('custom')
              setHomeCalendarOpen(false)
            }}
            onClose={() => setHomeCalendarOpen(false)}
          />
        )}
        {activityCalendarOpen && (
          <TransactionCalendar
            title={activityWallet ? `${activityWallet.name} transactions` : 'Transactions'}
            value={activityDate}
            markedDates={activityCalendarDates}
            onSelect={(d) => {
              setActivityDate(d)
              setActivityPeriod('custom')
              setActivityCalendarOpen(false)
            }}
            onClose={() => setActivityCalendarOpen(false)}
          />
        )}
        <nav>
          {[
            ['Home', Home],
            ['Bills', CalendarClock],
            ['Add', Plus],
            ['Insights', BarChart3],
            ['Settings', Settings],
          ].map(([label, Icon]: any) => (
            <button
              key={label}
              className={tab === label ? 'active' : label === 'Add' ? 'addNav' : ''}
              onClick={() => {
                if (label === 'Add') showAdd()
                else {
                  setTab(label)
                }
              }}
            >
              <Icon size={20} />
              <span>{label === 'Activity' ? 'Transactions' : label}</span>
            </button>
          ))}
        </nav>
        <FloatingSpenzaChat wallet={homeWallet || insightWallet} wallets={data.wallets} transactions={data.transactions} date={today()} categories={data.categories} onReviewTransaction={applyChatTransaction} />
        {celebration && (
          <SaveCelebration
            key={celebration.id}
            {...celebration}
            onDone={() => setCelebration(null)}
            onAddAnother={() => {
              setCelebration(null)
              showAdd()
            }}
          />
        )}
        {open && (
          <div className="overlay" onClick={() => setOpen(false)}>
            <div className="sheet refSheet" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
              <div className="sheetTop">
                <div>
                  <span className="eyebrow">{editing ? 'EDIT' : 'ADD'}</span>
                  <h2>{editing ? 'Edit Transaction' : 'Add Transaction'}</h2>
                </div>
                <button className="close" onClick={() => setOpen(false)}>
                  <X />
                </button>
              </div>
              <div className="typeTabs refTypeTabs" data-type={type}>
                {(['expense', 'income', 'transfer'] as TransactionType[]).map((v) => (
                  <button
                    className={type === v ? 'selected' : ''}
                    onClick={() => {
                      setType(v)
                      if (v !== 'expense') setReceiptSource(null)
                    }}
                    key={v}
                  >
                    {v}
                  </button>
                ))}
              </div>

              {type === 'expense' && (
                <ReceiptScanner
                  categories={data.categories}
                  preferredCurrency={data.wallets.find((w) => w.id === walletId)?.currency}
                  onResult={handleReceipt}
                />
              )}
              <label>
                Date
                <input
                  className="transactionDateInput"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value)
                    const sheet = e.currentTarget.closest('.sheet') as HTMLElement | null
                    const description = sheet?.querySelector(
                      '.transactionDescriptionInput',
                    ) as HTMLInputElement | null
                    if (description) {
                      description.disabled = true
                      description.blur()
                    }
                    e.currentTarget.blur()
                    sheet?.focus({ preventScroll: true })
                    requestAnimationFrame(() => sheet?.focus({ preventScroll: true }))
                    window.setTimeout(() => sheet?.focus({ preventScroll: true }), 80)
                    window.setTimeout(() => {
                      sheet?.focus({ preventScroll: true })
                      if (description?.isConnected) description.disabled = false
                    }, 320)
                  }}
                />
              </label>
              <label>
                Account
                <select
                  className="transactionAccountSelect"
                  value={walletId}
                  onChange={(e) => setWalletId(e.target.value)}
                >
                  <option value="">Select Account</option>
                  {data.wallets.map((w) => (
                    <option value={w.id} key={w.id}>
                      {w.name} ({w.currency})
                    </option>
                  ))}
                </select>
              </label>
              {type === 'transfer' && (
                <label>
                  To Account
                  <select value={toWalletId} onChange={(e) => setToWalletId(e.target.value)}>
                    <option value="">Select Account</option>
                    {data.wallets
                      .filter((w) => w.id !== walletId)
                      .map((w) => (
                        <option value={w.id} key={w.id}>
                          {w.name} ({w.currency})
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Amount
                {selectedWallet && (
                  <small className="fieldHint">Saved in {selectedWallet.currency}</small>
                )}
                <input
                  className={`amountInput type-${type}`}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  type="number"
                  inputMode="decimal"
                  placeholder="$ 0.00"
                />
              </label>
              {conversionLabel && (
                <div className="conversionNotice">
                  <b>Converted receipt total</b>
                  <span>{conversionLabel}</span>
                </div>
              )}
              <TransactionCategoryPicker
                categories={data.categories}
                value={type === 'transfer' ? 'Transfer' : category}
                disabled={type === 'transfer'}
                onSelect={selectCategory}
                onAddCategory={addCategory}
                onEditCategory={editCategory}
                onDeleteCategory={deleteCategory}
              />
              <div className="descriptionPhotoRow">
                <label>
                  Description <small className="fieldHint">Optional</small>
                  <input
                    className="transactionDescriptionInput"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="sentences"
                    spellCheck={false}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    enterKeyHint="done"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        e.currentTarget.blur()
                        const sheet = e.currentTarget.closest('.sheet') as HTMLElement | null
                        sheet?.focus({ preventScroll: true })
                      }
                    }}
                  />
                </label>
                <NotePhotoPicker images={noteImages} onChange={setNoteImages} />
              </div>
              <label>
                Note <small className="fieldHint">Optional</small>
                <input
                  className="transactionNoteInput"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  enterKeyHint="done"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.currentTarget.blur()
                    }
                  }}
                />
              </label>
              <button
                className={`primary saveType-${type}`}
                disabled={saving}
                onClick={async () => {
                  setSaving(true)
                  try {
                    await submit()
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                {saving ? 'Saving…' : editing ? 'Save Changes' : 'Save Transaction'}
              </button>
            </div>
          </div>
        )}
        {walletForm && (
          <div className="overlay" onClick={() => setWalletForm(null)}>
            <div className="sheet walletSheet refSheet" onClick={(e) => e.stopPropagation()}>
              <div className="sheetTop">
                <div>
                  <span className="eyebrow">{walletForm.id ? 'EDIT' : 'NEW'} ACCOUNT</span>
                  <h2>{walletForm.id ? 'Edit Account' : 'Add Account'}</h2>
                </div>
                <button className="close" onClick={() => setWalletForm(null)}>
                  <X />
                </button>
              </div>
              <label>
                Account name
                <input
                  value={walletForm.name}
                  onChange={(e) => setWalletForm({ ...walletForm, name: e.target.value })}
                  placeholder="e.g. Main account"
                  autoFocus
                />
              </label>
              <label>
                Currency
                <select
                  value={walletForm.currency}
                  onChange={(e) => changeWalletCurrency(e.target.value as Currency)}
                >
                  <option value="USD">USD — US Dollar</option>
                  <option value="LBP">LBP — Lebanese Pound</option>
                </select>
              </label>
              <label>
                Opening balance
                <input
                  type="number"
                  inputMode="decimal"
                  value={walletForm.openingBalance}
                  onChange={(e) => setWalletForm({ ...walletForm, openingBalance: e.target.value })}
                />
              </label>
              {walletForm.id &&
                walletForm.originalCurrency &&
                walletForm.originalCurrency !== walletForm.currency && (
                  <div className="conversionNotice">
                    <b>Currency conversion</b>
                    <span>
                      Existing wallet history will be converted from {walletForm.originalCurrency}{' '}
                      to {walletForm.currency} using 1 USD = {rate.toLocaleString()} LBP.
                    </span>
                  </div>
                )}
              <button className="primary" onClick={saveWallet}>
                {walletForm.id ? 'Save Account' : 'Create Account'}
              </button>
            </div>
          </div>
        )}
        <NotificationCenter
          data={data}
          setData={setData}
          open={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
        />
        <AppLockGate data={data} />
        {dialog && (
          <div
            className="dialogOverlay"
            onClick={() => {
              if (!dialogBusy) setDialog(null)
            }}
          >
            <div className="dialogCard" onClick={(e) => e.stopPropagation()}>
              <div className={`dialogIcon ${dialog.kind === 'danger' ? 'dangerIcon' : 'infoIcon'}`}>
                {dialog.kind === 'danger' ? <AlertTriangle /> : <Check />}
              </div>
              <h2>{dialogBusy ? 'Deleting…' : dialog.title}</h2>
              <p>{dialog.message}</p>
              <div className="dialogActions">
                <button
                  className="dialogCancel"
                  disabled={dialogBusy}
                  onClick={() => setDialog(null)}
                >
                  {dialog.onConfirm ? 'Cancel' : 'Got it'}
                </button>
                {dialog.onConfirm && (
                  <button className="dialogConfirm" disabled={dialogBusy} onClick={confirmDialog}>
                    {dialogBusy ? 'Deleting…' : dialog.confirmLabel || 'Confirm'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
