import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Avatar, Button, Field, Input, Select, Sheet, Toggle, cx, inputCls } from '../ui/primitives.jsx'
import { GROUP_TYPES } from '../ui/icons.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { CURRENCIES } from '../../lib/money.js'
import { navigate } from '../../lib/router.js'
import { pickColor } from '../../lib/people.js'
import { toast } from '../../lib/toast.js'
import { getPrefs } from '../../lib/prefs.js'

export default function GroupFormSheet({ onClose }) {
  const { actions, user, service } = useStore()
  const [name, setName] = useState('')
  const [type, setType] = useState('home')
  const [currency, setCurrency] = useState(getPrefs().displayCurrency || 'USD')
  const [simplify, setSimplify] = useState(true)
  const [people, setPeople] = useState([
    { name: '', email: '' },
    { name: '', email: '' },
  ])

  const update = (i, patch) => setPeople(people.map((p, k) => (k === i ? { ...p, ...patch } : p)))
  const valid = name.trim().length > 0

  const create = () => {
    if (!valid) return
    const id = actions.createGroup({
      name: name.trim(),
      type,
      base_currency: currency,
      simplify_debts: simplify,
      members: people.filter((p) => p.name.trim()).map((p, i) => ({ ...p, color: pickColor(i + 1) })),
    })
    toast({ kind: 'success', message: `Created “${name.trim()}”` })
    onClose()
    navigate(`/group/${id}`)
  }

  return (
    <Sheet title="New group" onClose={onClose} full footer={<Button size="lg" className="w-full" onClick={create} disabled={!valid}>Create group</Button>}>
      <div className="space-y-4">
        <Field label="Group name">
          <Input autoFocus placeholder="e.g. Apartment 4B" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>

        <div>
          <span className="mb-1 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">Type</span>
          <div className="grid grid-cols-4 gap-2">
            {GROUP_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setType(t.id)}
                className={cx(
                  'flex flex-col items-center gap-1 rounded-2xl border-2 py-3 text-sm font-medium transition',
                  type === t.id ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50' : 'border-transparent bg-white dark:bg-zinc-900',
                )}
              >
                <t.icon className="h-6 w-6" style={{ color: t.color }} />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <Field label="Group currency" hint="Balances are kept in this currency. Expenses in other currencies are converted.">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </Field>

        <div>
          <span className="mb-1 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">People</span>
          <div className="space-y-2">
            <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-2 dark:bg-zinc-900">
              <Avatar member={{ name: user?.name, color: pickColor(0) }} size={32} />
              <span className="flex-1 font-medium">{user?.name || 'You'} (you)</span>
            </div>
            {people.map((p, i) => (
              <div key={i} className="rounded-xl bg-white p-2 dark:bg-zinc-900">
                <div className="flex items-center gap-2">
                  <Avatar member={{ name: p.name || '?', color: pickColor(i + 1) }} size={32} />
                  <input className={cx(inputCls, 'py-2')} placeholder="Name" value={p.name} maxLength={60} onChange={(e) => update(i, { name: e.target.value })} />
                  <button type="button" aria-label="Remove person" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={() => setPeople(people.filter((_, k) => k !== i))}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {service.isCloud && (
                  <input className={cx(inputCls, 'mt-2 py-2 text-sm')} type="email" inputMode="email" autoCapitalize="none" placeholder="Email (optional) — they’ll join automatically when they sign in" value={p.email} onChange={(e) => update(i, { email: e.target.value })} />
                )}
              </div>
            ))}
            <Button variant="ghost" className="w-full" onClick={() => setPeople([...people, { name: '', email: '' }])}>
              <Plus className="h-5 w-5" /> Add person
            </Button>
          </div>
        </div>

        <div className="rounded-2xl bg-white px-3 dark:bg-zinc-900">
          <Toggle checked={simplify} onChange={setSimplify} label="Simplify debts" description="Fewer payments to settle up. You can change this later." />
        </div>
      </div>
    </Sheet>
  )
}
