import { addDays, addMonths } from './dates.js'
import { deterministicUuid } from './ids.js'

export const RECURRENCES = [
  { id: 'none', label: 'Does not repeat' },
  { id: 'weekly', label: 'Every week' },
  { id: 'biweekly', label: 'Every 2 weeks' },
  { id: 'monthly', label: 'Every month' },
  { id: 'yearly', label: 'Every year' },
]

export function recurrenceLabel(id) {
  return RECURRENCES.find((r) => r.id === id)?.label || 'Does not repeat'
}

/** k-th occurrence after the anchor date (k = 0 is the anchor itself). */
export function occurrenceDate(anchor, recurrence, k) {
  switch (recurrence) {
    case 'weekly':
      return addDays(anchor, 7 * k)
    case 'biweekly':
      return addDays(anchor, 14 * k)
    case 'monthly':
      return addMonths(anchor, k)
    case 'yearly':
      return addMonths(anchor, 12 * k)
    default:
      return null
  }
}

export function firstOccurrenceAfter(anchor, recurrence, afterISO) {
  if (!recurrence || recurrence === 'none') return null
  for (let k = 1; k < 5000; k++) {
    const d = occurrenceDate(anchor, recurrence, k)
    if (d > afterISO) return d
  }
  return null
}

/**
 * Which copies of a recurring expense are due by `today`.
 * Dates are computed from the original date (no month-end drift).
 */
export function dueOccurrences(expense, today, max = 12) {
  const rec = expense.recurrence
  if (!rec || rec === 'none' || expense.deleted_at) return { dates: [], next: expense.recurrence_next || null }
  const anchor = expense.date
  const next = expense.recurrence_next || occurrenceDate(anchor, rec, 1)
  const dates = []
  let k = 1
  for (; k < 5000; k++) {
    const d = occurrenceDate(anchor, rec, k)
    if (d < next) continue
    if (d > today || dates.length >= max) break
    dates.push(d)
  }
  const newNext = dates.length ? firstOccurrenceAfter(anchor, rec, dates[dates.length - 1]) : next
  return { dates, next: newNext }
}

/** A concrete copy of a recurring expense for `dateISO`. Same id on every device. */
export function buildOccurrence(template, dateISO, now = new Date().toISOString()) {
  const id = deterministicUuid(`${template.id}:${dateISO}`)
  return {
    ...template,
    id,
    date: dateISO,
    recurrence: 'none',
    recurrence_next: null,
    recurrence_parent: template.id,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    deleted_by: null,
    payers: (template.payers || []).map((p) => ({ ...p })),
    splits: (template.splits || []).map((s) => ({ ...s })),
    items: (template.items || []).map((it, i) => ({ ...it, id: deterministicUuid(`${id}:item:${i}`) })),
  }
}
