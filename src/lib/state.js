// The app state is four maps keyed by id. Every change is expressed as an
// "op" that is (1) applied locally right away (optimistic UI) and (2) sent to
// the database service. applyOp is pure and idempotent, so pending ops can be
// replayed on top of any fresh server snapshot.
import { uuid, isUuid } from './ids.js'

export const emptyState = () => ({ groups: {}, members: {}, expenses: {}, settlements: {} })

export function fromArrays({ groups = [], members = [], expenses = [], settlements = [] } = {}) {
  const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]))
  return { groups: byId(groups), members: byId(members), expenses: byId(expenses), settlements: byId(settlements) }
}

export function toArrays(state) {
  return {
    groups: Object.values(state.groups),
    members: Object.values(state.members),
    expenses: Object.values(state.expenses),
    settlements: Object.values(state.settlements),
  }
}

export function makeOp(type, payload, by) {
  return { id: uuid(), type, payload, at: new Date().toISOString(), by: by || null, status: 'pending', attempts: 0 }
}

const omit = (obj, pred) => Object.fromEntries(Object.entries(obj).filter(([, v]) => !pred(v)))

export function applyOp(state, op) {
  const p = op.payload
  switch (op.type) {
    case 'group.create': {
      const members = { ...state.members }
      for (const m of p.members || []) members[m.id] = m
      return { ...state, groups: { ...state.groups, [p.group.id]: p.group }, members }
    }
    case 'group.update': {
      const g = state.groups[p.id]
      if (!g) return state
      return { ...state, groups: { ...state.groups, [p.id]: { ...g, ...p.patch, updated_at: op.at } } }
    }
    case 'group.delete': {
      const gone = (r) => r.group_id === p.id
      return {
        groups: omit(state.groups, (g) => g.id === p.id),
        members: omit(state.members, gone),
        expenses: omit(state.expenses, gone),
        settlements: omit(state.settlements, gone),
      }
    }
    case 'member.upsert':
      return { ...state, members: { ...state.members, [p.id]: { ...(state.members[p.id] || {}), ...p } } }
    case 'expense.save':
      return { ...state, expenses: { ...state.expenses, [p.id]: p } }
    case 'expense.delete':
    case 'expense.restore': {
      const e = state.expenses[p.id]
      if (!e) return state
      const deleted = op.type === 'expense.delete'
      return {
        ...state,
        expenses: {
          ...state.expenses,
          [p.id]: { ...e, deleted_at: deleted ? op.at : null, deleted_by: deleted ? op.by : null, updated_at: op.at },
        },
      }
    }
    case 'settlement.save':
      return { ...state, settlements: { ...state.settlements, [p.id]: p } }
    case 'settlement.delete': {
      const s = state.settlements[p.id]
      if (!s) return state
      return { ...state, settlements: { ...state.settlements, [p.id]: { ...s, deleted_at: op.at, deleted_by: op.by } } }
    }
    default:
      return state
  }
}

export function applyOps(state, ops) {
  return ops.reduce((s, op) => (op.status === 'failed' ? s : applyOp(s, op)), state)
}

// ---------------------------------------------------------------- backups --

export const BACKUP_VERSION = 1

export function buildBackup(state, { userId, mode }) {
  return {
    app: 'evenly',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    userId,
    mode,
    data: toArrays(state),
  }
}

export function parseBackup(text) {
  let j
  try {
    j = JSON.parse(text)
  } catch {
    throw new Error('That file isn’t valid JSON.')
  }
  if (!j || j.app !== 'evenly' || !j.data) throw new Error('That file isn’t an Evenly backup.')
  const d = j.data
  for (const k of ['groups', 'members', 'expenses', 'settlements']) {
    if (!Array.isArray(d[k])) throw new Error(`Backup is missing “${k}”.`)
  }
  const bad = [...d.groups, ...d.members, ...d.expenses, ...d.settlements].find((r) => !isUuid(r.id))
  if (bad) throw new Error('Backup contains records with invalid ids.')
  return j
}

/**
 * Ops that merge a backup into the current state.
 * - Groups that don't exist yet are created; the backup owner becomes the
 *   current user, other people's account links are cleared (they can re-join
 *   with the invite code or by signing in with the member's email).
 * - Expenses and settlements are upserted by id (re-importing is harmless).
 */
export function opsFromBackup(backup, current, uid) {
  const d = backup.data
  const ops = []
  const mapUser = (u) => (u && u === backup.userId ? uid : null)
  const membersByGroup = {}
  for (const m of d.members) (membersByGroup[m.group_id] ||= []).push(m)

  for (const g of d.groups) {
    const ms = membersByGroup[g.id] || []
    if (!current.groups[g.id]) {
      const members = ms.map((m) => ({ ...m, user_id: mapUser(m.user_id) }))
      if (!members.some((m) => m.user_id === uid) && members.length) members[0] = { ...members[0], user_id: uid }
      ops.push(makeOp('group.create', { group: { ...g, created_by: uid }, members }, uid))
    } else {
      for (const m of ms) if (!current.members[m.id]) ops.push(makeOp('member.upsert', { ...m, user_id: null }, uid))
    }
  }
  for (const e of d.expenses) ops.push(makeOp('expense.save', e, uid))
  for (const s of d.settlements) ops.push(makeOp('settlement.save', s, uid))
  return ops
}
