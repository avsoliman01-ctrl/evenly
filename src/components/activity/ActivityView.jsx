import { lazy, Suspense, useMemo, useState } from 'react'
import { Activity, BarChart3, Search } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Button, Card, EmptyState, Segmented, Spinner, cx } from '../ui/primitives.jsx'
import { CategoryIcon } from '../ui/icons.jsx'
import SearchPanel from './SearchPanel.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { navigate } from '../../lib/router.js'
import { actorName, meIn } from '../../lib/selectors.js'
import { memberInvolvement } from '../../lib/balances.js'
import { formatMinor, formatMoney } from '../../lib/money.js'
import { timeAgo } from '../../lib/dates.js'

const ChartsPanel = lazy(() => import('./ChartsPanel.jsx'))

export default function ActivityView({ query }) {
  const tab = query.tab || 'activity'
  const setTab = (t) => navigate(`/activity?tab=${t}${query.group ? `&group=${query.group}` : ''}`, { replace: true })
  return (
    <AppPage title={tab === 'charts' ? 'Spending' : tab === 'search' ? 'Search' : 'Activity'} wide={tab === 'charts'}>
      <Segmented
        className="mb-4"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'activity', label: 'Activity', icon: <Activity className="h-4 w-4" /> },
          { value: 'search', label: 'Search', icon: <Search className="h-4 w-4" /> },
          { value: 'charts', label: 'Charts', icon: <BarChart3 className="h-4 w-4" /> },
        ]}
      />
      {tab === 'activity' && <Feed />}
      {tab === 'search' && <SearchPanel initialGroup={query.group} />}
      {tab === 'charts' && (
        <Suspense fallback={<div className="flex justify-center py-10"><Spinner /></div>}>
          <ChartsPanel initialGroup={query.group} />
        </Suspense>
      )}
    </AppPage>
  )
}

function Feed() {
  const { state, uid, actions } = useStore()
  const [limit, setLimit] = useState(50)

  const events = useMemo(() => {
    const out = []
    const t = (x) => Date.parse(x || 0) || 0
    for (const e of Object.values(state.expenses)) {
      const g = state.groups[e.group_id]
      if (!g) continue
      out.push({ ts: t(e.created_at), kind: 'add', e, g, actor: e.created_by })
      if (e.deleted_at) out.push({ ts: t(e.deleted_at), kind: 'delete', e, g, actor: e.deleted_by })
      else if (t(e.updated_at) - t(e.created_at) > 5000 && e.updated_by) out.push({ ts: t(e.updated_at), kind: 'edit', e, g, actor: e.updated_by })
    }
    for (const s of Object.values(state.settlements)) {
      const g = state.groups[s.group_id]
      if (!g) continue
      out.push({ ts: t(s.created_at), kind: 'pay', s, g, actor: s.created_by })
      if (s.deleted_at) out.push({ ts: t(s.deleted_at), kind: 'unpay', s, g, actor: s.deleted_by })
    }
    for (const g of Object.values(state.groups)) out.push({ ts: t(g.created_at), kind: 'group', g, actor: g.created_by })
    return out.sort((a, b) => b.ts - a.ts)
  }, [state])

  if (!events.length) return <EmptyState icon={<Activity className="h-8 w-8" />} title="Nothing yet">Expenses and payments from all your groups appear here.</EmptyState>

  return (
    <>
      <Card className="divide-y divide-black/5 overflow-hidden dark:divide-white/10">
        {events.slice(0, limit).map((ev, i) => (
          <FeedRow key={`${ev.kind}-${ev.e?.id || ev.s?.id || ev.g.id}-${i}`} ev={ev} state={state} uid={uid} onRestore={actions.restoreExpense} />
        ))}
      </Card>
      {events.length > limit && (
        <Button variant="ghost" className="mt-3 w-full" onClick={() => setLimit(limit + 50)}>
          Show more
        </Button>
      )}
    </>
  )
}

function FeedRow({ ev, state, uid, onRestore }) {
  const who = actorName(state, ev.g.id, ev.actor, uid)
  const me = meIn(state, ev.g.id, uid)
  const name = (id) => (id === me?.id ? 'you' : state.members[id]?.name || 'someone')
  let icon
  let text
  let sub = null
  let onClick
  let action = null

  if (ev.e) {
    const e = ev.e
    icon = <CategoryIcon id={e.category} size={38} />
    const verb = ev.kind === 'add' ? 'added' : ev.kind === 'edit' ? 'updated' : 'deleted'
    text = (
      <>
        <b>{who}</b> {verb} “{e.description}” in <b>{ev.g.name}</b>
      </>
    )
    onClick = () => navigate(`/expense/${e.id}`)
    if (me && ev.kind !== 'delete') {
      const inv = memberInvolvement(e, me.id, ev.g.base_currency)
      if (inv.net > 0) sub = <span className="text-emerald-600 dark:text-emerald-400">You get back {formatMinor(inv.net, ev.g.base_currency)}</span>
      else if (inv.net < 0) sub = <span className="text-orange-600 dark:text-orange-400">You owe {formatMinor(-inv.net, ev.g.base_currency)}</span>
      else sub = <span className="text-zinc-500">{formatMoney(e.amount, e.currency)} · not involved</span>
    }
    if (ev.kind === 'delete' && e.deleted_at)
      action = (
        <Button size="sm" variant="secondary" onClick={(x) => { x.stopPropagation(); onRestore(e.id) }}>
          Restore
        </Button>
      )
  } else if (ev.s) {
    const s = ev.s
    icon = <CategoryIcon id="payment" size={38} />
    text = (
      <>
        <b>{who}</b> {ev.kind === 'pay' ? 'recorded' : 'deleted'} a payment: {name(s.from_member)} paid {name(s.to_member)} {formatMoney(s.amount, s.currency || ev.g.base_currency)} in <b>{ev.g.name}</b>
      </>
    )
    onClick = () => navigate(`/group/${ev.g.id}`)
  } else {
    icon = <CategoryIcon id="other" size={38} />
    text = (
      <>
        <b>{who}</b> created the group <b>{ev.g.name}</b>
      </>
    )
    onClick = () => navigate(`/group/${ev.g.id}`)
  }

  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(k) => k.key === 'Enter' && onClick()} className={cx('flex cursor-pointer items-start gap-3 px-4 py-3 active:bg-zinc-50 dark:active:bg-zinc-800/60', ev.kind === 'delete' && 'opacity-80')}>
      {icon}
      <div className="min-w-0 flex-1 text-[15px]">
        <p className={cx(ev.kind === 'delete' && 'text-zinc-500')}>{text}</p>
        <p className="text-[13px]">
          {sub}
          {sub && <span className="text-zinc-400"> · </span>}
          <span className="text-zinc-400">{timeAgo(ev.ts)}</span>
        </p>
      </div>
      {action}
    </div>
  )
}
