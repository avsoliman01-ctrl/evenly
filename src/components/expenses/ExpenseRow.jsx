import { CloudUpload, Repeat } from 'lucide-react'
import { CategoryIcon } from '../ui/icons.jsx'
import { cx } from '../ui/primitives.jsx'
import { memberInvolvement } from '../../lib/balances.js'
import { formatMinor, formatMoney } from '../../lib/money.js'
import { parseISODate } from '../../lib/dates.js'

function DateBox({ date }) {
  const { y, m, d } = parseISODate(date)
  const month = new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short' })
  return (
    <span className="flex w-9 shrink-0 flex-col items-center leading-none text-zinc-500 dark:text-zinc-400">
      <span className="text-[11px] uppercase">{month}</span>
      <span className="text-lg font-semibold text-zinc-700 dark:text-zinc-300">{d}</span>
    </span>
  )
}

/** One expense in a list, from the current member's point of view. */
export function ExpenseRow({ expense, group, state, meId, pending, onClick, showGroup }) {
  const base = group.base_currency
  const inv = meId ? memberInvolvement(expense, meId, base) : { net: 0, paid: 0, share: 0 }
  const payers = expense.payers || []
  const payerText =
    payers.length > 1
      ? `${payers.length} people paid ${formatMoney(expense.amount, expense.currency)}`
      : `${payers[0]?.member_id === meId ? 'You' : state.members[payers[0]?.member_id]?.name || 'Someone'} paid ${formatMoney(expense.amount, expense.currency)}`

  let label = 'not involved'
  let tone = 'text-zinc-400'
  if (inv.net > 0) {
    label = 'you lent'
    tone = 'text-emerald-600 dark:text-emerald-400'
  } else if (inv.net < 0) {
    label = 'you borrowed'
    tone = 'text-orange-600 dark:text-orange-400'
  } else if (inv.paid || inv.share) label = 'no balance'

  return (
    <button type="button" onClick={onClick} className={cx('flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-zinc-50 dark:active:bg-zinc-800/60', expense.deleted_at && 'opacity-50')}>
      <DateBox date={expense.date} />
      <CategoryIcon id={expense.category} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={cx('truncate font-medium', expense.deleted_at && 'line-through')}>{expense.description}</span>
          {expense.recurrence && expense.recurrence !== 'none' && <Repeat className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-label="Recurring" />}
          {pending && <CloudUpload className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Waiting to sync" />}
        </span>
        <span className="block truncate text-[13px] text-zinc-500 dark:text-zinc-400">{showGroup ? `${group.name} · ${payerText}` : payerText}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className={cx('block text-[11px]', tone)}>{label}</span>
        {inv.net !== 0 && <span className={cx('block font-semibold tabular-nums', tone)}>{formatMinor(Math.abs(inv.net), base)}</span>}
      </span>
    </button>
  )
}

export function SettlementRow({ settlement, group, state, meId, pending, onClick }) {
  const from = settlement.from_member === meId ? 'You' : state.members[settlement.from_member]?.name || 'Someone'
  const to = settlement.to_member === meId ? 'you' : state.members[settlement.to_member]?.name || 'someone'
  const mine = settlement.from_member === meId ? 1 : settlement.to_member === meId ? -1 : 0
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-zinc-50 dark:active:bg-zinc-800/60">
      <DateBox date={settlement.date} />
      <CategoryIcon id="payment" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium">
            {from} paid {to}
          </span>
          {pending && <CloudUpload className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Waiting to sync" />}
        </span>
        {settlement.note && <span className="block truncate text-[13px] text-zinc-500 dark:text-zinc-400">{settlement.note}</span>}
      </span>
      <span className={cx('shrink-0 font-semibold tabular-nums', mine > 0 ? 'text-emerald-600 dark:text-emerald-400' : mine < 0 ? 'text-orange-600 dark:text-orange-400' : 'text-zinc-500')}>
        {formatMoney(settlement.amount, settlement.currency || group.base_currency)}
      </span>
    </button>
  )
}
