import { Bill, BillRecurrence } from './db'
import { localDateString } from './localDate'

const today = () => localDateString()

export function nextDueDate(date: string, recurrence: BillRecurrence) {
  if (recurrence === 'once') return date
  const [year, month, day] = date.split('-').map(Number)
  const d = new Date(year, month - 1, day, 12)
  if (recurrence === 'monthly') d.setMonth(d.getMonth() + 1)
  else d.setFullYear(d.getFullYear() + 1)
  return localDateString(d)
}
export function isPayable(bill: Bill) {
  if (!bill.lastPaidDate) return true
  if (bill.recurrence === 'once') return false
  return today() >= bill.dueDate
}
