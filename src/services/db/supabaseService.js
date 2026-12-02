// A DataService backed by Supabase (Postgres + Auth + Realtime).
// See schema.sql for the tables, RLS policies and RPC functions it relies on.
import { createClient } from '@supabase/supabase-js'
import { fromArrays } from '../../lib/state.js'

const TABLES = ['groups', 'group_members', 'expenses', 'settlements']
const PAGE = 1000

const GROUP_COLS = ['id', 'name', 'type', 'base_currency', 'simplify_debts', 'default_split', 'archived', 'created_by']
const GROUP_PATCH_COLS = ['name', 'type', 'base_currency', 'simplify_debts', 'default_split', 'archived']
const MEMBER_COLS = ['id', 'group_id', 'user_id', 'name', 'email', 'color', 'avatar', 'aliases', 'removed']
const SETTLEMENT_COLS = ['id', 'group_id', 'from_member', 'to_member', 'amount', 'currency', 'fx_rate', 'date', 'note', 'deleted_at']

const pick = (obj, cols) => Object.fromEntries(cols.filter((c) => obj[c] !== undefined).map((c) => [c, obj[c]]))
const num = (v) => (v == null ? v : Number(v))

/** Error that the sync engine understands: `network` errors are retried later. */
export class SyncError extends Error {
  constructor(message, { network = false, code } = {}) {
    super(message)
    this.network = network
    this.code = code
  }
}

function wrap(error) {
  if (error instanceof SyncError) return error
  const msg = error?.message || String(error)
  const code = error?.code
  const network =
    (!code && /fetch|network|load failed|timed? ?out|connection|offline|aborted/i.test(msg)) ||
    code === 'PGRST301' || // JWT expired: refresh and retry
    error?.status === 401
  let friendly = msg
  if (code === '42501' || /row-level security/i.test(msg)) friendly = 'You don’t have access to change this (are you a member of this group?)'
  if (code === '23503') friendly = 'This refers to something that no longer exists.'
  if (code === 'PGRST204' || /could not find the .* column/i.test(msg))
    friendly = 'The database needs an update: run the latest schema.sql in the Supabase SQL Editor, then tap Retry.'
  return new SyncError(friendly, { network, code })
}

async function call(promise) {
  let res
  try {
    res = await promise
  } catch (e) {
    throw wrap(e)
  }
  if (res.error) throw wrap(res.error)
  return res.data
}

function normExpense(e) {
  const { expense_payers, expense_splits, expense_items, ...rest } = e
  return {
    ...rest,
    amount: num(e.amount),
    fx_rate: num(e.fx_rate),
    payers: (expense_payers || []).map((p) => ({ member_id: p.member_id, amount: num(p.amount) })),
    splits: (expense_splits || []).map((s) => ({ member_id: s.member_id, amount: num(s.amount), value: num(s.value) })),
    items: (expense_items || [])
      .map((i) => ({ id: i.id, name: i.name, price: num(i.price), member_ids: i.member_ids || [], position: i.position }))
      .sort((a, b) => a.position - b.position),
  }
}

function serializeExpense(e) {
  return {
    id: e.id,
    group_id: e.group_id,
    description: e.description,
    amount: e.amount,
    currency: e.currency,
    fx_rate: e.fx_rate,
    category: e.category,
    date: e.date,
    notes: e.notes || null,
    split_method: e.split_method,
    split_meta: e.split_meta || null,
    recurrence: e.recurrence || 'none',
    recurrence_next: e.recurrence_next || null,
    recurrence_parent: e.recurrence_parent || null,
    payers: e.payers.map((p) => ({ member_id: p.member_id, amount: p.amount })),
    splits: e.splits.map((s) => ({ member_id: s.member_id, amount: s.amount, value: s.value ?? null })),
    items: (e.items || []).map((it, i) => ({ id: it.id, name: it.name, price: Number(it.price) || 0, member_ids: it.member_ids || [], position: i })),
  }
}

export function createSupabaseService({ url, key }) {
  const sb = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'evenly-auth' },
    realtime: { params: { eventsPerSecond: 10 } },
  })
  let user = null
  const toUser = (u) =>
    u ? { id: u.id, email: u.email, name: u.user_metadata?.name || (u.email || '').split('@')[0] || 'Me' } : null
  const redirectTo = () => window.location.origin + window.location.pathname

  async function selectAll(table, columns) {
    const rows = []
    for (let from = 0; ; from += PAGE) {
      const data = await call(sb.from(table).select(columns).order('id').range(from, from + PAGE - 1))
      rows.push(...data)
      if (data.length < PAGE) break
    }
    return rows
  }

  async function updateOne(table, id, patch, what = 'record') {
    const data = await call(sb.from(table).update(patch).eq('id', id).select('id'))
    if (!data.length) throw new SyncError(`That ${what} no longer exists, or you can’t edit it.`)
  }

  return {
    kind: 'supabase',
    label: 'Cloud sync (Supabase)',
    isCloud: true,
    capabilities: { auth: true, invites: true, realtime: true, alerts: true },
    client: sb,

    async init() {
      const { data } = await sb.auth.getSession()
      user = toUser(data.session?.user)
      return user
    },
    getUser: () => user,
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        user = toUser(session?.user)
        // Defer so we never call Supabase from inside its own auth callback.
        setTimeout(() => cb(user, event), 0)
      })
      return () => data.subscription.unsubscribe()
    },

    // ---- auth
    async sendCode(email) {
      await call(sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: redirectTo() } }))
    },
    async verifyCode(email, token) {
      await call(sb.auth.verifyOtp({ email, token: token.trim(), type: 'email' }))
    },
    async signInWithPassword(email, password) {
      await call(sb.auth.signInWithPassword({ email, password }))
    },
    async signUp(email, password, name) {
      const data = await call(sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: redirectTo() } }))
      return { needsConfirmation: !data.session }
    },
    async signOut() {
      await sb.auth.signOut()
    },
    async updateProfile({ name }) {
      const data = await call(sb.auth.updateUser({ data: { name } }))
      user = toUser(data.user)
      return user
    },

    // ---- reads
    async fetchAll() {
      const [groups, members, expenses, settlements] = await Promise.all([
        selectAll('groups', '*'),
        selectAll('group_members', '*'),
        selectAll(
          'expenses',
          '*, expense_payers(member_id, amount), expense_splits(member_id, amount, value), expense_items(id, name, price, member_ids, position)',
        ),
        selectAll('settlements', '*'),
      ])
      return fromArrays({
        groups,
        members,
        expenses: expenses.map(normExpense),
        settlements: settlements.map((s) => ({ ...s, amount: num(s.amount), fx_rate: num(s.fx_rate) })),
      })
    },

    // ---- writes (one op at a time, each idempotent so retries are safe)
    async execute(op) {
      const p = op.payload
      switch (op.type) {
        case 'group.create': {
          const res = await sb.from('groups').insert(pick(p.group, GROUP_COLS))
          if (res.error && res.error.code !== '23505') throw wrap(res.error) // 23505 = already created by an earlier attempt
          if (p.members?.length) await call(sb.from('group_members').upsert(p.members.map((m) => pick(m, MEMBER_COLS)), { onConflict: 'id' }))
          return
        }
        case 'group.update':
          return updateOne('groups', p.id, pick(p.patch, GROUP_PATCH_COLS), 'group')
        case 'group.delete': {
          const data = await call(sb.from('groups').delete().eq('id', p.id).select('id'))
          if (!data.length) {
            const still = await call(sb.from('groups').select('id').eq('id', p.id))
            if (still.length) throw new SyncError('Only the person who created this group can delete it.')
          }
          return
        }
        case 'member.upsert':
          return void (await call(sb.from('group_members').upsert(pick(p, MEMBER_COLS), { onConflict: 'id' })))
        case 'expense.save':
          return void (await call(sb.rpc('save_expense', { p: serializeExpense(p) })))
        case 'expense.delete':
          return updateOne('expenses', p.id, { deleted_at: op.at }, 'expense')
        case 'expense.restore':
          return updateOne('expenses', p.id, { deleted_at: null }, 'expense')
        case 'settlement.save':
          return void (await call(sb.from('settlements').upsert(pick(p, SETTLEMENT_COLS), { onConflict: 'id' })))
        case 'settlement.delete':
          return updateOne('settlements', p.id, { deleted_at: op.at }, 'payment')
        default:
          throw new SyncError(`Unknown change type ${op.type}`)
      }
    },

    // ---- realtime
    subscribe(onChange, onStatus) {
      const ch = sb.channel(`evenly-${Math.random().toString(36).slice(2)}`)
      for (const table of TABLES) ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => onChange(table))
      ch.subscribe((status) => onStatus?.(status))
      return () => {
        sb.removeChannel(ch)
      }
    },


    // ---- payment alerts (bank texts forwarded by an iPhone Shortcut)
    async listAlerts() {
      return call(sb.from('payment_alerts').select('id, text, received_at').eq('status', 'pending').order('received_at', { ascending: false }).limit(50))
    },
    async resolveAlert(id, status, settlementId = null) {
      await call(sb.from('payment_alerts').update({ status, settlement_id: settlementId }).eq('id', id))
    },
    onAlerts(cb) {
      const ch = sb.channel(`evenly-alerts-${Math.random().toString(36).slice(2)}`)
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'payment_alerts' }, () => cb())
      ch.subscribe()
      return () => {
        sb.removeChannel(ch)
      }
    },
    async hasAlertKey() {
      return call(sb.rpc('has_alert_key'))
    },
    async createAlertKey() {
      return call(sb.rpc('create_alert_key'))
    },
    async deleteAlertKey() {
      await call(sb.rpc('delete_alert_key'))
    },
    alertEndpoint: { url: `${url.replace(/\/+$/, '')}/rest/v1/rpc/forward_payment_alert`, apikey: key },
    // ---- membership
    async claimMemberships() {
      return call(sb.rpc('claim_memberships'))
    },
    async previewInvite(code) {
      const rows = await call(sb.rpc('preview_invite', { code: code.trim().toUpperCase() }))
      if (!rows?.length) throw new SyncError('No group found for that code.')
      const first = rows[0]
      return {
        group: { id: first.group_id, name: first.group_name, type: first.group_type },
        members: rows.filter((r) => r.member_id).map((r) => ({ id: r.member_id, name: r.member_name, color: r.member_color, avatar: r.member_avatar })),
      }
    },
    async joinWithInvite({ code, memberId, name, color, avatar }) {
      return call(sb.rpc('join_group', { p_code: code.trim().toUpperCase(), p_member: memberId || null, p_name: name || null, p_color: color || null, p_avatar: avatar || null }))
    },
    async regenerateInvite(groupId) {
      return call(sb.rpc('regenerate_invite', { gid: groupId }))
    },
  }
}
