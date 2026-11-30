// Spending charts: category breakdown, your share vs group total by month,
// and who paid vs who consumed. Lazy-loaded (Recharts is the heaviest dependency).
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Table2 } from 'lucide-react'
import { Card, Segmented, Select, cx } from '../ui/primitives.jsx'
import { CategoryIcon } from '../ui/icons.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { usePrefs, isDark } from '../../lib/prefs.js'
import { useRates } from '../../lib/useRates.js'
import { groupMembers, meIn, personKey } from '../../lib/selectors.js'
import { baseAmountMinor, rateToBase } from '../../lib/balances.js'
import { category, CATEGORIES } from '../../lib/categories.js'
import { convertRate } from '../../lib/currency.js'
import { decimals, formatMinor, toMinor } from '../../lib/money.js'
import { addMonths, monthKey, shortMonthLabel, todayISO } from '../../lib/dates.js'

// Validated categorical palette (slots 1-3), light and dark steps.
const PALETTE = {
  light: { s1: '#2a78d6', s2: '#eb6834', s3: '#1baf7a', grid: '#e1e0d9', axis: '#c3c2b7', muted: '#898781', hover: 'rgba(11,11,11,0.05)', bar: '#059669' },
  dark: { s1: '#3987e5', s2: '#d95926', s3: '#199e70', grid: '#2c2c2a', axis: '#383835', muted: '#898781', hover: 'rgba(255,255,255,0.06)', bar: '#10b981' },
}

const PERIODS = [
  { value: '1m', label: '30 days' },
  { value: '3m', label: '3 months' },
  { value: '12m', label: '12 months' },
  { value: 'all', label: 'All time' },
]

export default function ChartsPanel({ initialGroup }) {
  const { state, uid } = useStore()
  const [prefs] = usePrefs()
  const rates = useRates()
  const [groupId, setGroupId] = useState(initialGroup && state.groups[initialGroup] ? initialGroup : '')
  const [period, setPeriod] = useState('3m')
  const c = isDark() ? PALETTE.dark : PALETTE.light

  const myGroups = useMemo(() => Object.values(state.groups).filter((g) => meIn(state, g.id, uid)).sort((a, b) => a.name.localeCompare(b.name)), [state, uid])

  const data = useMemo(() => {
    const today = todayISO()
    const start = period === '1m' ? addMonths(today, -1) : period === '3m' ? addMonths(today, -3) : period === '12m' ? addMonths(today, -12) : null
    const groups = groupId ? [state.groups[groupId]].filter(Boolean) : myGroups
    const display = groupId ? state.groups[groupId]?.base_currency || 'USD' : prefs.displayCurrency || 'USD'
    let mixed = false
    const factorFor = (base) => {
      if (base === display) return 1
      mixed = true
      return convertRate(base, display, rates) || 1
    }
    const conv = (minorBase, base) => toMinor((minorBase / 10 ** decimals(base)) * factorFor(base), display)

    const totals = { spent: 0, share: 0, paid: 0, count: 0 }
    const byCat = {}
    const byMonth = {}
    const byPerson = new Map()

    for (const g of groups) {
      const me = meIn(state, g.id, uid)
      const base = g.base_currency
      const memberById = Object.fromEntries(groupMembers(state, g.id, { includeRemoved: true }).map((m) => [m.id, m]))
      for (const e of Object.values(state.expenses)) {
        if (e.group_id !== g.id || e.deleted_at) continue
        if (start && e.date < start) continue
        const amt = conv(baseAmountMinor(e, base), base)
        const rate = rateToBase(e, base)
        const toDisp = (major) => conv(toMinor(Number(major) * rate, base), base)
        const mine = me ? (e.splits || []).filter((s) => s.member_id === me.id).reduce((a, s) => a + toDisp(s.amount), 0) : 0
        const paid = me ? (e.payers || []).filter((p) => p.member_id === me.id).reduce((a, p) => a + toDisp(p.amount), 0) : 0
        totals.spent += amt
        totals.share += mine
        totals.paid += paid
        totals.count += 1
        byCat[e.category] = (byCat[e.category] || 0) + amt
        const mk = monthKey(e.date)
        const mo = (byMonth[mk] ||= { total: 0, mine: 0 })
        mo.total += amt
        mo.mine += mine
        const bump = (memberId, field, v) => {
          const m = memberById[memberId]
          if (!m) return
          const key = personKey(m)
          const p = byPerson.get(key) || { name: m.user_id === uid ? 'You' : m.name, paid: 0, share: 0 }
          p[field] += v
          byPerson.set(key, p)
        }
        for (const p of e.payers || []) bump(p.member_id, 'paid', toDisp(p.amount))
        for (const s of e.splits || []) bump(s.member_id, 'share', toDisp(s.amount))
      }
    }

    // Continuous months (max 12) so gaps show as empty, not skipped.
    const keys = Object.keys(byMonth).sort()
    const months = []
    if (keys.length) {
      const last = monthKey(today)
      let k = start ? monthKey(start) : keys[0]
      const first = addMonths(`${last}-01`, -11).slice(0, 7)
      if (k < first) k = first
      while (k <= last) {
        months.push({ key: k, label: shortMonthLabel(k), total: (byMonth[k]?.total || 0) / 10 ** decimals(display), mine: (byMonth[k]?.mine || 0) / 10 ** decimals(display) })
        k = addMonths(`${k}-01`, 1).slice(0, 7)
      }
    }

    const cats = CATEGORIES.map((cat) => ({ ...cat, value: byCat[cat.id] || 0 }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value)
    const people = [...byPerson.values()]
      .map((p) => ({ ...p, paidMajor: p.paid / 10 ** decimals(display), shareMajor: p.share / 10 ** decimals(display) }))
      .sort((a, b) => b.paid + b.share - (a.paid + a.share))
      .slice(0, 8)
    return { display, mixed, totals, cats, months, people }
  }, [state, uid, groupId, period, myGroups, prefs.displayCurrency, rates])

  const { display, totals, cats, months, people, mixed } = data
  const fmt = (minor) => formatMinor(minor, display)
  const fmtMajor = (v) => formatMinor(Math.round(v * 10 ** decimals(display)), display)
  const fmtAxis = (v) => formatMinor(Math.round(v * 10 ** decimals(display)), display, { compact: true })

  return (
    <div className="space-y-4">
      {/* Filters: one row above the charts */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} className="sm:w-56">
          <option value="">All groups</option>
          {myGroups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
        <Segmented size="sm" className="flex-1" value={period} onChange={setPeriod} options={PERIODS} />
      </div>
      {mixed && <p className="px-1 text-[12px] text-zinc-500">Groups in other currencies are converted to {display} at today’s approximate rates (change in Account).</p>}

      {totals.count === 0 ? (
        <Card className="p-8 text-center text-zinc-500">No expenses in this period.</Card>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Group spending" value={fmt(totals.spent)} />
            <Stat label="Your share" value={fmt(totals.share)} />
            <Stat label="You paid" value={fmt(totals.paid)} />
          </div>

          <ChartCard title="By category" subtitle={`${totals.count} expenses`} table={<SimpleTable head={['Category', 'Amount', '%']} rows={cats.map((x) => [x.label, fmt(x.value), `${Math.round((x.value / totals.spent) * 100)}%`])} />}>
            <ul className="space-y-2.5">
              {cats.map((x) => {
                const pct = x.value / totals.spent
                return (
                  <li key={x.id} className="flex items-center gap-3">
                    <CategoryIcon id={x.id} size={32} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate font-medium">{category(x.id).label}</span>
                        <span className="shrink-0 tabular-nums text-zinc-600 dark:text-zinc-300">
                          {fmt(x.value)} <span className="text-zinc-400">· {Math.round(pct * 100)}%</span>
                        </span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <div className="h-2 rounded-full" style={{ width: `${Math.max(2, pct * 100)}%`, background: c.bar }} />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </ChartCard>

          {months.length > 0 && (
            <ChartCard
              title="Your share vs group total"
              subtitle="Per month"
              legend={[
                { label: 'Group total', color: c.s1 },
                { label: 'Your share', color: c.s2 },
              ]}
              table={<SimpleTable head={['Month', 'Group total', 'Your share']} rows={months.map((m) => [m.label, fmtMajor(m.total), fmtMajor(m.mine)])} />}
            >
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={months} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="22%">
                    <CartesianGrid vertical={false} stroke={c.grid} />
                    <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: c.axis }} tick={{ fill: c.muted, fontSize: 12 }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: c.muted, fontSize: 11 }} width={52} tickFormatter={fmtAxis} />
                    <Tooltip cursor={{ fill: c.hover }} content={<ChartTooltip format={fmtMajor} />} />
                    <Bar dataKey="total" name="Group total" fill={c.s1} radius={[4, 4, 0, 0]} maxBarSize={20} />
                    <Bar dataKey="mine" name="Your share" fill={c.s2} radius={[4, 4, 0, 0]} maxBarSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {people.length > 0 && (
            <ChartCard
              title="Who paid vs who spent"
              subtitle="Paid = money put in · Share = what their part cost"
              legend={[
                { label: 'Paid', color: c.s3 },
                { label: 'Share', color: c.s2 },
              ]}
              table={<SimpleTable head={['Person', 'Paid', 'Share', 'Difference']} rows={people.map((p) => [p.name, fmt(p.paid), fmt(p.share), fmt(p.paid - p.share)])} />}
            >
              <div style={{ height: people.length * 56 + 30 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={people} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
                    <CartesianGrid horizontal={false} stroke={c.grid} />
                    <XAxis type="number" tickLine={false} axisLine={{ stroke: c.axis }} tick={{ fill: c.muted, fontSize: 11 }} tickFormatter={fmtAxis} />
                    <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={64} tick={{ fill: c.muted, fontSize: 12 }} />
                    <Tooltip cursor={{ fill: c.hover }} content={<ChartTooltip format={fmtMajor} />} />
                    <Bar dataKey="paidMajor" name="Paid" fill={c.s3} radius={[0, 4, 4, 0]} maxBarSize={16} />
                    <Bar dataKey="shareMajor" name="Share" fill={c.s2} radius={[0, 4, 4, 0]} maxBarSize={16} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}
        </>
      )}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <Card className="p-3">
      <p className="text-[12px] text-zinc-500">{label}</p>
      <p className="mt-0.5 truncate text-[17px] font-semibold">{value}</p>
    </Card>
  )
}

function ChartCard({ title, subtitle, legend, table, children }) {
  const [showTable, setShowTable] = useState(false)
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {subtitle && <p className="text-[12px] text-zinc-500">{subtitle}</p>}
        </div>
        <button type="button" aria-pressed={showTable} onClick={() => setShowTable(!showTable)} className={cx('flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium', showTable ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500')}>
          <Table2 className="h-3.5 w-3.5" /> Table
        </button>
      </div>
      {legend && !showTable && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-zinc-600 dark:text-zinc-300">
          {legend.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>
      )}
      {showTable ? table : children}
    </Card>
  )
}

function SimpleTable({ head, rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="text-left text-[12px] text-zinc-500">
            {head.map((h, i) => (
              <th key={h} className={cx('pb-1 font-medium', i > 0 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k} className="border-t border-black/5 dark:border-white/10">
              {r.map((v, i) => (
                <td key={i} className={cx('py-1.5', i > 0 && 'text-right')}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ChartTooltip({ active, payload, label, format }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl bg-white px-3 py-2 text-[13px] shadow-lg ring-1 ring-black/10 dark:bg-zinc-800 dark:ring-white/10">
      <p className="mb-1 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color || p.fill }} />
          <span className="text-zinc-500 dark:text-zinc-400">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">{format(p.value)}</span>
        </p>
      ))}
    </div>
  )
}
