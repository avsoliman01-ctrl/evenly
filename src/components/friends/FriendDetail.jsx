import { useMemo } from 'react'
import { HandCoins } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Amount, Avatar, Button, Card, EmptyState, SectionTitle } from '../ui/primitives.jsx'
import { GroupIcon } from '../ui/icons.jsx'
import { ExpenseRow } from '../expenses/ExpenseRow.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { friendsSummary, byDateDesc } from '../../lib/selectors.js'
import { goBack, navigate } from '../../lib/router.js'

export default function FriendDetail({ friendKey }) {
  const { state, uid } = useStore()
  const { openSettle } = useUI()
  const friend = useMemo(() => friendsSummary(state, uid).find((f) => f.key === friendKey), [state, uid, friendKey])

  const shared = useMemo(() => {
    if (!friend) return []
    const out = []
    for (const g of friend.groups) {
      for (const e of Object.values(state.expenses)) {
        if (e.group_id !== g.group.id || e.deleted_at) continue
        const ids = new Set([...(e.payers || []).map((p) => p.member_id), ...(e.splits || []).map((s) => s.member_id)])
        if (ids.has(g.member.id) && ids.has(g.me.id)) out.push({ e, g })
      }
    }
    return out.sort((a, b) => byDateDesc(a.e, b.e)).slice(0, 60)
  }, [friend, state])

  if (!friend) {
    return (
      <AppPage title="Friend" onBack={() => goBack('/friends')}>
        <EmptyState title="Not found" />
      </AppPage>
    )
  }

  const entries = Object.entries(friend.byCurrency)

  return (
    <AppPage title={friend.name} onBack={() => goBack('/friends')}>
      <Card className="flex flex-col items-center p-6 text-center">
        <Avatar member={friend} size={72} />
        <h2 className="mt-3 text-xl font-semibold">{friend.name}</h2>
        {friend.email && <p className="text-sm text-zinc-500">{friend.email}</p>}
        <div className="mt-3">
          {entries.length === 0 ? (
            <p className="text-zinc-500">You’re settled up</p>
          ) : (
            entries.map(([cur, v]) => (
              <p key={cur} className="text-[17px]">
                {v > 0 ? `${friend.name} owes you ` : `You owe ${friend.name} `}
                <Amount minor={v} currency={cur} className="text-xl" />
              </p>
            ))
          )}
        </div>
      </Card>

      <SectionTitle>By group</SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        {friend.groups.map((g) => (
          <div key={g.group.id} className="flex items-center gap-3 px-4 py-3">
            <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => navigate(`/group/${g.group.id}`)}>
              <GroupIcon type={g.group.type} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{g.group.name}</span>
                <span className="block text-[13px]">
                  {g.net === 0 ? <span className="text-zinc-500">settled up</span> : <><span className="text-zinc-500">{g.net > 0 ? 'owes you ' : 'you owe '}</span><Amount minor={g.net} currency={g.currency} /></>}
                </span>
              </span>
            </button>
            {g.net !== 0 && (
              <Button
                size="sm"
                variant={g.net < 0 ? 'orange' : 'secondary'}
                onClick={() => openSettle({ groupId: g.group.id, from: g.net < 0 ? g.me.id : g.member.id, to: g.net < 0 ? g.member.id : g.me.id, amount: Math.abs(g.net) })}
              >
                <HandCoins className="h-4 w-4" /> Settle
              </Button>
            )}
          </div>
        ))}
      </Card>
      {friend.groups.some((g) => g.group.simplify_debts) && (
        <p className="mt-2 px-1 text-[12px] text-zinc-400">In groups with simplified debts, balances can be routed through other members.</p>
      )}

      <SectionTitle>Shared expenses</SectionTitle>
      {shared.length === 0 ? (
        <Card className="p-5 text-center text-sm text-zinc-500">No shared expenses yet.</Card>
      ) : (
        <Card className="divide-y divide-black/5 overflow-hidden dark:divide-white/10">
          {shared.map(({ e, g }) => (
            <ExpenseRow key={e.id} expense={e} group={g.group} state={state} meId={g.me.id} showGroup onClick={() => navigate(`/expense/${e.id}`)} />
          ))}
        </Card>
      )}
    </AppPage>
  )
}
