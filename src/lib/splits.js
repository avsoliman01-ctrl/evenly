// Turns the inputs of the expense form into exact per-member amounts.
// Every function here is pure and works in minor units internally.
import { allocate, fromMinor, parseAmount, toMinor, formatMinor } from './money.js'

export const SPLIT_METHODS = [
  { id: 'equal', label: 'Equally', short: '=' },
  { id: 'exact', label: 'Exact amounts', short: '1.23' },
  { id: 'percent', label: 'Percentages', short: '%' },
  { id: 'shares', label: 'Shares', short: '×' },
  { id: 'itemized', label: 'Itemized', short: 'Items' },
]

const num = (v) => {
  const n = parseAmount(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * Totals for an itemized receipt.
 * items: [{ name, price, member_ids: [] }], tax, tip in major units.
 * Each item is split equally between its members; tax and tip are spread in
 * proportion to each member's item subtotal.
 */
export function computeItemized({ items = [], tax = 0, tip = 0, memberOrder = [], currency = 'USD' }) {
  const order = (ids) => [...ids].sort((a, b) => idx(memberOrder, a) - idx(memberOrder, b))
  const subtotal = {}
  let itemsMinor = 0
  const problems = []
  items.forEach((item, i) => {
    const price = toMinor(num(item.price), currency)
    if (!price) return
    itemsMinor += price
    const sorted = order(item.member_ids || [])
    if (sorted.length === 0) {
      problems.push(`“${item.name || `Item ${i + 1}`}” isn’t assigned to anyone`)
      return
    }
    // Rotate who absorbs the leftover cent from item to item, so on a long receipt
    // it evens out instead of always landing on the first person.
    const r = i % sorted.length
    const ids = [...sorted.slice(r), ...sorted.slice(0, r)]
    allocate(price, ids.map(() => 1)).forEach((part, k) => {
      subtotal[ids[k]] = (subtotal[ids[k]] || 0) + part
    })
  })
  const taxMinor = toMinor(num(tax), currency)
  const tipMinor = toMinor(num(tip), currency)
  const ids = order(Object.keys(subtotal))
  const weights = ids.map((id) => subtotal[id])
  const taxParts = allocate(taxMinor, weights)
  const tipParts = allocate(tipMinor, weights)
  const perMember = {}
  ids.forEach((id, k) => {
    perMember[id] = { subtotal: subtotal[id], tax: taxParts[k], tip: tipParts[k], total: subtotal[id] + taxParts[k] + tipParts[k] }
  })
  if (items.length && !itemsMinor) problems.push('Add a price to at least one item')
  if ((taxMinor || tipMinor) && !ids.length) problems.push('Assign items before adding tax or tip')
  return {
    itemsMinor,
    taxMinor,
    tipMinor,
    totalMinor: itemsMinor + taxMinor + tipMinor,
    perMember,
    problems,
  }
}

function idx(list, id) {
  const i = list.indexOf(id)
  return i === -1 ? 1e9 : i
}

/**
 * Compute splits.
 * @param {object} p
 * @param {'equal'|'exact'|'percent'|'shares'|'itemized'} p.method
 * @param {number} p.total            expense total in major units (ignored for itemized)
 * @param {string} p.currency
 * @param {string[]} p.memberIds      all selectable members, in display order
 * @param {Record<string, boolean>} p.included   equal: who is in
 * @param {Record<string, string|number>} p.values exact/percent/shares inputs
 * @param {object} p.itemized         { items, tax, tip }
 * @returns {{ splits: {member_id, amount, value}[], totalMinor: number, error: string|null, remainingMinor: number }}
 */
export function computeSplits({ method, total, currency = 'USD', memberIds = [], included = {}, values = {}, itemized }) {
  if (method === 'itemized') {
    const r = computeItemized({ ...(itemized || {}), memberOrder: memberIds, currency })
    const splits = memberIds
      .filter((id) => r.perMember[id] && r.perMember[id].total)
      .map((id) => ({ member_id: id, amount: fromMinor(r.perMember[id].total, currency), value: fromMinor(r.perMember[id].subtotal, currency) }))
    let error = r.problems[0] || null
    if (!error && !r.totalMinor) error = 'Add at least one item'
    return { splits, totalMinor: r.totalMinor, error, remainingMinor: 0, itemized: r }
  }

  const totalMinor = toMinor(num(total), currency)
  if (totalMinor <= 0) {
    return { splits: [], totalMinor, error: 'Enter an amount', remainingMinor: 0 }
  }

  if (method === 'equal') {
    const ids = memberIds.filter((id) => included[id])
    if (!ids.length) return { splits: [], totalMinor, error: 'Pick at least one person', remainingMinor: 0 }
    const parts = allocate(totalMinor, ids.map(() => 1))
    return {
      splits: ids.map((id, k) => ({ member_id: id, amount: fromMinor(parts[k], currency), value: 1 })),
      totalMinor,
      error: null,
      remainingMinor: 0,
    }
  }

  if (method === 'exact') {
    const entries = memberIds.map((id) => [id, toMinor(num(values[id]), currency)])
    const sum = entries.reduce((a, [, v]) => a + v, 0)
    const remainingMinor = totalMinor - sum
    const splits = entries
      .filter(([, v]) => v !== 0)
      .map(([id, v]) => ({ member_id: id, amount: fromMinor(v, currency), value: fromMinor(v, currency) }))
    let error = null
    if (entries.some(([, v]) => v < 0)) error = 'Amounts can’t be negative'
    else if (remainingMinor !== 0)
      error = remainingMinor > 0 ? `${formatMinor(remainingMinor, currency)} left to assign` : `${formatMinor(-remainingMinor, currency)} over the total`
    return { splits, totalMinor, error, remainingMinor }
  }

  if (method === 'percent') {
    const pct = memberIds.map((id) => num(values[id]))
    const sumPct = pct.reduce((a, b) => a + b, 0)
    let error = null
    if (pct.some((p) => p < 0)) error = 'Percentages can’t be negative'
    else if (Math.abs(sumPct - 100) > 0.001) error = `Percentages add up to ${round2(sumPct)}%, not 100%`
    const parts = allocate(totalMinor, pct)
    const splits = memberIds
      .map((id, k) => ({ member_id: id, amount: fromMinor(parts[k], currency), value: pct[k] }))
      .filter((s) => s.value > 0)
    return { splits, totalMinor, error, remainingMinor: 0, remainingPct: round2(100 - sumPct) }
  }

  if (method === 'shares') {
    const shares = memberIds.map((id) => num(values[id]))
    const sum = shares.reduce((a, b) => a + b, 0)
    let error = null
    if (shares.some((s) => s < 0)) error = 'Shares can’t be negative'
    else if (sum <= 0) error = 'Give at least one person a share'
    const parts = allocate(totalMinor, shares)
    const splits = memberIds
      .map((id, k) => ({ member_id: id, amount: fromMinor(parts[k], currency), value: shares[k] }))
      .filter((s) => s.value > 0)
    return { splits, totalMinor, error, remainingMinor: 0 }
  }

  return { splits: [], totalMinor, error: 'Unknown split method', remainingMinor: 0 }
}

/**
 * Payers: single payer pays everything, or several payers with amounts.
 * Returns { payers: [{member_id, amount}], error }.
 */
export function computePayers({ mode, payerId, amounts = {}, total, currency = 'USD', memberIds = [] }) {
  const totalMinor = toMinor(num(total), currency)
  if (mode !== 'multiple') {
    if (!payerId) return { payers: [], error: 'Choose who paid', remainingMinor: 0 }
    return { payers: [{ member_id: payerId, amount: fromMinor(totalMinor, currency) }], error: null, remainingMinor: 0 }
  }
  const entries = memberIds.map((id) => [id, toMinor(num(amounts[id]), currency)]).filter(([, v]) => v !== 0)
  const sum = entries.reduce((a, [, v]) => a + v, 0)
  const remainingMinor = totalMinor - sum
  let error = null
  if (entries.some(([, v]) => v < 0)) error = 'Paid amounts can’t be negative'
  else if (!entries.length) error = 'Enter how much each person paid'
  else if (remainingMinor !== 0)
    error = remainingMinor > 0 ? `${formatMinor(remainingMinor, currency)} of the bill isn’t paid by anyone` : `Payers add up to ${formatMinor(-remainingMinor, currency)} too much`
  return { payers: entries.map(([id, v]) => ({ member_id: id, amount: fromMinor(v, currency) })), error, remainingMinor }
}

/** Values to pre-fill the split editor from a group's saved default split. */
export function defaultSplitInputs(group, memberIds) {
  const ds = group?.default_split
  const included = Object.fromEntries(memberIds.map((id) => [id, true]))
  if (!ds || !ds.method || ds.method === 'equal') {
    if (ds?.values) memberIds.forEach((id) => (included[id] = ds.values[id] !== 0))
    return { method: 'equal', included, values: {} }
  }
  const values = {}
  memberIds.forEach((id) => {
    const v = ds.values?.[id]
    values[id] = v == null ? '' : String(v)
  })
  return { method: ds.method, included, values }
}

function round2(n) {
  return Math.round(n * 100) / 100
}
