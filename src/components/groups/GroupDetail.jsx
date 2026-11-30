import { useMemo } from 'react'
import { BarChart3, Download, HandCoins, Plus, Scale, Settings, UserPlus } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Amount, AvatarStack, Button, Card, EmptyState } from '../ui/primitives.jsx'
import { GroupIcon } from '../ui/icons.jsx'
import { ExpenseRow, SettlementRow } from '../expenses/ExpenseRow.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { goBack, navigate } from '../../lib/router.js'
import { groupExpenses, groupMembers, groupSettlements, meIn, balancesFor } from '../../lib/selectors.js'
import { monthKey, monthLabel } from '../../lib/dates.js'
import { groupLedgerCSV, safeFileName, saveFile } from '../../lib/exporters.js'
import { formatMinor } from '../../lib/money.js'
import { baseAmountMinor } from '../../lib/balances.js'
import { toast } from '../../lib/toast.js'

export function usePendingIds() {
  const { outbox } = useStore()
  return useMemo(() => new Set(outbox.filter((o) => o.status === 'pending').map((o) => o.payload?.id || o.payload?.group?.id)), [outbox])
}

export default function GroupDetail({ groupId }) {
  const { state, uid } = useStore()
  const { openExpense, openSettle } = useUI()
  const pending = usePendingIds()
  const group = state.groups[groupId]

  const data = useMemo(() => {
    if (!group) return null
    const me = meIn(state, groupId, uid)
    const bal = balancesFor(state, groupId)
    const entries = [
      ...groupExpenses(state, groupId).map((e) => ({ kind: 'e', date: e.date, created: e.created_at, item: e })),
      ...groupSettlements(state, groupId).map((s) => ({ kind: 's', date: s.date, created: s.created_at, item: s })),
    ].sort((a, b) => b.date.localeCompare(a.date) || (b.created || '').localeCompare(a.created || ''))
    const months = []
    for (const x of entries) {
      const key = monthKey(x.date)
      if (!months.length || months[months.length - 1].key !== key) months.push({ key, items: [] })
      months[months.length - 1].items.push(x)
    }
    return { me, bal, months, members: groupMembers(state, groupId, { uid }) }
  }, [state, groupId, uid, group])

  if (!group || !data) {
    return (
      <AppPage title="Group" onBack={() => goBack('/groups')}>
        <EmptyState title="Group not found">It may have been deleted, or you’re no longer a member.</EmptyState>
      </AppPage>
    )
  }

  const { me, bal, months, members } = data
  const base = group.base_currency
  const myNet = me ? bal.nets[me.id] || 0 : 0
  const myDebts = me ? bal.debts.filter((d) => d.from === me.id || d.to === me.id) : []
  const name = (id) => state.members[id]?.name || 'Someone'

  const exportCsv = async () => {
    const r = await saveFile(`${safeFileName(group.name)}-ledger.csv`, groupLedgerCSV(state, groupId), 'text/csv')
    if (r === 'downloaded') toast({ kind: 'success', message: 'CSV exported' })
  }

  return (
    <AppPage
      title={group.name}
      onBack={() => goBack('/groups')}
      actions={
        <button type="button" aria-label="Group settings" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={() => navigate(`/group/${groupId}/settings`)}>
          <Settings className="h-5 w-5" />
        </button>
      }
    >
      <Card className="p-4">
        <div className="flex items-center gap-3">
          <GroupIcon type={group.type} size={52} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold">{group.name}</p>
            <div className="mt-1 flex items-center gap-2">
              <AvatarStack members={members} size={24} />
              <span className="text-[13px] text-zinc-500">{base}{group.archived ? ' · archived' : ''}</span>
            </div>
          </div>
        </div>
        <div className="mt-4 border-t border-black/5 pt-3 dark:border-white/10">
          {myNet === 0 ? (
            <p className="text-[15px] text-zinc-600 dark:text-zinc-300">{bal.totalSpent ? 'You are all settled up in this group.' : 'No expenses yet.'}</p>
          ) : (
            <p className="text-[15px]">
              {myNet > 0 ? 'You are owed ' : 'You owe '}
              <Amount minor={myNet} currency={base} className="text-lg" />
            </p>
          )}
          {myDebts.slice(0, 4).map((d) => (
            <p key={`${d.from}-${d.to}`} className="text-[13px] text-zinc-500 dark:text-zinc-400">
              {d.to === me.id ? `${name(d.from)} owes you ` : `You owe ${name(d.to)} `}
              <Amount minor={d.to === me.id ? d.amount : -d.amount} currency={base} className="font-medium" />
            </p>
          ))}
          {group.simplify_debts && myDebts.length > 0 && <p className="mt-1 text-[12px] text-zinc-400">Debts simplified</p>}
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2">
          <QuickAction icon={HandCoins} label="Settle up" onClick={() => openSettle({ groupId })} primary />
          <QuickAction icon={Scale} label="Balances" onClick={() => navigate(`/group/${groupId}/balances`)} />
          <QuickAction icon={BarChart3} label="Charts" onClick={() => navigate(`/activity?tab=charts&group=${groupId}`)} />
          <QuickAction icon={Download} label="Export" onClick={exportCsv} />
        </div>
      </Card>

      {members.length < 2 && (
        <Card className="mt-3 flex items-center gap-3 p-4">
          <UserPlus className="h-6 w-6 shrink-0 text-emerald-600" />
          <p className="flex-1 text-sm">Add the people you share costs with.</p>
          <Button size="sm" onClick={() => navigate(`/group/${groupId}/settings`)}>
            Add people
          </Button>
        </Card>
      )}

      {months.length === 0 ? (
        <EmptyState icon={<Plus className="h-8 w-8" />} title="Add your first expense" action={<Button onClick={() => openExpense({ groupId })}>Add expense</Button>}>
          Everything you add here is shared instantly with the group.
        </EmptyState>
      ) : (
        months.map((m) => (
          <section key={m.key} className="mt-5">
            <h3 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-zinc-500">
              {monthLabel(m.key)}
              <span className="ml-2 font-normal normal-case tracking-normal text-zinc-400">
                {formatMinor(
                  m.items.filter((x) => x.kind === 'e').reduce((a, x) => a + baseAmountMinor(x.item, base), 0),
                  base,
                  { compact: true },
                )}{' '}
                spent
              </span>
            </h3>
            <Card className="divide-y divide-black/5 overflow-hidden dark:divide-white/10">
              {m.items.map((x) =>
                x.kind === 'e' ? (
                  <ExpenseRow key={x.item.id} expense={x.item} group={group} state={state} meId={me?.id} pending={pending.has(x.item.id)} onClick={() => navigate(`/expense/${x.item.id}`)} />
                ) : (
                  <SettlementRow key={x.item.id} settlement={x.item} group={group} state={state} meId={me?.id} pending={pending.has(x.item.id)} onClick={() => openSettle({ groupId, settlementId: x.item.id })} />
                ),
              )}
            </Card>
          </section>
        ))
      )}

      <button
        type="button"
        onClick={() => openExpense({ groupId })}
        className="fab fixed right-5 z-20 flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-3.5 font-semibold text-white shadow-xl shadow-emerald-700/30 transition active:scale-95 sm:right-[calc(50%-17rem)]"
      >
        <Plus className="h-5 w-5" /> Add expense
      </button>
    </AppPage>
  )
}

function QuickAction({ icon: Icon, label, onClick, primary }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center gap-1 rounded-xl py-2.5 text-[12px] font-medium transition active:scale-95 ${
        primary ? 'bg-orange-500 text-white' : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
      }`}
    >
      <Icon className="h-5 w-5" />
      {label}
    </button>
  )
}
