// The sync engine.
//
//   displayed state = applyOps(last server snapshot, outbox)
//
// - Every change becomes an op in the outbox and shows up instantly (optimistic).
// - The outbox is flushed to the database service in order. Network failures
//   keep the op queued and retry when the device is back online; a rejection by
//   the server marks the op "failed" so the user can Retry or Discard (rollback).
// - Sent ops stay applied until a snapshot fetched *after* they were sent
//   arrives, so nothing flickers.
// - Snapshot + outbox are cached in localStorage, so the app opens instantly
//   and works offline. Realtime events and app foregrounding trigger a refetch.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { StoreCtx } from './contexts.js'
import { getDemoService, getMainService } from '../services/db/index.js'
import { applyOps, emptyState, makeOp, opsFromBackup, parseBackup, buildBackup } from '../lib/state.js'
import { uuid } from '../lib/ids.js'
import { todayISO } from '../lib/dates.js'
import { buildOccurrence, dueOccurrences } from '../lib/recurring.js'
import { pickColor } from '../lib/people.js'
import { toast } from '../lib/toast.js'


export const useStore = () => useContext(StoreCtx)

const DEMO_FLAG = 'evenly:demo'
const k = {
  cache: (kind, uid) => `evenly:cache:${kind}:${uid}`,
  outbox: (kind, uid) => `evenly:outbox:${kind}:${uid}`,
  lastUser: (kind) => `evenly:lastUser:${kind}`,
}

function readJSON(key, fallback) {
  try {
    const v = localStorage.getItem(key)
    return v ? JSON.parse(v) : fallback
  } catch {
    return fallback
  }
}
function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* quota exceeded: the cache is only an optimisation */
  }
}

const OP_LABELS = {
  'group.create': 'Creating group',
  'group.update': 'Updating group',
  'group.delete': 'Deleting group',
  'member.upsert': 'Saving member',
  'expense.save': 'Saving expense',
  'expense.delete': 'Deleting expense',
  'expense.restore': 'Restoring expense',
  'settlement.save': 'Recording payment',
  'settlement.delete': 'Deleting payment',
}
export const opLabel = (op) => OP_LABELS[op.type] || op.type

export function StoreProvider({ children }) {
  const [demo, setDemo] = useState(() => localStorage.getItem(DEMO_FLAG) === '1')
  const service = useMemo(() => (demo ? getDemoService() : getMainService()), [demo])

  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [server, setServer] = useState(emptyState)
  const [outbox, setOutbox] = useState([])
  const [sync, setSync] = useState({ status: 'idle', lastSyncedAt: null, error: null, realtime: 'off' })
  const [online, setOnline] = useState(() => navigator.onLine)
  const [rtKey, setRtKey] = useState(0)

  const serviceRef = useRef(service)
  const userRef = useRef(null)
  const serverRef = useRef(server)
  const outboxRef = useRef(outbox)
  const flushing = useRef(false)
  const flushAgain = useRef(false)
  const fetchGen = useRef(0)
  const lastRefresh = useRef(0)
  const retryTimer = useRef(null)
  const refreshTimer = useRef(null)
  const realtimeStatus = useRef('off')

  serviceRef.current = service

  const state = useMemo(() => applyOps(server, outbox), [server, outbox])
  const stateRef = useRef(state)
  stateRef.current = state

  // ------------------------------------------------------------ persistence
  const commitServer = useCallback((snap) => {
    serverRef.current = snap
    setServer(snap)
    const u = userRef.current
    if (u) writeJSON(k.cache(serviceRef.current.kind, u.id), { savedAt: Date.now(), data: snap })
  }, [])

  const commitOutbox = useCallback((next) => {
    outboxRef.current = next
    setOutbox(next)
    const u = userRef.current
    if (u) writeJSON(k.outbox(serviceRef.current.kind, u.id), next)
  }, [])

  const patchOp = useCallback(
    (id, patch) => commitOutbox(outboxRef.current.map((o) => (o.id === id ? { ...o, ...patch } : o))),
    [commitOutbox],
  )

  const loadCacheFor = useCallback((u) => {
    const kind = serviceRef.current.kind
    const cached = readJSON(k.cache(kind, u.id), null)
    const snap = cached?.data || emptyState()
    serverRef.current = snap
    setServer(snap)
    const ob = readJSON(k.outbox(kind, u.id), [])
    outboxRef.current = ob
    setOutbox(ob)
    setSync((s) => ({ ...s, lastSyncedAt: cached?.savedAt || null }))
  }, [])

  // ------------------------------------------------------------ fetching
  const refresh = useCallback(async () => {
    const svc = serviceRef.current
    const u = userRef.current
    if (!u) return
    const startedAt = Date.now()
    lastRefresh.current = startedAt
    const gen = ++fetchGen.current
    if (svc.isCloud && !navigator.onLine) {
      setSync((s) => ({ ...s, status: 'offline' }))
      return
    }
    try {
      const snap = await svc.fetchAll()
      if (gen !== fetchGen.current || serviceRef.current !== svc || userRef.current?.id !== u.id) return
      commitServer(snap)
      const remaining = outboxRef.current.filter((o) => !(o.status === 'sent' && o.sentAt <= startedAt))
      if (remaining.length !== outboxRef.current.length) commitOutbox(remaining)
      const stillPending = remaining.some((o) => o.status === 'pending')
      setSync((s) => ({ ...s, status: stillPending ? s.status : 'idle', lastSyncedAt: Date.now(), error: null }))
      generateRecurring()
    } catch (err) {
      if (gen !== fetchGen.current) return
      setSync((s) => ({ ...s, status: err.network ? 'offline' : 'error', error: err.message }))
    }
    // generateRecurring is defined below and only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitServer, commitOutbox])

  const scheduleRefresh = useCallback(
    (delay = 350) => {
      clearTimeout(refreshTimer.current)
      refreshTimer.current = setTimeout(refresh, delay)
    },
    [refresh],
  )

  // ------------------------------------------------------------ flushing
  const flush = useCallback(async () => {
    if (flushing.current) {
      flushAgain.current = true
      return
    }
    flushing.current = true
    let sentAny = false
    let blocked = false
    try {
      for (;;) {
        const svc = serviceRef.current
        const op = outboxRef.current.find((o) => o.status === 'pending')
        if (!op || !userRef.current) break
        if (svc.isCloud && !navigator.onLine) {
          blocked = true
          setSync((s) => ({ ...s, status: 'offline' }))
          break
        }
        setSync((s) => ({ ...s, status: 'syncing' }))
        try {
          await svc.execute(op)
          if (serviceRef.current !== svc) break
          patchOp(op.id, { status: 'sent', sentAt: Date.now(), error: null })
          sentAny = true
        } catch (err) {
          if (err.network) {
            blocked = true
            patchOp(op.id, { attempts: (op.attempts || 0) + 1, error: err.message })
            setSync((s) => ({ ...s, status: 'offline', error: err.message }))
            clearTimeout(retryTimer.current)
            retryTimer.current = setTimeout(() => flush(), Math.min(60000, 4000 * 2 ** Math.min(op.attempts || 0, 4)))
            if (svc.isCloud && err.code === 'PGRST301') svc.client?.auth.refreshSession().catch(() => {})
            break
          }
          patchOp(op.id, { status: 'failed', error: err.message })
          toast({
            kind: 'error',
            message: `${opLabel(op)} failed: ${err.message}`,
            action: { label: 'Retry', onClick: () => retryOp(op.id) },
            duration: 8000,
          })
        }
      }
    } finally {
      flushing.current = false
    }
    if (sentAny) await refresh()
    else if (!blocked) setSync((s) => (s.status === 'syncing' ? { ...s, status: 'idle' } : s))
    if (flushAgain.current) {
      flushAgain.current = false
      flush()
    }
    // retryOp is stable (declared below with no deps that change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patchOp, refresh])

  const enqueue = useCallback(
    (ops) => {
      const list = Array.isArray(ops) ? ops : [ops]
      if (!list.length) return
      commitOutbox([...outboxRef.current, ...list])
      flush()
    },
    [commitOutbox, flush],
  )

  const retryOp = useCallback(
    (id) => {
      patchOp(id, { status: 'pending', error: null })
      flush()
    },
    [patchOp, flush],
  )
  const discardOp = useCallback((id) => commitOutbox(outboxRef.current.filter((o) => o.id !== id)), [commitOutbox])

  // ------------------------------------------------------------ recurring
  function generateRecurring() {
    const u = userRef.current
    if (!u) return
    // Read from refs: React may not have re-rendered with the new snapshot yet.
    const s = applyOps(serverRef.current, outboxRef.current)
    const myGroups = new Set(Object.values(s.members).filter((m) => m.user_id === u.id).map((m) => m.group_id))
    const today = todayISO()
    const ops = []
    for (const e of Object.values(s.expenses)) {
      if (!e.recurrence || e.recurrence === 'none' || e.deleted_at || !myGroups.has(e.group_id)) continue
      const { dates, next } = dueOccurrences(e, today)
      if (!dates.length) continue
      for (const d of dates) {
        const occ = buildOccurrence(e, d)
        if (!s.expenses[occ.id]) ops.push(makeOp('expense.save', occ, u.id))
      }
      ops.push(makeOp('expense.save', { ...e, recurrence_next: next }, u.id))
    }
    if (ops.length) {
      enqueue(ops)
      const n = ops.filter((o) => o.payload.recurrence_parent).length
      if (n > 0) toast({ kind: 'info', message: `Added ${n} recurring expense${n === 1 ? '' : 's'} that came due` })
    }
  }

  // ------------------------------------------------------------ auth/session
  const onUser = useCallback(
    (u) => {
      const prev = userRef.current
      userRef.current = u
      setUser(u)
      if (!u) {
        commitServer(emptyState())
        outboxRef.current = []
        setOutbox([])
        return
      }
      writeJSON(k.lastUser(serviceRef.current.kind), u)
      if (prev?.id !== u.id) loadCacheFor(u)
    },
    [commitServer, loadCacheFor],
  )

  useEffect(() => {
    let cancelled = false
    setAuthReady(false)
    userRef.current = null
    // Show cached data immediately, even before the session is restored (offline-first).
    const last = readJSON(k.lastUser(service.kind), null)
    if (last) onUser(last)
    else onUser(null)

    service
      .init()
      .then(async (u) => {
        if (cancelled) return
        if (u) {
          onUser(u)
          setAuthReady(true)
          if (service.isCloud) await service.claimMemberships().catch(() => {})
          refresh()
          flush()
        } else {
          if (last) localStorage.removeItem(k.lastUser(service.kind))
          onUser(null)
          setAuthReady(true)
        }
      })
      .catch(() => {
        // Offline and the session could not be checked: keep working from cache.
        if (!cancelled) setAuthReady(true)
      })

    const off = service.onAuthChange(async (u, event) => {
      if (cancelled) return
      if (event === 'SIGNED_OUT') {
        localStorage.removeItem(k.lastUser(service.kind))
        onUser(null)
        return
      }
      if (u && u.id !== userRef.current?.id) {
        onUser(u)
        setAuthReady(true)
        if (service.isCloud) await service.claimMemberships().catch(() => {})
        refresh()
        flush()
      } else if (u) {
        userRef.current = u
        setUser(u)
      }
    })
    return () => {
      cancelled = true
      off()
    }
  }, [service, onUser, refresh, flush])

  // ------------------------------------------------------------ realtime
  useEffect(() => {
    if (!user) return
    const unsub = service.subscribe(
      () => scheduleRefresh(),
      (status) => {
        realtimeStatus.current = status
        setSync((s) => ({ ...s, realtime: status }))
      },
    )
    return () => {
      realtimeStatus.current = 'off'
      unsub()
    }
  }, [service, user?.id, rtKey, scheduleRefresh]) // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ lifecycle
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastRefresh.current > 1500) refresh()
      flush()
      const rt = realtimeStatus.current
      if (serviceRef.current.isCloud && rt !== 'SUBSCRIBED' && rt !== 'off') setRtKey((x) => x + 1)
    }
    const goOnline = () => {
      setOnline(true)
      flush()
      refresh()
      setRtKey((x) => x + 1)
    }
    const goOffline = () => {
      setOnline(false)
      setSync((s) => ({ ...s, status: 'offline' }))
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    window.addEventListener('pageshow', wake)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    const iv = setInterval(() => {
      if (outboxRef.current.some((o) => o.status === 'pending')) flush()
    }, 20000)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
      window.removeEventListener('pageshow', wake)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      clearInterval(iv)
    }
  }, [flush, refresh])

  // ------------------------------------------------------------ actions
  const uid = user?.id

  const actions = useMemo(() => {
    const by = () => userRef.current?.id
    return {
      createGroup({ name, type = 'other', base_currency = 'USD', simplify_debts = true, members = [], default_split = null }) {
        const now = new Date().toISOString()
        const u = userRef.current
        const group = { id: uuid(), name, type, base_currency, simplify_debts, default_split, archived: false, invite_code: null, created_by: u.id, created_at: now, updated_at: now }
        const me = { id: uuid(), group_id: group.id, user_id: u.id, name: u.name || 'Me', email: u.email || null, color: pickColor(0), avatar: null, removed: false, created_at: now, updated_at: now }
        const others = members
          .filter((m) => m.name?.trim())
          .map((m, i) => ({ id: uuid(), group_id: group.id, user_id: null, name: m.name.trim(), email: m.email?.trim().toLowerCase() || null, color: m.color || pickColor(i + 1), avatar: m.avatar || null, removed: false, created_at: new Date(Date.now() + i + 1).toISOString(), updated_at: now }))
        enqueue(makeOp('group.create', { group, members: [me, ...others] }, u.id))
        return group.id
      },
      updateGroup(id, patch) {
        enqueue(makeOp('group.update', { id, patch }, by()))
      },
      deleteGroup(id) {
        enqueue(makeOp('group.delete', { id }, by()))
      },
      upsertMember(member) {
        const now = new Date().toISOString()
        const m = { removed: false, created_at: now, ...member, id: member.id || uuid(), updated_at: now }
        enqueue(makeOp('member.upsert', m, by()))
        return m.id
      },
      saveExpense(expense) {
        const now = new Date().toISOString()
        const e = { created_at: now, created_by: by(), deleted_at: null, deleted_by: null, ...expense, id: expense.id || uuid(), updated_at: now, updated_by: by() }
        enqueue(makeOp('expense.save', e, by()))
        return e.id
      },
      deleteExpense(id) {
        enqueue(makeOp('expense.delete', { id }, by()))
      },
      restoreExpense(id) {
        enqueue(makeOp('expense.restore', { id }, by()))
      },
      saveSettlement(s) {
        const now = new Date().toISOString()
        const rec = { fx_rate: 1, note: null, created_at: now, created_by: by(), deleted_at: null, ...s, id: s.id || uuid(), updated_at: now }
        enqueue(makeOp('settlement.save', rec, by()))
        return rec.id
      },
      deleteSettlement(id) {
        enqueue(makeOp('settlement.delete', { id }, by()))
      },

      exportBackup() {
        return JSON.stringify(buildBackup(stateRef.current, { userId: by(), mode: serviceRef.current.kind }), null, 2)
      },
      importBackup(text) {
        const backup = parseBackup(text)
        const ops = opsFromBackup(backup, stateRef.current, by())
        enqueue(ops)
        return { groups: backup.data.groups.length, expenses: backup.data.expenses.length, settlements: backup.data.settlements.length }
      },

      retryOp,
      discardOp,
      retryAllFailed() {
        commitOutbox(outboxRef.current.map((o) => (o.status === 'failed' ? { ...o, status: 'pending', error: null } : o)))
        flush()
      },
      discardAllFailed() {
        commitOutbox(outboxRef.current.filter((o) => o.status !== 'failed'))
      },
      syncNow() {
        flush()
        refresh()
        setRtKey((x) => x + 1)
      },
      clearLocalCache() {
        const u = userRef.current
        if (!u) return
        const kind = serviceRef.current.kind
        localStorage.removeItem(k.cache(kind, u.id))
        localStorage.removeItem(k.outbox(kind, u.id))
        outboxRef.current = []
        setOutbox([])
        commitServer(emptyState())
        refresh()
      },

      enterDemo() {
        localStorage.setItem(DEMO_FLAG, '1')
        setDemo(true)
      },
      exitDemo() {
        localStorage.removeItem(DEMO_FLAG)
        setDemo(false)
      },
      async resetDemo() {
        const svc = getDemoService()
        const u = userRef.current
        await svc.reset()
        if (u) {
          localStorage.removeItem(k.outbox('demo', u.id))
          outboxRef.current = []
          setOutbox([])
        }
        refresh()
      },
      async resetLocalData() {
        const svc = serviceRef.current
        if (svc.isCloud || !svc.reset) return
        await svc.reset()
        outboxRef.current = []
        setOutbox([])
        refresh()
      },

      async signOut() {
        const svc = serviceRef.current
        const u = userRef.current
        if (u) {
          localStorage.removeItem(k.cache(svc.kind, u.id))
          localStorage.removeItem(k.outbox(svc.kind, u.id))
        }
        localStorage.removeItem(k.lastUser(svc.kind))
        await svc.signOut()
        onUser(null)
      },
      async updateProfile(patch) {
        const u = await serviceRef.current.updateProfile(patch)
        if (u) {
          userRef.current = u
          setUser(u)
          writeJSON(k.lastUser(serviceRef.current.kind), u)
        }
      },
      async joinWithInvite(args) {
        const gid = await serviceRef.current.joinWithInvite(args)
        await refresh()
        return gid
      },
      async regenerateInvite(groupId) {
        await serviceRef.current.regenerateInvite(groupId)
        await refresh()
      },
    }
  }, [enqueue, retryOp, discardOp, commitOutbox, commitServer, flush, refresh, onUser])

  const value = useMemo(
    () => ({
      service,
      mode: service.kind,
      isDemo: service.kind === 'demo',
      user,
      uid,
      authReady,
      state,
      outbox,
      pendingCount: outbox.filter((o) => o.status === 'pending').length,
      failedOps: outbox.filter((o) => o.status === 'failed'),
      sync,
      online,
      actions,
    }),
    [service, user, uid, authReady, state, outbox, sync, online, actions],
  )

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}
