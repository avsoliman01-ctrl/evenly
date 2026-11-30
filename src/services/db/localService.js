// A DataService backed by localStorage. Used for:
//   - "local only" mode (no Supabase configured): data stays on this device
//   - the isolated demo sandbox with sample data
// Changes are broadcast to other tabs of the same browser.
import { applyOp, emptyState } from '../../lib/state.js'
import { uuid } from '../../lib/ids.js'

export function createLocalService({ namespace, kind, label, seed, defaultName = 'You' }) {
  const KEY = `evenly:db:${namespace}`
  const USER_KEY = `evenly:user:${namespace}`
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(KEY) : null

  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || emptyState()
    } catch {
      return emptyState()
    }
  }
  const write = (s) => {
    localStorage.setItem(KEY, JSON.stringify(s))
    channel?.postMessage({ type: 'changed' })
  }

  const loadUser = () => {
    try {
      const u = JSON.parse(localStorage.getItem(USER_KEY))
      if (u?.id) return u
    } catch {
      /* ignore */
    }
    const u = { id: kind === 'demo' ? 'demo-user' : uuid(), email: null, name: defaultName }
    localStorage.setItem(USER_KEY, JSON.stringify(u))
    return u
  }
  let user = null

  return {
    kind,
    label,
    isCloud: false,
    capabilities: { auth: false, invites: false, realtime: false },

    async init() {
      user = loadUser()
      if (seed && !localStorage.getItem(KEY)) write(seed(user.id))
      return user
    },
    getUser: () => user,
    onAuthChange: () => () => {},
    async signOut() {},

    async updateProfile({ name }) {
      user = { ...user, name }
      localStorage.setItem(USER_KEY, JSON.stringify(user))
      return user
    },

    async fetchAll() {
      return read()
    },

    async execute(op) {
      write(applyOp(read(), op))
    },

    subscribe(onChange, onStatus) {
      const handler = () => onChange('local')
      channel?.addEventListener('message', handler)
      const onStorage = (e) => e.key === KEY && handler()
      window.addEventListener('storage', onStorage)
      onStatus?.('LOCAL')
      return () => {
        channel?.removeEventListener('message', handler)
        window.removeEventListener('storage', onStorage)
      }
    },

    async claimMemberships() {
      return 0
    },

    /** Wipe this namespace (and re-seed the demo). */
    async reset() {
      localStorage.removeItem(KEY)
      if (seed) write(seed(loadUser().id))
      else channel?.postMessage({ type: 'changed' })
    },
  }
}
