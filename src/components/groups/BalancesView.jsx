import { useMemo } from 'react'
import { ArrowRight, HandCoins } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Avatar, Button, Card, EmptyState, SectionTitle, Toggle, cx } from '../ui/primitives.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { goBack } from '../../lib/router.js'
import { balancesFor, groupMembers, meIn } from '../../lib/selectors.js'
import { formatMinor } from '../../lib/money.js'

export default function BalancesView({ groupId }) {
  const { state, uid, actions } = useStore()
  const { openSettle } = useUI()
  const group = state.groups[groupId]
  const bal = useMemo(() => (group ? balancesFor(state, groupId) : null), [state, groupId, group])
  if (!group || !bal) return <AppPage title="Balances" onBack={() => goBack('/groups')}><EmptyState title="Group not found" /></AppPage>

  const me = meIn(state, groupId, uid)
  const base = group.base_currency
  const members = groupMembers(state, groupId, { includeRemoved: true, uid }).filter((m) => !m.removed || bal.nets[m.id])
  const max = Math.max(1, ...members.map((m) => Math.abs(bal.nets[m.id] || 0)))
  const label = (id) => (id === me?.id ? 'You' : state.members[id]?.name || '?')

  return (
    <AppPage title="Balances" onBack={() => goBack(`/group/${groupId}`)}>
      <Card className="px-4 py-2">
        <Toggle
          checked={!!group.simplify_debts}
          onChange={(v) => actions.updateGroup(groupId, { simplify_debts: v })}
          label="Simplify debts"
          description={`Combine debts so everyone settles with as few payments as possible (${bal.simplified.length} instead of ${bal.pairwise.length}). Balances don’t change.`}
        />
      </Card>

      <SectionTitle>Suggested payments</SectionTitle>
      {bal.debts.length === 0 ? (
        <Card className="p-6 text-center text-zinc-500">Everyone is settled up 🎉</Card>
      ) : (
        <Card className="divide-y divide-black/5 dark:divide-white/10">
          {bal.debts.map((d) => (
            <div key={`${d.from}-${d.to}`} className="flex items-center gap-3 px-4 py-3">
              <Avatar member={state.members[d.from]} size={32} />
              <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" />
              <Avatar member={state.members[d.to]} size={32} />
              <span className="min-w-0 flex-1 text-sm">
                <b>{label(d.from)}</b> {d.from === me?.id ? 'owe' : 'owes'} <b>{label(d.to)}</b>
                <span className={cx('block font-semibold tabular-nums', d.from === me?.id ? 'text-orange-600' : d.to === me?.id ? 'text-emerald-600' : 'text-zinc-700 dark:text-zinc-300')}>{formatMinor(d.amount, base)}</span>
              </span>
              <Button size="sm" variant={d.from === me?.id ? 'orange' : 'secondary'} onClick={() => openSettle({ groupId, from: d.from, to: d.to, amount: d.amount })}>
                <HandCoins className="h-4 w-4" /> Settle
              </Button>
            </div>
          ))}
        </Card>
      )}

      <SectionTitle>Everyone’s balance</SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        {members.map((m) => {
          const v = bal.nets[m.id] || 0
          return (
            <div key={m.id} className="px-4 py-3">
              <div className="flex items-center gap-3">
                <Avatar member={m} size={32} />
                <span className="min-w-0 flex-1 truncate font-medium">{label(m.id)}</span>
                <span className={cx('text-sm', v > 0 ? 'text-emerald-600' : v < 0 ? 'text-orange-600' : 'text-zinc-500')}>
                  {v > 0 ? 'gets back ' : v < 0 ? (m.id === me?.id ? 'owe ' : 'owes ') : 'settled up'}
                  {v !== 0 && <b className="tabular-nums">{formatMinor(Math.abs(v), base)}</b>}
                </span>
              </div>
              <div className="ml-11 mt-2 flex h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div className="flex w-1/2 justify-end">{v < 0 && <div className="h-full rounded-l-full bg-orange-500" style={{ width: `${(Math.abs(v) / max) * 100}%` }} />}</div>
                <div className="w-1/2">{v > 0 && <div className="h-full rounded-r-full bg-emerald-500" style={{ width: `${(v / max) * 100}%` }} />}</div>
              </div>
            </div>
          )
        })}
      </Card>
      <p className="mt-3 px-1 text-[13px] text-zinc-500">Total group spending: {formatMinor(bal.totalSpent, base)}</p>
    </AppPage>
  )
}
