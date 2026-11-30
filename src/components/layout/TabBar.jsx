import { Activity, Plus, User, Users, Wallet } from 'lucide-react'
import { navigate } from '../../lib/router.js'
import { useUI } from '../../store/UIProvider.jsx'
import { cx } from '../ui/primitives.jsx'

const TABS = [
  { id: 'groups', label: 'Groups', icon: Users, path: '/groups', match: ['groups', 'group', 'expense', undefined] },
  { id: 'friends', label: 'Friends', icon: Wallet, path: '/friends', match: ['friends', 'friend'] },
  { id: 'add' },
  { id: 'activity', label: 'Activity', icon: Activity, path: '/activity', match: ['activity'] },
  { id: 'account', label: 'Account', icon: User, path: '/account', match: ['account'] },
]

export default function TabBar({ route }) {
  const { openExpense } = useUI()
  const top = route.parts[0]
  const groupId = top === 'group' ? route.parts[1] : route.query.group

  return (
    <nav className="pb-safe shrink-0 border-t border-black/5 bg-white/90 backdrop-blur-xl dark:border-white/10 dark:bg-zinc-950/90" aria-label="Main">
      <div className="mx-auto flex h-[58px] max-w-xl items-stretch">
        {TABS.map((t) =>
          t.id === 'add' ? (
            <div key="add" className="flex flex-1 items-center justify-center">
              <button
                type="button"
                aria-label="Add expense"
                onClick={() => openExpense({ groupId })}
                className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-600/30 transition active:scale-95"
              >
                <Plus className="h-7 w-7" strokeWidth={2.5} />
              </button>
            </div>
          ) : (
            <button
              key={t.id}
              type="button"
              onClick={() => navigate(t.path)}
              className={cx(
                'flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition',
                t.match.includes(top) ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500 dark:text-zinc-400',
              )}
              aria-current={t.match.includes(top) ? 'page' : undefined}
            >
              <t.icon className="h-6 w-6" strokeWidth={t.match.includes(top) ? 2.4 : 2} />
              {t.label}
            </button>
          ),
        )}
      </div>
    </nav>
  )
}
