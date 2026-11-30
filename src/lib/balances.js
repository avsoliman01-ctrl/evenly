// Balances, pairwise debts and min-cash-flow debt simplification.
// Everything returned here is in integer minor units of the group's base currency.
import { allocate, fromMinor, toMinor } from './money.js'

const add = (obj, k, v) => {
  obj[k] = (obj[k] || 0) + v
}

/** Rate that converts the expense currency into the group base currency. */
export function rateToBase(record, base) {
  const cur = record.currency || base
  if (cur === base) return 1
  const r = Number(record.fx_rate)
  return Number.isFinite(r) && r > 0 ? r : 1
}

/** Expense total in base minor units. */
export function baseAmountMinor(expense, base) {
  return toMinor(Number(expense.amount) * rateToBase(expense, base), base)
}

/** Convert a single amount (major units, expense currency) to base minor units. */
export function toBaseMinor(amount, record, base) {
  return toMinor(Number(amount) * rateToBase(record, base), base)
}

/**
 * Net effect of one expense on each member: what they paid minus what they owe,
 * converted to base currency. The result always sums to exactly zero.
 */
export function expenseNets(expense, base) {
  const cur = expense.currency || base
  const rate = rateToBase(expense, base)
  const orig = {}
  for (const p of expense.payers || []) add(orig, p.member_id, toMinor(p.amount, cur))
  for (const s of expense.splits || []) add(orig, s.member_id, -toMinor(s.amount, cur))
  const ids = Object.keys(orig).filter((id) => orig[id] !== 0)
  const nets = {}
  for (const id of ids) nets[id] = toMinor(fromMinor(orig[id], cur) * rate, base)
  const residue = -ids.reduce((a, id) => a + nets[id], 0)
  if (residue !== 0 && ids.length) {
    const target = [...ids].sort((a, b) => Math.abs(nets[b]) - Math.abs(nets[a]) || (a < b ? -1 : 1))[0]
    nets[target] += residue
  }
  for (const id of Object.keys(nets)) if (nets[id] === 0) delete nets[id]
  return nets
}

/** A payment of `amount` from `from_member` to `to_member`. */
export function settlementNets(s, base) {
  const amt = toBaseMinor(s.amount, s, base)
  return { [s.from_member]: amt, [s.to_member]: -amt }
}

/** Greedy min-cash-flow: at most n-1 transfers that clear every balance. */
export function simplifyDebts(nets) {
  const cred = []
  const debt = []
  for (const [id, v] of Object.entries(nets)) {
    if (v > 0) cred.push({ id, amt: v })
    else if (v < 0) debt.push({ id, amt: -v })
  }
  const byAmt = (a, b) => b.amt - a.amt || (a.id < b.id ? -1 : 1)
  const out = []
  while (cred.length && debt.length) {
    cred.sort(byAmt)
    debt.sort(byAmt)
    const c = cred[0]
    const d = debt[0]
    const amt = Math.min(c.amt, d.amt)
    out.push({ from: d.id, to: c.id, amount: amt })
    c.amt -= amt
    d.amt -= amt
    if (c.amt === 0) cred.shift()
    if (d.amt === 0) debt.shift()
  }
  return out
}

/**
 * Full balance picture for a group.
 * @returns {{ nets: Record<string, number>, pairwise: Debt[], simplified: Debt[], debts: Debt[], totalSpent: number }}
 *   Debt = { from, to, amount } (amount in base minor units; `from` owes `to`)
 */
export function groupBalances(group, expenses, settlements) {
  const base = group.base_currency || 'USD'
  const nets = {}
  const M = {} // M[a][b] = amount a owes b, before netting pairs
  const owe = (a, b, v) => {
    if (!v || a === b) return
    M[a] = M[a] || {}
    M[a][b] = (M[a][b] || 0) + v
  }
  let totalSpent = 0

  for (const e of expenses) {
    if (e.deleted_at || e.group_id !== group.id) continue
    totalSpent += baseAmountMinor(e, base)
    const en = expenseNets(e, base)
    for (const [id, v] of Object.entries(en)) add(nets, id, v)
    const creditors = Object.keys(en).filter((id) => en[id] > 0).sort()
    const debtors = Object.keys(en).filter((id) => en[id] < 0).sort()
    const weights = creditors.map((id) => en[id])
    for (const d of debtors) {
      allocate(-en[d], weights).forEach((part, k) => owe(d, creditors[k], part))
    }
  }

  for (const s of settlements) {
    if (s.deleted_at || s.group_id !== group.id) continue
    const amt = toBaseMinor(s.amount, s, base)
    add(nets, s.from_member, amt)
    add(nets, s.to_member, -amt)
    // Paying someone is like them owing you that amount back.
    owe(s.to_member, s.from_member, amt)
  }

  for (const id of Object.keys(nets)) if (nets[id] === 0) delete nets[id]

  const pairwise = []
  const ids = [...new Set([...Object.keys(M), ...Object.values(M).flatMap((o) => Object.keys(o))])].sort()
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]
      const b = ids[j]
      const x = (M[a]?.[b] || 0) - (M[b]?.[a] || 0)
      if (x > 0) pairwise.push({ from: a, to: b, amount: x })
      else if (x < 0) pairwise.push({ from: b, to: a, amount: -x })
    }
  }
  pairwise.sort((p, q) => q.amount - p.amount)

  const simplified = simplifyDebts(nets)
  return {
    base,
    nets,
    pairwise,
    simplified,
    debts: group.simplify_debts ? simplified : pairwise,
    totalSpent,
  }
}

/** How a member is involved in one expense (base minor units). */
export function memberInvolvement(expense, memberId, base) {
  const nets = expenseNets(expense, base)
  const rate = rateToBase(expense, base)
  const paid = (expense.payers || []).filter((p) => p.member_id === memberId).reduce((a, p) => a + Number(p.amount), 0)
  const share = (expense.splits || []).filter((s) => s.member_id === memberId).reduce((a, s) => a + Number(s.amount), 0)
  return {
    net: nets[memberId] || 0,
    paid: toMinor(paid * rate, base),
    share: toMinor(share * rate, base),
  }
}
