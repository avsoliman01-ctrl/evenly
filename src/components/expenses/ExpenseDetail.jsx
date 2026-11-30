import { ArchiveRestore, Pencil, Repeat, Trash2 } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Avatar, Button, Card, EmptyState, IconButton, SectionTitle } from '../ui/primitives.jsx'
import { CategoryIcon } from '../ui/icons.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { goBack, navigate } from '../../lib/router.js'
import { actorName, meIn } from '../../lib/selectors.js'
import { formatMoney } from '../../lib/money.js'
import { category } from '../../lib/categories.js'
import { formatDate, timeAgo } from '../../lib/dates.js'
import { recurrenceLabel } from '../../lib/recurring.js'
import { rateToBase } from '../../lib/balances.js'
import { toast } from '../../lib/toast.js'
import { SPLIT_METHODS } from '../../lib/splits.js'

export default function ExpenseDetail({ expenseId }) {
  const { state, uid, actions } = useStore()
  const { openExpense, confirm } = useUI()
  const e = state.expenses[expenseId]
  const group = e && state.groups[e.group_id]

  if (!e || !group) {
    return (
      <AppPage title="Expense" onBack={() => goBack('/groups')}>
        <EmptyState title="Expense not found">It may have been removed on another device.</EmptyState>
      </AppPage>
    )
  }

  const me = meIn(state, group.id, uid)
  const base = group.base_currency
  const rate = rateToBase(e, base)
  const member = (id) => state.members[id] || { name: 'Former member' }
  const label = (id) => (id === me?.id ? 'You' : member(id).name)
  const owedBy = Object.fromEntries((e.splits || []).map((s) => [s.member_id, s]))
  const paidBy = Object.fromEntries((e.payers || []).map((p) => [p.member_id, p.amount]))
  const people = [...new Set([...(e.payers || []).map((p) => p.member_id), ...(e.splits || []).map((s) => s.member_id)])]

  const remove = async () => {
    const ok = await confirm({ title: 'Delete this expense?', message: 'It will be removed for everyone in the group. You can restore it from Activity.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    actions.deleteExpense(e.id)
    toast({ message: 'Expense deleted', action: { label: 'Undo', onClick: () => actions.restoreExpense(e.id) } })
    goBack(`/group/${group.id}`)
  }

  const methodValue = (s) => {
    if (e.split_method === 'percent') return `${s.value}%`
    if (e.split_method === 'shares') return `${s.value} share${Number(s.value) === 1 ? '' : 's'}`
    return null
  }

  return (
    <AppPage
      title="Expense"
      onBack={() => goBack(`/group/${group.id}`)}
      actions={
        !e.deleted_at && (
          <>
            <IconButton label="Delete expense" onClick={remove}>
              <Trash2 className="h-5 w-5" />
            </IconButton>
            <IconButton label="Edit expense" onClick={() => openExpense({ expenseId: e.id })}>
              <Pencil className="h-5 w-5" />
            </IconButton>
          </>
        )
      }
    >
      {e.deleted_at && (
        <Card className="mb-3 flex items-center gap-3 bg-red-50 p-4 dark:bg-red-950/30">
          <p className="flex-1 text-sm text-red-800 dark:text-red-200">
            Deleted by {actorName(state, group.id, e.deleted_by, uid)} {timeAgo(e.deleted_at)}.
          </p>
          <Button size="sm" variant="secondary" onClick={() => actions.restoreExpense(e.id)}>
            <ArchiveRestore className="h-4 w-4" /> Restore
          </Button>
        </Card>
      )}

      <Card className="p-5">
        <div className="flex items-start gap-4">
          <CategoryIcon id={e.category} size={56} />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-semibold">{e.description}</h2>
            <p className="mt-0.5 text-3xl font-bold tabular-nums">{formatMoney(e.amount, e.currency)}</p>
            {e.currency !== base && (
              <p className="text-sm text-zinc-500">
                ≈ {formatMoney(e.amount * rate, base)} at 1 {e.currency} = {rate} {base}
              </p>
            )}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-zinc-500">Date</dt>
          <dd>{formatDate(e.date, { withYear: true })}</dd>
          <dt className="text-zinc-500">Group</dt>
          <dd>
            <button type="button" className="font-medium text-emerald-700 dark:text-emerald-400" onClick={() => navigate(`/group/${group.id}`)}>
              {group.name}
            </button>
          </dd>
          <dt className="text-zinc-500">Category</dt>
          <dd>{category(e.category).label}</dd>
          <dt className="text-zinc-500">Split</dt>
          <dd>{SPLIT_METHODS.find((m) => m.id === e.split_method)?.label}</dd>
          {e.recurrence && e.recurrence !== 'none' && (
            <>
              <dt className="text-zinc-500">Repeats</dt>
              <dd className="flex items-center gap-1">
                <Repeat className="h-3.5 w-3.5" /> {recurrenceLabel(e.recurrence)}
                {e.recurrence_next && <span className="text-zinc-500">· next {formatDate(e.recurrence_next)}</span>}
              </dd>
            </>
          )}
        </dl>
        {e.recurrence_parent && state.expenses[e.recurrence_parent] && (
          <p className="mt-3 text-[13px] text-zinc-500">
            Added automatically from a{' '}
            <button type="button" className="font-medium text-emerald-700 underline dark:text-emerald-400" onClick={() => navigate(`/expense/${e.recurrence_parent}`)}>
              recurring expense
            </button>
            .
          </p>
        )}
        <p className="mt-3 text-[12px] text-zinc-400">
          Added by {actorName(state, group.id, e.created_by, uid)} {timeAgo(e.created_at)}
          {e.updated_at && e.created_at && Date.parse(e.updated_at) - Date.parse(e.created_at) > 5000 && ` · edited by ${actorName(state, group.id, e.updated_by, uid)} ${timeAgo(e.updated_at)}`}
        </p>
      </Card>

      <SectionTitle>Who paid and who owes</SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        {people.map((id) => {
          const paid = paidBy[id] || 0
          const owes = owedBy[id]?.amount || 0
          const extra = owedBy[id] && methodValue(owedBy[id])
          return (
            <div key={id} className="flex items-center gap-3 px-4 py-3">
              <Avatar member={member(id)} size={36} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{label(id)}</p>
                <p className="text-[13px] text-zinc-500">
                  {paid > 0 && `paid ${formatMoney(paid, e.currency)}`}
                  {paid > 0 && owes > 0 && ' · '}
                  {owes > 0 && `owes ${formatMoney(owes, e.currency)}`}
                  {extra && ` (${extra})`}
                </p>
              </div>
            </div>
          )
        })}
      </Card>

      {e.split_method === 'itemized' && (e.items || []).length > 0 && (
        <>
          <SectionTitle>Receipt items</SectionTitle>
          <Card className="divide-y divide-black/5 dark:divide-white/10">
            {e.items.map((it) => (
              <div key={it.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{it.name}</span>
                  <span className="mt-1 flex -space-x-1.5">
                    {(it.member_ids || []).map((id) => (
                      <Avatar key={id} member={member(id)} size={20} ring />
                    ))}
                  </span>
                </span>
                <span className="tabular-nums">{formatMoney(it.price, e.currency)}</span>
              </div>
            ))}
            {e.split_meta?.tax > 0 && (
              <div className="flex justify-between px-4 py-2.5 text-zinc-500">
                <span>Tax</span>
                <span className="tabular-nums">{formatMoney(e.split_meta.tax, e.currency)}</span>
              </div>
            )}
            {e.split_meta?.tip > 0 && (
              <div className="flex justify-between px-4 py-2.5 text-zinc-500">
                <span>Tip</span>
                <span className="tabular-nums">{formatMoney(e.split_meta.tip, e.currency)}</span>
              </div>
            )}
          </Card>
        </>
      )}

      {e.notes && (
        <>
          <SectionTitle>Notes</SectionTitle>
          <Card className="whitespace-pre-wrap p-4 text-[15px]">{e.notes}</Card>
        </>
      )}
    </AppPage>
  )
}
