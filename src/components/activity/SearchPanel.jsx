// Search & filters: text, group, category, payer, date range and amount.
import { useMemo, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Button, Card, Field, Input, Select, cx, inputCls } from '../ui/primitives.jsx'
import { ExpenseRow } from '../expenses/ExpenseRow.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { navigate } from '../../lib/router.js'
import { byDateDesc, groupMembers, meIn, personKey } from '../../lib/selectors.js'
import { baseAmountMinor } from '../../lib/balances.js'
import { CATEGORIES } from '../../lib/categories.js'
import { formatMinor, fromMinor, parseAmount } from '../../lib/money.js'

const empty = { text: '', group: '', category: '', payer: '', from: '', to: '', min: '', max: '' }

export default function SearchPanel({ initialGroup }) {
  const { state, uid } = useStore()
  const [f, setF] = useState({ ...empty, group: initialGroup || '' })
  const [open, setOpen] = useState(false)
  const set = (patch) => setF((x) => ({ ...x, ...patch }))

  const groups = useMemo(() => Object.values(state.groups).sort((a, b) => a.name.localeCompare(b.name)), [state.groups])
  const people = useMemo(() => {
    const map = new Map()
    for (const g of groups) for (const m of groupMembers(state, g.id, { includeRemoved: true })) {
      const k = personKey(m)
      if (!map.has(k)) map.set(k, { key: k, name: m.user_id === uid ? 'You' : m.name })
    }
    return [...map.values()].sort((a, b) => (a.name === 'You' ? -1 : b.name === 'You' ? 1 : a.name.localeCompare(b.name)))
  }, [groups, state, uid])

  const results = useMemo(() => {
    const q = f.text.trim().toLowerCase()
    const min = parseAmount(f.min)
    const max = parseAmount(f.max)
    return Object.values(state.expenses)
      .filter((e) => {
        if (e.deleted_at) return false
        const g = state.groups[e.group_id]
        if (!g) return false
        if (f.group && e.group_id !== f.group) return false
        if (f.category && e.category !== f.category) return false
        if (f.from && e.date < f.from) return false
        if (f.to && e.date > f.to) return false
        const amt = fromMinor(baseAmountMinor(e, g.base_currency), g.base_currency)
        if (Number.isFinite(min) && amt < min) return false
        if (Number.isFinite(max) && amt > max) return false
        if (f.payer && !(e.payers || []).some((p) => state.members[p.member_id] && personKey(state.members[p.member_id]) === f.payer)) return false
        if (q) {
          const hay = [e.description, e.notes, e.category, g.name, ...(e.items || []).map((i) => i.name)].join(' ').toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort(byDateDesc)
  }, [state, f])

  const totals = useMemo(() => {
    const t = {}
    for (const e of results) {
      const g = state.groups[e.group_id]
      t[g.base_currency] = (t[g.base_currency] || 0) + baseAmountMinor(e, g.base_currency)
    }
    return t
  }, [results, state.groups])

  const activeFilters = Object.entries(f).filter(([k, v]) => k !== 'text' && v).length
  const anything = f.text || activeFilters

  return (
    <div>
      <div className="flex gap-2">
        <span className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input type="search" className={cx(inputCls, 'pl-10')} placeholder="Search expenses, notes, items…" value={f.text} onChange={(e) => set({ text: e.target.value })} />
        </span>
        <button
          type="button"
          aria-label="Filters"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cx('relative flex h-[46px] w-[46px] items-center justify-center rounded-xl', open || activeFilters ? 'bg-emerald-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800')}
        >
          <SlidersHorizontal className="h-5 w-5" />
          {activeFilters > 0 && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-[11px] font-bold text-white">{activeFilters}</span>}
        </button>
      </div>

      {open && (
        <Card className="mt-3 grid grid-cols-2 gap-3 p-4">
          <Field label="Group" className="col-span-2">
            <Select value={f.group} onChange={(e) => set({ group: e.target.value })}>
              <option value="">All groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Category">
            <Select value={f.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">Any</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Paid by">
            <Select value={f.payer} onChange={(e) => set({ payer: e.target.value })}>
              <option value="">Anyone</option>
              {people.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From">
            <Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
          </Field>
          <Field label="To">
            <Input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
          </Field>
          <Field label="Min amount" hint="In the group’s currency">
            <Input inputMode="decimal" value={f.min} onChange={(e) => set({ min: e.target.value })} placeholder="0" />
          </Field>
          <Field label="Max amount">
            <Input inputMode="decimal" value={f.max} onChange={(e) => set({ max: e.target.value })} placeholder="Any" />
          </Field>
          {activeFilters > 0 && (
            <Button variant="secondary" className="col-span-2" onClick={() => setF({ ...empty, text: f.text })}>
              <X className="h-4 w-4" /> Clear filters
            </Button>
          )}
        </Card>
      )}

      <p className="mb-2 mt-4 px-1 text-[13px] text-zinc-500">
        {results.length} expense{results.length === 1 ? '' : 's'}
        {Object.entries(totals).map(([cur, v]) => ` · ${formatMinor(v, cur)}`)}
        {!anything && ' (all)'}
      </p>
      {results.length > 0 && (
        <Card className="divide-y divide-black/5 overflow-hidden dark:divide-white/10">
          {results.slice(0, 200).map((e) => {
            const g = state.groups[e.group_id]
            return <ExpenseRow key={e.id} expense={e} group={g} state={state} meId={meIn(state, g.id, uid)?.id} showGroup onClick={() => navigate(`/expense/${e.id}`)} />
          })}
        </Card>
      )}
      {results.length > 200 && <p className="mt-2 text-center text-[13px] text-zinc-500">Showing the latest 200. Narrow your search to see more.</p>}
    </div>
  )
}
