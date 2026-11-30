// Receipt-style split: each line item is shared by the people who had it;
// tax and tip are spread in proportion to everyone's item subtotal.
import { Camera, Plus, Trash2 } from 'lucide-react'
import { Avatar, Button, Field, cx, inputCls } from '../ui/primitives.jsx'
import { MemberChip, MoneyInput, Status } from './SplitEditor.jsx'
import { formatMinor, fromMinor, parseAmount, roundMoney } from '../../lib/money.js'
import { uuid } from '../../lib/ids.js'

export default function ItemizedEditor({ items, tax, tip, members, meId, currency, result, onChange, onScan }) {
  const label = (m) => (m.id === meId ? 'You' : m.name)
  const allIds = members.map((m) => m.id)
  const setItems = (next) => onChange({ items: next })
  const update = (i, patch) => setItems(items.map((it, k) => (k === i ? { ...it, ...patch } : it)))
  const toggle = (i, id) => {
    const cur = items[i].member_ids
    update(i, { member_ids: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] })
  }
  const r = result.itemized
  const subtotal = r ? fromMinor(r.itemsMinor, currency) : 0
  const setTipPct = (pct) => onChange({ tip: String(roundMoney((subtotal * pct) / 100, currency)) })

  return (
    <div className="space-y-3">
      <Button variant="secondary" className="w-full" onClick={onScan}>
        <Camera className="h-5 w-5" /> Scan a receipt
      </Button>

      {items.map((it, i) => (
        <div key={it.id || i} className="rounded-2xl bg-white p-3 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
          <div className="flex items-center gap-2">
            <input className={cx(inputCls, 'min-w-0 flex-1 py-2')} placeholder={`Item ${i + 1}`} value={it.name} onChange={(e) => update(i, { name: e.target.value })} />
            <MoneyInput currency={currency} value={it.price} onChange={(v) => update(i, { price: v })} className="w-28" />
            <button type="button" aria-label="Remove item" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-zinc-800" onClick={() => setItems(items.filter((_, k) => k !== i))}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {members.map((m) => (
              <MemberChip key={m.id} small member={m} label={label(m)} selected={it.member_ids.includes(m.id)} onClick={() => toggle(i, m.id)} />
            ))}
            <button
              type="button"
              className="rounded-full px-2 py-0.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-400"
              onClick={() => update(i, { member_ids: it.member_ids.length === allIds.length ? [] : allIds })}
            >
              {it.member_ids.length === allIds.length ? 'None' : 'Everyone'}
            </button>
          </div>
        </div>
      ))}

      <Button variant="ghost" className="w-full" onClick={() => setItems([...items, { id: uuid(), name: '', price: '', member_ids: allIds }])}>
        <Plus className="h-5 w-5" /> Add item
      </Button>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Tax">
          <MoneyInput currency={currency} value={tax} onChange={(v) => onChange({ tax: v })} className="w-full" />
        </Field>
        <Field label="Tip">
          <MoneyInput currency={currency} value={tip} onChange={(v) => onChange({ tip: v })} className="w-full" />
        </Field>
      </div>
      <div className="flex items-center gap-2 text-[13px] text-zinc-500">
        Tip on subtotal:
        {[15, 18, 20, 25].map((p) => (
          <button key={p} type="button" className="rounded-full bg-zinc-100 px-2.5 py-1 font-medium text-zinc-700 active:scale-95 dark:bg-zinc-800 dark:text-zinc-200" onClick={() => setTipPct(p)}>
            {p}%
          </button>
        ))}
      </div>

      {r && Object.keys(r.perMember).length > 0 && (
        <div className="rounded-2xl bg-white p-3 text-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
          <div className="mb-1 grid grid-cols-[1fr_auto_auto_auto] gap-x-3 text-[12px] text-zinc-500">
            <span />
            <span className="text-right">Items</span>
            <span className="text-right">Tax+tip</span>
            <span className="text-right">Total</span>
          </div>
          {members
            .filter((m) => r.perMember[m.id])
            .map((m) => {
              const p = r.perMember[m.id]
              return (
                <div key={m.id} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 py-1 tabular-nums">
                  <span className="flex min-w-0 items-center gap-2">
                    <Avatar member={m} size={22} />
                    <span className="truncate">{label(m)}</span>
                  </span>
                  <span className="text-right text-zinc-500">{formatMinor(p.subtotal, currency)}</span>
                  <span className="text-right text-zinc-500">{formatMinor(p.tax + p.tip, currency)}</span>
                  <span className="text-right font-semibold">{formatMinor(p.total, currency)}</span>
                </div>
              )
            })}
          <div className="mt-2 flex justify-between border-t border-black/5 pt-2 font-semibold dark:border-white/10">
            <span>Receipt total</span>
            <span className="tabular-nums">{formatMinor(r.totalMinor, currency)}</span>
          </div>
        </div>
      )}
      {result.error && <Status ok={false} text={result.error} />}
    </div>
  )
}

/** Normalise parsed/edited items before saving. */
export function cleanItems(items, currency) {
  return items
    .filter((it) => it.name.trim() || parseAmount(it.price))
    .map((it, i) => ({ id: it.id || uuid(), name: it.name.trim() || `Item ${i + 1}`, price: roundMoney(parseAmount(it.price) || 0, currency), member_ids: it.member_ids, position: i }))
}
