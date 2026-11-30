// Read-only views over the state used by the screens.
import { groupBalances } from './balances.js'

const byCreated = (a, b) => (a.created_at || '').localeCompare(b.created_at || '') || (a.name || '').localeCompare(b.name || '')

export function groupsList(state, { archived = false } = {}) {
  return Object.values(state.groups)
    .filter((g) => !!g.archived === archived)
    .sort((a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || ''))
}

/** Members of a group in a stable order; pass `uid` to list the current user first. */
export function groupMembers(state, groupId, { includeRemoved = false, uid = null } = {}) {
  return Object.values(state.members)
    .filter((m) => m.group_id === groupId && (includeRemoved || !m.removed))
    .sort((a, b) => (uid ? (b.user_id === uid) - (a.user_id === uid) : 0) || byCreated(a, b))
}

export function meIn(state, groupId, uid) {
  if (!uid) return null
  return Object.values(state.members).find((m) => m.group_id === groupId && m.user_id === uid) || null
}

export function groupExpenses(state, groupId, { includeDeleted = false } = {}) {
  return Object.values(state.expenses)
    .filter((e) => e.group_id === groupId && (includeDeleted || !e.deleted_at))
    .sort(byDateDesc)
}

export function groupSettlements(state, groupId, { includeDeleted = false } = {}) {
  return Object.values(state.settlements)
    .filter((s) => s.group_id === groupId && (includeDeleted || !s.deleted_at))
    .sort(byDateDesc)
}

export function byDateDesc(a, b) {
  return (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || '')
}

export function balancesFor(state, groupId) {
  const g = state.groups[groupId]
  if (!g) return null
  return groupBalances(g, groupExpenses(state, groupId), groupSettlements(state, groupId))
}

/** Per-group summary from the current user's point of view. Amounts in base minor units. */
export function userGroupSummaries(state, uid) {
  return Object.values(state.groups).map((group) => {
    const me = meIn(state, group.id, uid)
    const bal = balancesFor(state, group.id)
    const myNet = me ? bal.nets[me.id] || 0 : 0
    const myDebts = me
      ? bal.debts
          .filter((d) => d.from === me.id || d.to === me.id)
          .map((d) => ({ other: d.from === me.id ? d.to : d.from, amount: d.amount, dir: d.from === me.id ? 'owe' : 'owed' }))
      : []
    return { group, me, bal, myNet, myDebts, currency: group.base_currency }
  })
}

/** { USD: { owe, owed, net } } in minor units. */
export function totalsByCurrency(summaries) {
  const out = {}
  for (const s of summaries) {
    const t = (out[s.currency] ||= { owe: 0, owed: 0, net: 0 })
    for (const d of s.myDebts) {
      if (d.dir === 'owe') t.owe += d.amount
      else t.owed += d.amount
    }
    t.net = t.owed - t.owe
  }
  return out
}

/** Stable identity for a person across groups. */
export function personKey(m) {
  if (m.user_id) return `u:${m.user_id}`
  if (m.email) return `e:${m.email.trim().toLowerCase()}`
  return `n:${(m.name || '').trim().toLowerCase()}`
}

/**
 * Everyone you share a group with, with what they owe you (positive) or you
 * owe them (negative), per currency and per group.
 */
export function friendsSummary(state, uid) {
  const summaries = userGroupSummaries(state, uid)
  const friends = new Map()
  for (const s of summaries) {
    if (!s.me) continue
    for (const m of groupMembers(state, s.group.id, { includeRemoved: true })) {
      if (m.id === s.me.id) continue
      const key = personKey(m)
      let net = 0
      for (const d of s.myDebts) if (d.other === m.id) net += d.dir === 'owed' ? d.amount : -d.amount
      if (m.removed && !net) continue
      const f = friends.get(key) || { key, name: m.name, color: m.color, avatar: m.avatar, email: m.email, byCurrency: {}, groups: [] }
      if (!s.group.archived || net) {
        f.byCurrency[s.currency] = (f.byCurrency[s.currency] || 0) + net
        f.groups.push({ group: s.group, member: m, me: s.me, net, currency: s.currency })
      }
      friends.set(key, f)
    }
  }
  return [...friends.values()]
    .filter((f) => f.groups.length)
    .map((f) => ({ ...f, byCurrency: Object.fromEntries(Object.entries(f.byCurrency).filter(([, v]) => v !== 0)) }))
    .sort((a, b) => Object.keys(b.byCurrency).length - Object.keys(a.byCurrency).length || a.name.localeCompare(b.name))
}

export function memberName(state, memberId, meId) {
  if (memberId && memberId === meId) return 'You'
  return state.members[memberId]?.name || 'Someone'
}

/** Name of whoever made a change, from their auth user id, within a group. */
export function actorName(state, groupId, userId, uid) {
  if (!userId) return 'Someone'
  if (userId === uid) return 'You'
  const m = Object.values(state.members).find((x) => x.group_id === groupId && x.user_id === userId)
  return m?.name || 'Someone'
}
