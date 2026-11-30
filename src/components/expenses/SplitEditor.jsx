import { Check, Minus, Plus } from 'lucide-react'
import { Avatar, cx, inputCls } from '../ui/primitives.jsx'
import { formatMinor, formatMoney, toMinor } from '../../lib/money.js'

export function MemberChip({ member, label, selected, onClick, small }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border transition active:scale-95',
        small ? 'py-0.5 pl-0.5 pr-2 text-[13px]' : 'py-1 pl-1 pr-3 text-sm',
        selected
          ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
          : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
      )}
    >
      <Avatar member={member} size={small ? 20 : 26} />
      {label}
    </button>
  )
}

/** Paid by: one person, or several with amounts. */
export function PayersEditor({ members, meId, mode, payerId, amounts, currency, result, onChange }) {
  const label = (m) => (m.id === meId ? 'You' : m.name)
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {members.map((m) => (
          <MemberChip key={m.id} member={m} label={label(m)} selected={mode !== 'multiple' && payerId === m.id} onClick={() => onChange({ payerMode: 'single', payerId: m.id })} />
        ))}
        <button
          type="button"
          aria-pressed={mode === 'multiple'}
          onClick={() => onChange({ payerMode: 'multiple' })}
          className={cx(
            'rounded-full border px-3 py-1 text-sm transition active:scale-95',
            mode === 'multiple' ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
          )}
        >
          Multiple people
        </button>
      </div>
      {mode === 'multiple' && (
        <div className="mt-3 space-y-2">
          {members.map((m) => (
            <div key={m.id} className="flex items-center gap-3">
              <Avatar member={m} size={30} />
              <span className="min-w-0 flex-1 truncate">{label(m)}</span>
              <MoneyInput currency={currency} value={amounts[m.id] ?? ''} onChange={(v) => onChange({ payerAmounts: { ...amounts, [m.id]: v } })} />
            </div>
          ))}
          <Status ok={!result.error} text={result.error || 'Payments add up'} />
        </div>
      )}
    </div>
  )
}

export function MoneyInput({ currency, value, onChange, className, placeholder = '0.00' }) {
  return (
    <span className={cx('relative inline-flex w-32 shrink-0 items-center', className)}>
      <input
        inputMode="decimal"
        className={cx(inputCls, 'py-2 pr-12 text-right tabular-nums')}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,-]/g, ''))}
      />
      <span className="pointer-events-none absolute right-3 text-[12px] font-medium text-zinc-400">{currency}</span>
    </span>
  )
}

export function Status({ ok, text }) {
  return (
    <p className={cx('flex items-center gap-1.5 text-[13px] font-medium', ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-orange-600 dark:text-orange-400')}>
      {ok && <Check className="h-4 w-4" />}
      {text}
    </p>
  )
}

/** Equal / exact / percent / shares editor. */
export function SplitRows({ method, members, meId, included, values, currency, result, onChange }) {
  const amountFor = (id) => result.splits.find((s) => s.member_id === id)?.amount || 0
  const label = (m) => (m.id === meId ? 'You' : m.name)
  const setValue = (id, v) => onChange({ values: { ...values, [id]: v } })

  if (method === 'equal') {
    const all = members.every((m) => included[m.id])
    return (
      <div>
        <div className="mb-1 flex justify-end">
          <button type="button" className="text-sm font-medium text-emerald-700 dark:text-emerald-400" onClick={() => onChange({ included: Object.fromEntries(members.map((m) => [m.id, !all])) })}>
            {all ? 'Clear all' : 'Select all'}
          </button>
        </div>
        <div className="divide-y divide-black/5 dark:divide-white/10">
          {members.map((m) => (
            <button key={m.id} type="button" className="flex w-full items-center gap-3 py-2.5 text-left" onClick={() => onChange({ included: { ...included, [m.id]: !included[m.id] } })}>
              <span className={cx('flex h-6 w-6 items-center justify-center rounded-md border-2 transition', included[m.id] ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-zinc-300 dark:border-zinc-600')}>
                {included[m.id] && <Check className="h-4 w-4" strokeWidth={3} />}
              </span>
              <Avatar member={m} size={30} />
              <span className="min-w-0 flex-1 truncate">{label(m)}</span>
              <span className="tabular-nums text-zinc-500">{included[m.id] ? formatMoney(amountFor(m.id), currency) : '—'}</span>
            </button>
          ))}
        </div>
        {result.error && <Status ok={false} text={result.error} />}
      </div>
    )
  }

  if (method === 'exact') {
    return (
      <div className="space-y-2">
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-3">
            <Avatar member={m} size={30} />
            <span className="min-w-0 flex-1 truncate">{label(m)}</span>
            <MoneyInput currency={currency} value={values[m.id] ?? ''} onChange={(v) => setValue(m.id, v)} />
          </div>
        ))}
        <Status ok={!result.error} text={result.error || `${formatMinor(result.totalMinor, currency)} fully assigned`} />
      </div>
    )
  }

  if (method === 'percent') {
    const even = () => {
      const n = members.length
      const base = Math.floor((10000 / n)) / 100
      const extra = Math.round((100 - base * n) * 100) / 100
      onChange({ values: Object.fromEntries(members.map((m, i) => [m.id, String(i === 0 ? Math.round((base + extra) * 100) / 100 : base)])) })
    }
    return (
      <div className="space-y-2">
        <div className="flex justify-end">
          <button type="button" className="text-sm font-medium text-emerald-700 dark:text-emerald-400" onClick={even}>
            Split evenly
          </button>
        </div>
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-3">
            <Avatar member={m} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{label(m)}</span>
              <span className="block text-[12px] tabular-nums text-zinc-500">{formatMoney(amountFor(m.id), currency)}</span>
            </span>
            <span className="relative inline-flex w-24 items-center">
              <input inputMode="decimal" className={cx(inputCls, 'py-2 pr-7 text-right tabular-nums')} placeholder="0" value={values[m.id] ?? ''} onChange={(e) => setValue(m.id, e.target.value.replace(/[^\d.,]/g, ''))} />
              <span className="pointer-events-none absolute right-3 text-zinc-400">%</span>
            </span>
          </div>
        ))}
        <Status ok={!result.error} text={result.error || '100% assigned'} />
      </div>
    )
  }

  if (method === 'shares') {
    const step = (id, d) => {
      const cur = Number(String(values[id] ?? '0').replace(',', '.')) || 0
      setValue(id, String(Math.max(0, Math.round((cur + d) * 100) / 100)))
    }
    return (
      <div className="space-y-2">
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-3">
            <Avatar member={m} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{label(m)}</span>
              <span className="block text-[12px] tabular-nums text-zinc-500">{formatMoney(amountFor(m.id), currency)}</span>
            </span>
            <span className="flex items-center gap-1">
              <button type="button" aria-label={`Fewer shares for ${m.name}`} className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 active:scale-95 dark:bg-zinc-800" onClick={() => step(m.id, -1)}>
                <Minus className="h-4 w-4" />
              </button>
              <span className="inline-flex w-12">
                <input inputMode="decimal" aria-label={`Shares for ${m.name}`} className={cx(inputCls, 'px-1 py-2 text-center tabular-nums')} value={values[m.id] ?? ''} placeholder="0" onChange={(e) => setValue(m.id, e.target.value.replace(/[^\d.,]/g, ''))} />
              </span>
              <button type="button" aria-label={`More shares for ${m.name}`} className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 active:scale-95 dark:bg-zinc-800" onClick={() => step(m.id, 1)}>
                <Plus className="h-4 w-4" />
              </button>
            </span>
          </div>
        ))}
        {result.error ? <Status ok={false} text={result.error} /> : <Status ok text={`${sharesTotal(values, members)} shares total`} />}
      </div>
    )
  }
  return null
}

function sharesTotal(values, members) {
  const t = members.reduce((a, m) => a + (Number(String(values[m.id] ?? '0').replace(',', '.')) || 0), 0)
  return Math.round(t * 100) / 100
}

export function minorOf(v, currency) {
  return toMinor(Number(String(v).replace(',', '.')) || 0, currency)
}
