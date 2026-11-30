// Sample data for the isolated demo sandbox. It never touches the cloud.
import { uuid } from './ids.js'
import { addDays, addMonths, todayISO } from './dates.js'
import { computeSplits } from './splits.js'
import { emptyState } from './state.js'

export function buildSampleData(uid) {
  const now = new Date().toISOString()
  const today = todayISO()
  const state = emptyState()
  let seq = 0
  const mk = (gid, name, color, avatar, user_id = null, email = null) => {
    const created_at = new Date(Date.now() + seq++).toISOString() // keeps members in the order added
    const m = { id: uuid(), group_id: gid, user_id, name, email, color, avatar, removed: false, created_at, updated_at: now }
    state.members[m.id] = m
    return m
  }
  const group = (name, type, base, extra = {}) => {
    const g = {
      id: uuid(), name, type, base_currency: base, simplify_debts: true, default_split: null, archived: false,
      invite_code: null, created_by: uid, created_at: now, updated_at: now, ...extra,
    }
    state.groups[g.id] = g
    return g
  }
  const expense = (g, ids, { description, amount, currency = g.base_currency, fx_rate = 1, category, date, payers, method = 'equal', values, included, itemized, notes = '', recurrence = 'none' }) => {
    const r = computeSplits({ method, total: amount, currency, memberIds: ids, included: included || Object.fromEntries(ids.map((i) => [i, true])), values, itemized })
    const total = method === 'itemized' ? r.totalMinor / 100 : amount
    const e = {
      id: uuid(), group_id: g.id, description, amount: total, currency, fx_rate, category, date, notes,
      split_method: method,
      split_meta: itemized ? { tax: itemized.tax, tip: itemized.tip } : null,
      recurrence, recurrence_next: recurrence !== 'none' ? addMonths(date, 1) : null, recurrence_parent: null,
      payers: payers.length === 1 ? [{ member_id: payers[0], amount: total }] : payers,
      splits: r.splits,
      items: (itemized?.items || []).map((it, i) => ({ id: uuid(), name: it.name, price: it.price, member_ids: it.member_ids, position: i })),
      created_by: uid, created_at: now, updated_by: uid, updated_at: now, deleted_at: null, deleted_by: null,
    }
    state.expenses[e.id] = e
    return e
  }

  // --- Apartment: rent with a saved default split (shares), recurring bills.
  const home = group('Apartment 4B', 'home', 'USD')
  const hYou = mk(home.id, 'You', '#10b981', '🦊', uid)
  const hSam = mk(home.id, 'Sam', '#6366f1', '🐼', null, 'sam@example.com')
  const hAlex = mk(home.id, 'Alex', '#f59e0b', '🦁', null, 'alex@example.com')
  const H = [hYou.id, hSam.id, hAlex.id]
  home.default_split = { method: 'shares', values: { [hYou.id]: 2, [hSam.id]: 1, [hAlex.id]: 1 } }
  const rentDay = addMonths(today, -2).slice(0, 8) + '01'
  expense(home, H, { description: 'Rent', amount: 2400, category: 'lodging', date: rentDay, payers: [hYou.id], method: 'shares', values: { [hYou.id]: 2, [hSam.id]: 1, [hAlex.id]: 1 }, recurrence: 'monthly', notes: 'Bigger room = 2 shares' })
  expense(home, H, { description: 'Electricity', amount: 96.4, category: 'utilities', date: addDays(today, -40), payers: [hSam.id] })
  expense(home, H, { description: 'Internet', amount: 60, category: 'utilities', date: addDays(today, -33), payers: [hAlex.id] })
  expense(home, H, {
    description: 'Costco run', amount: 0, category: 'groceries', date: addDays(today, -12), payers: [hSam.id], method: 'itemized',
    itemized: {
      items: [
        { name: 'Paper towels', price: 21.99, member_ids: H },
        { name: 'Coffee beans', price: 18.49, member_ids: [hYou.id, hAlex.id] },
        { name: 'Protein bars', price: 24.99, member_ids: [hSam.id] },
        { name: 'Olive oil', price: 15.79, member_ids: H },
      ],
      tax: 6.42,
      tip: 0,
    },
  })
  expense(home, H, { description: 'Cleaning supplies', amount: 32.15, category: 'groceries', date: addDays(today, -5), payers: [hYou.id], method: 'exact', values: { [hYou.id]: 12.15, [hSam.id]: 10, [hAlex.id]: 10 } })
  const s1 = { id: uuid(), group_id: home.id, from_member: hAlex.id, to_member: hYou.id, amount: 300, currency: 'USD', fx_rate: 1, date: addDays(today, -20), note: 'Venmo', created_by: uid, created_at: now, updated_at: now, deleted_at: null }
  state.settlements[s1.id] = s1

  // --- Trip: USD base with EUR expenses, multiple payers, percentages.
  const trip = group('Lisbon trip', 'trip', 'USD', { simplify_debts: true })
  const tYou = mk(trip.id, 'You', '#10b981', '🦊', uid)
  const tSam = mk(trip.id, 'Sam', '#6366f1', '🐼', null, 'sam@example.com')
  const tAlex = mk(trip.id, 'Alex', '#f59e0b', '🦁', null, 'alex@example.com')
  const T = [tYou.id, tSam.id, tAlex.id]
  expense(trip, T, { description: 'Airbnb Alfama', amount: 840, currency: 'EUR', fx_rate: 1.08, category: 'lodging', date: addDays(today, -26), payers: [{ member_id: tYou.id, amount: 500 }, { member_id: tSam.id, amount: 340 }] })
  expense(trip, T, { description: 'Pastéis de nata', amount: 13.5, currency: 'EUR', fx_rate: 1.08, category: 'food', date: addDays(today, -25), payers: [tAlex.id] })
  expense(trip, T, { description: 'Dinner at Time Out Market', amount: 96, currency: 'EUR', fx_rate: 1.08, category: 'food', date: addDays(today, -24), payers: [tSam.id], method: 'percent', values: { [tYou.id]: 40, [tSam.id]: 30, [tAlex.id]: 30 } })
  expense(trip, T, { description: 'Tram 28 + Sintra train', amount: 42, currency: 'EUR', fx_rate: 1.08, category: 'transport', date: addDays(today, -23), payers: [tYou.id] })
  expense(trip, T, { description: 'Fado show', amount: 75, currency: 'EUR', fx_rate: 1.08, category: 'entertainment', date: addDays(today, -23), payers: [tAlex.id], included: { [tYou.id]: true, [tAlex.id]: true } })
  expense(trip, T, { description: 'Flights (booked in USD)', amount: 1260, category: 'transport', date: addDays(today, -60), payers: [tSam.id] })

  // --- Couple-style group with two of you.
  const dates = group('Date nights', 'couple', 'USD', { simplify_debts: false })
  const dYou = mk(dates.id, 'You', '#10b981', '🦊', uid)
  const dSam = mk(dates.id, 'Sam', '#6366f1', '🐼', null, 'sam@example.com')
  const D = [dYou.id, dSam.id]
  expense(dates, D, { description: 'Sushi', amount: 88.2, category: 'food', date: addDays(today, -9), payers: [dSam.id] })
  expense(dates, D, { description: 'Movie tickets', amount: 31, category: 'entertainment', date: addDays(today, -3), payers: [dYou.id] })

  return state
}
