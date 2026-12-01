// Database service abstraction.
//
// Every backend implements the same small interface, so the rest of the app
// never talks to Supabase directly:
//
//   kind, label, isCloud, capabilities: { auth, invites, realtime }
//   init()                      -> Promise<user|null>     restore session
//   getUser()                   -> user|null
//   onAuthChange(cb)            -> unsubscribe
//   fetchAll()                  -> Promise<State>         full snapshot
//   execute(op)                 -> Promise<void>          apply one change op (throws SyncError)
//   subscribe(onChange, onStatus) -> unsubscribe          realtime notifications
//   claimMemberships()          -> link placeholder members to the signed-in email
//   (cloud only) sendCode, verifyCode, signInWithPassword, signUp, signOut,
//                listAlerts, resolveAlert, onAlerts, hasAlertKey, createAlertKey,
//                deleteAlertKey, alertEndpoint   (capabilities.alerts)
//                updateProfile, previewInvite, joinWithInvite, regenerateInvite
//
// To use a different backend (Firebase, PocketBase, your own API...), write a
// module with this shape and return it from getMainService().
import { createLocalService } from './localService.js'
import { createSupabaseService } from './supabaseService.js'
import { buildSampleData } from '../../lib/sampleData.js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const cloudConfigured = Boolean(url && key && /^https?:\/\//.test(url))

let main = null
let demo = null

export function getMainService() {
  if (!main) {
    main = cloudConfigured
      ? createSupabaseService({ url, key })
      : createLocalService({ namespace: 'local', kind: 'local', label: 'This device only' })
  }
  return main
}

export function getDemoService() {
  if (!demo) {
    demo = createLocalService({
      namespace: 'demo',
      kind: 'demo',
      label: 'Demo sandbox (sample data, never synced)',
      seed: (uid) => buildSampleData(uid),
    })
  }
  return demo
}
