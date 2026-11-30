import { AlertTriangle, FlaskConical, WifiOff } from 'lucide-react'
import { useStore } from '../../store/StoreProvider.jsx'
import { navigate } from '../../lib/router.js'

/** Thin status strip under page headers: demo mode, offline queue, failed syncs. */
export default function SyncBanner() {
  const { isDemo, online, pendingCount, failedOps, service, actions } = useStore()
  if (isDemo)
    return (
      <Strip className="bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" icon={FlaskConical}>
        Demo sandbox — sample data, never synced.
        <button type="button" className="ml-auto font-semibold underline" onClick={actions.exitDemo}>
          Exit demo
        </button>
      </Strip>
    )
  if (failedOps.length)
    return (
      <Strip className="bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200" icon={AlertTriangle}>
        {failedOps.length} change{failedOps.length === 1 ? '' : 's'} couldn’t sync.
        <button type="button" className="ml-auto font-semibold underline" onClick={() => navigate('/account?section=sync')}>
          Review
        </button>
      </Strip>
    )
  if (service.isCloud && !online)
    return (
      <Strip className="bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200" icon={WifiOff}>
        Offline{pendingCount ? ` — ${pendingCount} change${pendingCount === 1 ? '' : 's'} will sync when you’re back` : ' — showing saved data'}
      </Strip>
    )
  return null
}

function Strip({ className, icon: Icon, children }) {
  return (
    <div className={`flex items-center gap-2 px-4 py-1.5 text-[13px] ${className}`}>
      <Icon className="h-4 w-4 shrink-0" />
      {children}
    </div>
  )
}
