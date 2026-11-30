import { useMemo } from 'react'
import { ChevronRight, Users } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Amount, Avatar, Card, EmptyState } from '../ui/primitives.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { friendsSummary, totalsByCurrency, userGroupSummaries } from '../../lib/selectors.js'
import { navigate } from '../../lib/router.js'
import { formatMinor } from '../../lib/money.js'

export default function FriendsView() {
  const { state, uid } = useStore()
  const friends = useMemo(() => friendsSummary(state, uid), [state, uid])
  const totals = useMemo(() => totalsByCurrency(userGroupSummaries(state, uid)), [state, uid])
  const totalEntries = Object.entries(totals).filter(([, t]) => t.net)

  return (
    <AppPage title="Friends">
      {friends.length === 0 ? (
        <EmptyState icon={<Users className="h-8 w-8" />} title="No friends yet">
          People you share a group with show up here, with your balance across all groups.
        </EmptyState>
      ) : (
        <>
          <p className="px-1 text-[15px] text-zinc-600 dark:text-zinc-400">
            {totalEntries.length === 0
              ? 'You’re all settled up.'
              : totalEntries.map(([cur, t], i) => (
                  <span key={cur}>
                    {i > 0 && ' · '}
                    {t.net > 0 ? 'Overall you are owed ' : 'Overall you owe '}
                    <Amount minor={t.net} currency={cur} />
                  </span>
                ))}
          </p>
          <Card className="mt-3 divide-y divide-black/5 dark:divide-white/10">
            {friends.map((f) => {
              const entries = Object.entries(f.byCurrency)
              return (
                <button key={f.key} type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-zinc-50 dark:active:bg-zinc-800/60" onClick={() => navigate(`/friend/${encodeURIComponent(f.key)}`)}>
                  <Avatar member={f} size={42} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{f.name}</span>
                    <span className="block truncate text-[13px] text-zinc-500">
                      {f.groups.length} shared group{f.groups.length === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="text-right">
                    {entries.length === 0 ? (
                      <span className="text-sm text-zinc-400">settled up</span>
                    ) : (
                      entries.map(([cur, v]) => (
                        <span key={cur} className="block text-[13px]">
                          <span className={v > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-orange-600 dark:text-orange-400'}>{v > 0 ? 'owes you' : 'you owe'}</span>
                          <span className={`block font-semibold tabular-nums ${v > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-orange-600 dark:text-orange-400'}`}>{formatMinor(Math.abs(v), cur)}</span>
                        </span>
                      ))
                    )}
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
                </button>
              )
            })}
          </Card>
        </>
      )}
    </AppPage>
  )
}
