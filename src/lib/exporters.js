// CSV exports and a file-saving helper that works inside an installed iOS PWA
// (where <a download> is unreliable): it prefers the share sheet, which offers
// "Save to Files", and falls back to a normal download.
import { expenseNets, rateToBase } from './balances.js'
import { fromMinor, roundMoney, toMinor } from './money.js'
import { groupMembers, groupExpenses, groupSettlements, meIn } from './selectors.js'

export function csvEscape(v) {
  if (v == null) return ''
  let s = String(v)
  // Neutralise spreadsheet formulas (CSV injection) without touching numbers like -12.5.
  if (/^[=+\-@\t\r]/.test(s) && !Number.isFinite(Number(s))) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCSV(rows) {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n'
}

/** Splitwise-style wide ledger for one group: one column per member with their net. */
export function groupLedgerCSV(state, groupId) {
  const g = state.groups[groupId]
  const base = g.base_currency
  const members = groupMembers(state, groupId, { includeRemoved: true })
  const header = ['Date', 'Description', 'Category', 'Cost', 'Currency', 'FX rate', `Cost (${base})`, 'Paid by', 'Split', 'Notes', ...members.map((m) => m.name)]
  const rows = [header]
  const name = (id) => state.members[id]?.name || '?'
  const entries = [
    ...groupExpenses(state, groupId).map((e) => ({ kind: 'expense', date: e.date, e })),
    ...groupSettlements(state, groupId).map((s) => ({ kind: 'payment', date: s.date, s })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  const totals = Object.fromEntries(members.map((m) => [m.id, 0]))
  for (const x of entries) {
    if (x.kind === 'expense') {
      const e = x.e
      const nets = expenseNets(e, base)
      members.forEach((m) => (totals[m.id] += nets[m.id] || 0))
      rows.push([
        e.date,
        e.description,
        e.category,
        e.amount,
        e.currency,
        rateToBase(e, base),
        roundMoney(e.amount * rateToBase(e, base), base),
        (e.payers || []).map((p) => `${name(p.member_id)} ${p.amount}`).join('; '),
        e.split_method,
        e.notes || '',
        ...members.map((m) => fromMinor(nets[m.id] || 0, base)),
      ])
    } else {
      const s = x.s
      const amt = Number(s.amount)
      if (s.from_member in totals) totals[s.from_member] += toMinor(amt, base)
      if (s.to_member in totals) totals[s.to_member] -= toMinor(amt, base)
      rows.push([
        s.date,
        `${name(s.from_member)} paid ${name(s.to_member)}`,
        'Payment',
        amt,
        s.currency || base,
        1,
        amt,
        name(s.from_member),
        'payment',
        s.note || '',
        ...members.map((m) => (m.id === s.from_member ? amt : m.id === s.to_member ? -amt : 0)),
      ])
    }
  }
  rows.push([])
  rows.push(['', 'Total balance', '', '', base, '', '', '', '', '', ...members.map((m) => fromMinor(totals[m.id], base))])
  return toCSV(rows)
}

/** Long-format ledger across every group, from the current user's point of view. */
export function allLedgersCSV(state, uid) {
  const rows = [['Date', 'Group', 'Type', 'Description', 'Category', 'Amount', 'Currency', 'FX rate', 'Base amount', 'Base currency', 'Paid by', 'Split method', 'Your net', 'Notes']]
  const name = (id) => state.members[id]?.name || '?'
  for (const g of Object.values(state.groups)) {
    const base = g.base_currency
    const me = meIn(state, g.id, uid)
    for (const e of groupExpenses(state, g.id)) {
      const nets = expenseNets(e, base)
      rows.push([
        e.date, g.name, 'expense', e.description, e.category, e.amount, e.currency, rateToBase(e, base),
        roundMoney(e.amount * rateToBase(e, base), base), base,
        (e.payers || []).map((p) => name(p.member_id)).join(' + '), e.split_method,
        me ? fromMinor(nets[me.id] || 0, base) : '', e.notes || '',
      ])
    }
    for (const s of groupSettlements(state, g.id)) {
      const mine = me ? (s.from_member === me.id ? Number(s.amount) : s.to_member === me.id ? -Number(s.amount) : 0) : ''
      rows.push([s.date, g.name, 'payment', `${name(s.from_member)} paid ${name(s.to_member)}`, 'Payment', s.amount, s.currency || base, 1, s.amount, base, name(s.from_member), 'payment', mine, s.note || ''])
    }
  }
  const [head, ...body] = rows
  body.sort((a, b) => String(b[0]).localeCompare(String(a[0])))
  return toCSV([head, ...body])
}

export function safeFileName(s) {
  return String(s || 'export').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'export'
}

/** Save a text file. Returns 'shared' | 'downloaded' | 'cancelled'. */
export async function saveFile(filename, content, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime })
  try {
    const file = new File([blob], filename, { type: mime })
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: filename })
      return 'shared'
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled'
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'downloaded'
}
