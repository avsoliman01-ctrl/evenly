import { useMemo, useState } from 'react'
import { Calendar, Pencil, Plus, Repeat, StickyNote } from 'lucide-react'
import { Button, EmptyState, Field, Input, Segmented, Select, Sheet, cx, inputCls } from '../ui/primitives.jsx'
import { CategoryIcon, GroupIcon } from '../ui/icons.jsx'
import { PayersEditor, SplitRows } from './SplitEditor.jsx'
import ItemizedEditor, { cleanItems } from './ItemizedEditor.jsx'
import ReceiptScanner from './ReceiptScanner.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { useRates } from '../../lib/useRates.js'
import { groupMembers, groupsList, meIn } from '../../lib/selectors.js'
import { computePayers, computeSplits, defaultSplitInputs, SPLIT_METHODS } from '../../lib/splits.js'
import { CURRENCIES, formatMoney, fromMinor, parseAmount } from '../../lib/money.js'
import { convertRate, tidyRate } from '../../lib/currency.js'
import { CATEGORIES, guessCategory } from '../../lib/categories.js'
import { RECURRENCES, occurrenceDate } from '../../lib/recurring.js'
import { timeAgo, todayISO } from '../../lib/dates.js'
import { uuid } from '../../lib/ids.js'
import { toast } from '../../lib/toast.js'

const LAST_GROUP = 'evenly:lastGroup'

function peopleDefaults(group, memberIds, me) {
  const d = defaultSplitInputs(group, memberIds)
  return {
    payerMode: 'single',
    payerId: me?.id || memberIds[0] || null,
    payerAmounts: {},
    method: d.method,
    included: d.included,
    values: d.values,
    items: [],
    tax: '',
    tip: '',
  }
}

function initForm(e, group, memberIds, me) {
  const base = group?.base_currency || 'USD'
  if (!e) {
    return {
      description: '',
      amount: '',
      currency: base,
      fxRate: '',
      fxManual: false,
      date: todayISO(),
      category: 'other',
      categoryTouched: false,
      notes: '',
      recurrence: 'none',
      ...peopleDefaults(group, memberIds, me),
    }
  }
  const method = e.split_method || 'equal'
  const included = Object.fromEntries(memberIds.map((id) => [id, method !== 'equal']))
  const values = {}
  for (const s of e.splits || []) {
    included[s.member_id] = true
    values[s.member_id] = method === 'exact' ? String(s.amount) : String(s.value ?? '')
  }
  return {
    description: e.description,
    amount: String(e.amount),
    currency: e.currency || base,
    fxRate: String(e.fx_rate ?? ''),
    fxManual: (e.currency || base) !== base,
    date: e.date,
    category: e.category || 'other',
    categoryTouched: true,
    notes: e.notes || '',
    recurrence: e.recurrence || 'none',
    payerMode: (e.payers || []).length > 1 ? 'multiple' : 'single',
    payerId: e.payers?.[0]?.member_id || me?.id || null,
    payerAmounts: Object.fromEntries((e.payers || []).map((p) => [p.member_id, String(p.amount)])),
    method,
    included,
    values,
    items: (e.items || []).map((it) => ({ id: it.id, name: it.name, price: String(it.price), member_ids: [...(it.member_ids || [])] })),
    tax: e.split_meta?.tax ? String(e.split_meta.tax) : '',
    tip: e.split_meta?.tip ? String(e.split_meta.tip) : '',
  }
}

export default function ExpenseFormSheet({ groupId: initialGroupId, expenseId, onClose }) {
  const { state, uid, actions } = useStore()
  const { openGroupForm } = useUI()
  const rates = useRates()
  const existing = expenseId ? state.expenses[expenseId] : null

  const myGroups = useMemo(() => groupsList(state).filter((g) => meIn(state, g.id, uid)), [state, uid])
  const [groupId, setGroupId] = useState(() => {
    if (existing) return existing.group_id
    const candidates = [initialGroupId, localStorage.getItem(LAST_GROUP)]
    return candidates.find((id) => id && myGroups.some((g) => g.id === id)) || myGroups[0]?.id || null
  })
  const group = state.groups[groupId]
  const base = group?.base_currency || 'USD'

  const members = useMemo(() => {
    if (!group) return []
    const list = groupMembers(state, groupId, { uid })
    // Keep removed members that this expense still references.
    if (existing) {
      const refs = new Set([...(existing.payers || []).map((p) => p.member_id), ...(existing.splits || []).map((s) => s.member_id)])
      for (const m of groupMembers(state, groupId, { includeRemoved: true })) if (m.removed && refs.has(m.id)) list.push(m)
    }
    return list
  }, [state, groupId, group, existing, uid])
  const memberIds = members.map((m) => m.id)
  const me = meIn(state, groupId, uid)

  const [f, setF] = useState(() => initForm(existing, group, memberIds, me))
  const [scanOpen, setScanOpen] = useState(false)
  const [showFx, setShowFx] = useState(false)
  const [touched, setTouched] = useState(false)
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }))

  const changeGroup = (gid) => {
    const g = state.groups[gid]
    const ids = groupMembers(state, gid, { uid }).map((m) => m.id)
    setGroupId(gid)
    setF((prev) => ({
      ...prev,
      ...peopleDefaults(g, ids, meIn(state, gid, uid)),
      currency: prev.currency === base ? g.base_currency : prev.currency,
      fxManual: false,
    }))
  }

  // --- money
  const autoRate = convertRate(f.currency, base, rates)
  const fxRate = f.currency === base ? 1 : f.fxManual ? parseAmount(f.fxRate) : autoRate
  const split = computeSplits({
    method: f.method,
    total: f.amount,
    currency: f.currency,
    memberIds,
    included: f.included,
    values: f.values,
    itemized: { items: f.items, tax: f.tax, tip: f.tip },
  })
  const total = fromMinor(split.totalMinor, f.currency)
  const payers = computePayers({ mode: f.payerMode, payerId: f.payerId, amounts: f.payerAmounts, total, currency: f.currency, memberIds })

  const errors = []
  if (!f.description.trim()) errors.push('Add a description')
  if (split.error) errors.push(split.error)
  if (!split.error && payers.error) errors.push(payers.error)
  if (f.currency !== base && !(fxRate > 0)) errors.push('Enter an exchange rate')
  if (!f.date) errors.push('Pick a date')
  const valid = group && errors.length === 0

  const setMethod = (method) => {
    const patch = { method }
    if (method === 'itemized' && f.items.length === 0) patch.items = [{ id: uuid(), name: '', price: '', member_ids: memberIds }]
    if (method === 'exact' && Object.keys(f.values).length === 0) patch.values = {}
    if ((method === 'percent' || method === 'shares') && f.method !== method) {
      const d = group?.default_split?.method === method ? defaultSplitInputs(group, memberIds).values : null
      patch.values = d || Object.fromEntries(memberIds.map((id) => [id, method === 'shares' ? '1' : '']))
    }
    if (method === 'exact' && f.method !== 'exact') patch.values = {}
    set(patch)
  }

  const setPayers = (patch) => {
    if (patch.payerMode === 'multiple' && f.payerMode !== 'multiple' && f.payerId && !Object.keys(f.payerAmounts).length && total > 0) {
      patch.payerAmounts = { [f.payerId]: String(total) }
    }
    set(patch)
  }

  const save = () => {
    setTouched(true)
    if (!valid) return
    let recurrence_next = null
    if (f.recurrence !== 'none') {
      recurrence_next =
        existing && existing.recurrence === f.recurrence && existing.date === f.date && existing.recurrence_next
          ? existing.recurrence_next
          : occurrenceDate(f.date, f.recurrence, 1)
    }
    const expense = {
      ...(existing || {}),
      id: existing?.id,
      group_id: groupId,
      description: f.description.trim().slice(0, 140),
      amount: total,
      currency: f.currency,
      fx_rate: f.currency === base ? 1 : tidyRate(fxRate),
      category: f.category,
      date: f.date,
      notes: f.notes.trim() || null,
      split_method: f.method,
      split_meta: f.method === 'itemized' ? { tax: parseAmount(f.tax) || 0, tip: parseAmount(f.tip) || 0 } : null,
      recurrence: f.recurrence,
      recurrence_next,
      recurrence_parent: existing?.recurrence_parent || null,
      payers: payers.payers,
      splits: split.splits,
      items: f.method === 'itemized' ? cleanItems(f.items, f.currency) : [],
    }
    actions.saveExpense(expense)
    localStorage.setItem(LAST_GROUP, groupId)
    toast({ kind: 'success', message: existing ? 'Expense updated' : `Added “${expense.description}”` })
    onClose()
  }

  if (!myGroups.length && !existing) {
    return (
      <Sheet title="Add expense" onClose={onClose}>
        <EmptyState
          title="Create a group first"
          action={
            <Button onClick={() => openGroupForm()}>
              <Plus className="h-5 w-5" /> Create group
            </Button>
          }
        >
          Expenses live in groups, like “Apartment” or “Ski trip”.
        </EmptyState>
      </Sheet>
    )
  }

  return (
    <Sheet
      title={existing ? 'Edit expense' : 'Add expense'}
      onClose={onClose}
      full
      headerRight={
        <button type="button" className="px-2 font-semibold text-emerald-600 disabled:opacity-40 dark:text-emerald-400" onClick={save} disabled={!valid}>
          Save
        </button>
      }
      footer={
        <>
          {touched && errors[0] && <p className="mb-2 text-center text-[13px] font-medium text-orange-600">{errors[0]}</p>}
          <Button size="lg" className="w-full" onClick={save} disabled={!group}>
            {existing ? 'Save changes' : 'Add expense'}
            {total > 0 && ` · ${formatMoney(total, f.currency)}`}
          </Button>
        </>
      }
    >
      {/* Group */}
      {existing ? (
        <div className="mb-4 flex items-center gap-2 text-sm text-zinc-500">
          <GroupIcon type={group?.type} size={24} /> {group?.name}
        </div>
      ) : (
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {myGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => changeGroup(g.id)}
              className={cx(
                'flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition',
                g.id === groupId ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900',
              )}
            >
              <GroupIcon type={g.type} size={26} className="rounded-full" />
              {g.name}
            </button>
          ))}
        </div>
      )}

      {/* Description + amount */}
      <div className="rounded-2xl bg-white p-4 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
        <div className="flex items-center gap-3">
          <CategoryIcon id={f.category} size={44} />
          <input
            className="min-w-0 flex-1 border-b border-zinc-200 bg-transparent py-2 text-[18px] font-medium outline-none focus:border-emerald-500 dark:border-zinc-700"
            placeholder="What was it for?"
            value={f.description}
            maxLength={140}
            autoFocus={!existing}
            onChange={(e) => {
              const description = e.target.value
              const guess = !f.categoryTouched && guessCategory(description)
              set({ description, ...(guess ? { category: guess } : {}) })
            }}
          />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <select
            aria-label="Currency"
            className="h-11 w-[88px] shrink-0 rounded-xl bg-zinc-100 px-2 text-center font-semibold outline-none dark:bg-zinc-800"
            value={f.currency}
            onChange={(e) => set({ currency: e.target.value, fxManual: false, fxRate: '' })}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
          {f.method === 'itemized' ? (
            <div className="flex-1 border-b border-zinc-200 py-1 text-[32px] font-semibold tabular-nums text-zinc-400 dark:border-zinc-700">
              {formatMoney(total, f.currency)}
              <span className="ml-2 align-middle text-[12px] font-normal">from items</span>
            </div>
          ) : (
            <input
              className="min-w-0 flex-1 border-b border-zinc-200 bg-transparent py-1 text-[32px] font-semibold tabular-nums outline-none focus:border-emerald-500 dark:border-zinc-700"
              inputMode="decimal"
              placeholder="0.00"
              value={f.amount}
              onChange={(e) => set({ amount: e.target.value.replace(/[^\d.,]/g, '') })}
            />
          )}
        </div>

        {f.currency !== base && (
          <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-[13px] dark:bg-zinc-800/60">
            <div className="flex items-center gap-2">
              <span className="flex-1">
                1 {f.currency} = <b className="tabular-nums">{fxRate > 0 ? tidyRate(fxRate) : '?'}</b> {base}
                {total > 0 && fxRate > 0 && <span className="text-zinc-500"> · ≈ {formatMoney(total * fxRate, base)}</span>}
              </span>
              <button type="button" className="flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400" onClick={() => {
                setShowFx(!showFx)
                if (!f.fxManual) set({ fxManual: true, fxRate: String(autoRate ? tidyRate(autoRate) : '') })
              }}>
                <Pencil className="h-3.5 w-3.5" /> Rate
              </button>
            </div>
            {(showFx || (f.fxManual && !existing)) && (
              <div className="mt-2 flex items-center gap-2">
                <input inputMode="decimal" className={cx(inputCls, 'py-2')} value={f.fxRate} onChange={(e) => set({ fxManual: true, fxRate: e.target.value.replace(/[^\d.,]/g, '') })} aria-label="Exchange rate" />
                <Button size="sm" variant="secondary" onClick={() => set({ fxManual: false, fxRate: '' })}>
                  Auto
                </Button>
              </div>
            )}
            <p className="mt-1 text-zinc-500">
              {f.fxManual ? 'Using your rate. ' : `Rates: ${rates.source}${rates.fetchedAt ? `, updated ${timeAgo(rates.fetchedAt)}` : ''}. `}
              The rate is saved with the expense so balances never shift.
            </p>
          </div>
        )}
      </div>

      {/* Paid by */}
      <h3 className="mb-2 mt-5 px-1 text-[13px] font-semibold uppercase tracking-wide text-zinc-500">Paid by</h3>
      <div className="rounded-2xl bg-white p-3 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
        <PayersEditor members={members} meId={me?.id} mode={f.payerMode} payerId={f.payerId} amounts={f.payerAmounts} currency={f.currency} result={payers} onChange={setPayers} />
      </div>

      {/* Split */}
      <div className="mb-2 mt-5 flex items-center justify-between px-1">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-zinc-500">Split</h3>
        {group?.default_split && (
          <button type="button" className="text-[13px] font-medium text-emerald-700 dark:text-emerald-400" onClick={() => set(defaultSplitInputs(group, memberIds))}>
            Use group default
          </button>
        )}
      </div>
      <Segmented size="sm" className="mb-3" value={f.method} onChange={setMethod} options={SPLIT_METHODS.map((m) => ({ value: m.id, label: m.id === 'itemized' ? 'Items' : m.short }))} />
      <p className="-mt-1 mb-2 px-1 text-[13px] text-zinc-500">{SPLIT_METHODS.find((m) => m.id === f.method)?.label}</p>
      <div className={cx(f.method !== 'itemized' && 'rounded-2xl bg-white p-3 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10')}>
        {f.method === 'itemized' ? (
          <ItemizedEditor items={f.items} tax={f.tax} tip={f.tip} members={members} meId={me?.id} currency={f.currency} result={split} onChange={set} onScan={() => setScanOpen(true)} />
        ) : (
          <SplitRows method={f.method} members={members} meId={me?.id} included={f.included} values={f.values} currency={f.currency} result={split} onChange={set} />
        )}
      </div>

      {/* Details */}
      <h3 className="mb-2 mt-5 px-1 text-[13px] font-semibold uppercase tracking-wide text-zinc-500">Details</h3>
      <div className="space-y-3 rounded-2xl bg-white p-3 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
        <div className="-mx-1 flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => set({ category: c.id, categoryTouched: true })}
              className={cx(
                'flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-[13px] transition',
                f.category === c.id ? 'border-emerald-500 bg-emerald-50 font-semibold dark:bg-emerald-950/60' : 'border-zinc-200 dark:border-zinc-700',
              )}
            >
              <CategoryIcon id={c.id} size={22} className="rounded-full" />
              {c.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={<span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5" /> Date</span>}>
            <Input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label={<span className="inline-flex items-center gap-1"><Repeat className="h-3.5 w-3.5" /> Repeat</span>}>
            <Select value={f.recurrence} onChange={(e) => set({ recurrence: e.target.value })}>
              {RECURRENCES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {f.recurrence !== 'none' && (
          <p className="text-[13px] text-zinc-500">A copy is added automatically on each due date (next: {occurrenceDate(f.date || todayISO(), f.recurrence, 1)}).</p>
        )}
        <Field label={<span className="inline-flex items-center gap-1"><StickyNote className="h-3.5 w-3.5" /> Notes</span>}>
          <textarea className={cx(inputCls, 'min-h-[72px] resize-none')} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Optional" maxLength={1000} />
        </Field>
      </div>

      {scanOpen && (
        <ReceiptScanner
          currency={f.currency}
          hasItems={f.items.some((it) => it.name || it.price)}
          onClose={() => setScanOpen(false)}
          onApply={({ items, tax, tip, replace }) => {
            const scanned = items.map((it) => ({ ...it, member_ids: memberIds }))
            const keep = replace ? [] : f.items.filter((it) => it.name || it.price)
            set({ method: 'itemized', items: [...keep, ...scanned], tax: tax || f.tax, tip: tip || f.tip })
            if (!f.description.trim()) set({ description: 'Receipt' })
          }}
        />
      )}
    </Sheet>
  )
}
