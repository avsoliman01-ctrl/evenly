// Record a full or partial payment between two members.
import { useMemo, useState } from 'react'
import { ArrowRight, Trash2 } from 'lucide-react'
import { Avatar, Button, Field, Input, Select, Sheet, cx } from '../ui/primitives.jsx'
import { MoneyInput } from '../expenses/SplitEditor.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { balancesFor, groupMembers, meIn } from '../../lib/selectors.js'
import { formatMinor, minorToInput, parseAmount, roundMoney, toMinor } from '../../lib/money.js'
import { todayISO } from '../../lib/dates.js'
import { toast } from '../../lib/toast.js'

export default function SettleUpSheet({ groupId, from: initFrom, to: initTo, amount: initAmountMinor, note: initNote, settlementId, onSaved, onClose }) {
  const { state, uid, actions } = useStore()
  const { confirm } = useUI()
  const group = state.groups[groupId]
  const existing = settlementId ? state.settlements[settlementId] : null
  const members = useMemo(() => (group ? groupMembers(state, groupId, { includeRemoved: !!existing, uid }) : []), [state, groupId, group, existing, uid])
  const me = meIn(state, groupId, uid)
  const bal = useMemo(() => (group ? balancesFor(state, groupId) : null), [state, groupId, group])
  const base = group?.base_currency || 'USD'

  // Suggested payments: the ones involving me first.
  const suggestions = useMemo(() => {
    if (!bal) return []
    return [...bal.debts].sort((a, b) => (b.from === me?.id || b.to === me?.id) - (a.from === me?.id || a.to === me?.id))
  }, [bal, me])

  const first = suggestions[0]
  const [from, setFrom] = useState(existing?.from_member || initFrom || (initTo ? members.find((m) => m.id !== initTo)?.id : first?.from || me?.id) || '')
  const [to, setTo] = useState(existing?.to_member || initTo || first?.to || members.find((m) => m.id !== (initFrom || me?.id))?.id || '')
  const [amount, setAmount] = useState(() => {
    if (existing) return String(existing.amount)
    const minor = initAmountMinor ?? (first && !initFrom ? first.amount : debtBetween(bal, initFrom, initTo))
    return minor ? minorToInput(minor, base) : ''
  })
  const [date, setDate] = useState(existing?.date || todayISO())
  const [note, setNote] = useState(existing?.note || initNote || '')
  const [picking, setPicking] = useState(!existing && !initFrom && !initTo && suggestions.length > 0)

  if (!group) return null

  const owed = debtBetween(bal, from, to)
  const value = parseAmount(amount)
  const valid = from && to && from !== to && value > 0
  const label = (id) => (id === me?.id ? 'You' : state.members[id]?.name || '?')

  const choose = (d) => {
    setFrom(d.from)
    setTo(d.to)
    setAmount(minorToInput(d.amount, base))
    setPicking(false)
  }

  const save = () => {
    if (!valid) return
    const id = actions.saveSettlement({
      ...(existing || {}),
      id: existing?.id,
      group_id: groupId,
      from_member: from,
      to_member: to,
      amount: roundMoney(value, base),
      currency: base,
      fx_rate: 1,
      date,
      note: note.trim() || null,
      deleted_at: null,
    })
    const full = toMinor(value, base) >= owed && owed > 0
    toast({ kind: 'success', message: existing ? 'Payment updated' : full ? 'Settled up 🎉' : 'Partial payment recorded' })
    onSaved?.(id, { from, to })
    onClose()
  }

  const remove = async () => {
    if (!(await confirm({ title: 'Delete this payment?', confirmLabel: 'Delete', danger: true }))) return
    actions.deleteSettlement(existing.id)
    toast({ message: 'Payment deleted', action: { label: 'Undo', onClick: () => actions.saveSettlement({ ...existing, deleted_at: null }) } })
    onClose()
  }

  return (
    <Sheet
      title={existing ? 'Edit payment' : 'Settle up'}
      onClose={onClose}
      headerRight={
        existing && (
          <button type="button" aria-label="Delete payment" className="flex h-10 w-10 items-center justify-center rounded-full text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40" onClick={remove}>
            <Trash2 className="h-5 w-5" />
          </button>
        )
      }
      footer={
        !picking && (
          <Button size="lg" className="w-full" onClick={save} disabled={!valid}>
            {existing ? 'Save payment' : 'Record payment'}
          </Button>
        )
      }
    >
      {picking ? (
        <div className="space-y-2">
          <p className="mb-3 text-[15px] text-zinc-600 dark:text-zinc-400">Who’s paying?{group.simplify_debts && ' (debts are simplified)'}</p>
          {suggestions.map((d) => (
            <button
              key={`${d.from}-${d.to}`}
              type="button"
              onClick={() => choose(d)}
              className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-black/5 transition active:scale-[.99] dark:bg-zinc-900 dark:ring-white/10"
            >
              <Avatar member={state.members[d.from]} size={34} />
              <ArrowRight className="h-4 w-4 text-zinc-400" />
              <Avatar member={state.members[d.to]} size={34} />
              <span className="min-w-0 flex-1 text-sm">
                <b>{label(d.from)}</b> {d.from === me?.id ? 'owe' : 'owes'} <b>{label(d.to)}</b>
              </span>
              <span className={cx('font-semibold tabular-nums', d.from === me?.id ? 'text-orange-600' : d.to === me?.id ? 'text-emerald-600' : '')}>{formatMinor(d.amount, base)}</span>
            </button>
          ))}
          <Button variant="ghost" className="w-full" onClick={() => setPicking(false)}>
            Record a different payment
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-center gap-4 py-2">
            <Avatar member={state.members[from]} size={56} />
            <ArrowRight className="h-6 w-6 text-zinc-400" />
            <Avatar member={state.members[to]} size={56} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Paid by">
              <Select value={from} onChange={(e) => setFrom(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {label(m.id)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Paid to">
              <Select value={to} onChange={(e) => setTo(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.id} disabled={m.id === from}>
                    {label(m.id)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Amount" hint={owed > 0 ? `${label(from)} ${from === me?.id ? 'owe' : 'owes'} ${label(to)} ${formatMinor(owed, base)}${group.simplify_debts ? ' (simplified)' : ''}` : 'No debt between these two right now.'}>
            <MoneyInput currency={base} className="w-full" value={amount} onChange={setAmount} />
          </Field>
          {owed > 0 && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setAmount(minorToInput(owed, base))}>
                Full {formatMinor(owed, base)}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setAmount(minorToInput(Math.round(owed / 2), base))}>
                Half
              </Button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Note">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Venmo" maxLength={200} />
            </Field>
          </div>
          {!existing && suggestions.length > 0 && (
            <Button variant="ghost" className="w-full" onClick={() => setPicking(true)}>
              Back to suggestions
            </Button>
          )}
        </div>
      )}
    </Sheet>
  )
}

/** Current debt from `a` to `b` (minor units), using the group's debt view. */
function debtBetween(bal, a, b) {
  if (!bal || !a || !b) return 0
  return bal.debts.find((d) => d.from === a && d.to === b)?.amount || 0
}
