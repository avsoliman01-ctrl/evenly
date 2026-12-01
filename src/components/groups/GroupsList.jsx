import { useEffect, useMemo, useState } from 'react'
import { Archive, ChevronDown, ChevronRight, FlaskConical, Plus, UserPlus, Users } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Amount, Button, Card, EmptyState, IconButton, SectionTitle, cx } from '../ui/primitives.jsx'
import { GroupIcon } from '../ui/icons.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { navigate, useRoute } from '../../lib/router.js'
import { groupMembers, totalsByCurrency, userGroupSummaries } from '../../lib/selectors.js'
import { formatMinor } from '../../lib/money.js'
import PaymentAlerts from '../settle/PaymentAlerts.jsx'

export default function GroupsList() {
  const { state, uid, service, isDemo, actions } = useStore()
  const { openGroupForm, openJoin } = useUI()
  const [showArchived, setShowArchived] = useState(false)
  const route = useRoute()

  // Invite links look like #/groups?join=CODE
  useEffect(() => {
    if (route.query.join && service.capabilities.invites) {
      openJoin({ code: route.query.join })
      navigate('/groups', { replace: true })
    }
  }, [route.query.join]) // eslint-disable-line react-hooks/exhaustive-deps

  const summaries = useMemo(() => userGroupSummaries(state, uid), [state, uid])
  const active = summaries.filter((s) => !s.group.archived).sort(sortByActivity(state))
  const archived = summaries.filter((s) => s.group.archived)
  const totals = useMemo(() => totalsByCurrency(summaries), [summaries])

  return (
    <AppPage
      title="Groups"
      actions={
        <>
          {service.capabilities.invites && (
            <IconButton label="Join with invite code" onClick={() => openJoin()}>
              <UserPlus className="h-5 w-5" />
            </IconButton>
          )}
          <IconButton label="Create group" onClick={() => openGroupForm()}>
            <Plus className="h-6 w-6" />
          </IconButton>
        </>
      }
    >
      {summaries.length === 0 ? (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="No groups yet"
          action={
            <div className="flex flex-col items-center gap-2">
              <Button onClick={() => openGroupForm()}>
                <Plus className="h-5 w-5" /> Create a group
              </Button>
              {service.capabilities.invites && (
                <Button variant="secondary" onClick={() => openJoin()}>
                  <UserPlus className="h-5 w-5" /> Join with a code
                </Button>
              )}
              {!isDemo && (
                <Button variant="ghost" onClick={actions.enterDemo}>
                  <FlaskConical className="h-4 w-4" /> Explore with sample data
                </Button>
              )}
            </div>
          }
        >
          Create a group for your home, a trip or anything you share, then add the people you split with.
        </EmptyState>
      ) : (
        <>
          <PaymentAlerts />
          <OverallCard totals={totals} />
          <div className="mt-4 space-y-3">
            {active.map((s) => (
              <GroupCard key={s.group.id} summary={s} state={state} />
            ))}
          </div>
          {archived.length > 0 && (
            <>
              <SectionTitle
                action={
                  <button type="button" className="flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400" onClick={() => setShowArchived(!showArchived)}>
                    {showArchived ? 'Hide' : 'Show'} <ChevronDown className={cx('h-4 w-4 transition', showArchived && 'rotate-180')} />
                  </button>
                }
              >
                <span className="inline-flex items-center gap-1.5">
                  <Archive className="h-3.5 w-3.5" /> Archived ({archived.length})
                </span>
              </SectionTitle>
              {showArchived && (
                <div className="space-y-3 opacity-80">
                  {archived.map((s) => (
                    <GroupCard key={s.group.id} summary={s} state={state} />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </AppPage>
  )
}

function sortByActivity(state) {
  const last = {}
  for (const e of Object.values(state.expenses)) if (!e.deleted_at) last[e.group_id] = Math.max(last[e.group_id] || 0, Date.parse(e.created_at || 0) || 0)
  return (a, b) => (last[b.group.id] || Date.parse(b.group.created_at) || 0) - (last[a.group.id] || Date.parse(a.group.created_at) || 0)
}

function OverallCard({ totals }) {
  const entries = Object.entries(totals).filter(([, t]) => t.owe || t.owed)
  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-emerald-500 to-teal-600 px-5 py-4 text-white">
        <p className="text-sm/5 opacity-90">Overall</p>
        {entries.length === 0 ? (
          <p className="text-xl font-semibold">You’re all settled up 🎉</p>
        ) : (
          entries.map(([cur, t]) => (
            <p key={cur} className="text-xl font-semibold tabular-nums">
              {t.net >= 0 ? 'You are owed ' : 'You owe '}
              {formatMinor(Math.abs(t.net), cur)}
            </p>
          ))
        )}
      </div>
      {entries.length > 0 && (
        <div className="grid grid-cols-2 divide-x divide-black/5 text-sm dark:divide-white/10">
          <div className="px-5 py-3">
            <p className="text-zinc-500 dark:text-zinc-400">You owe</p>
            {entries.map(([cur, t]) => (
              <Amount key={cur} minor={-t.owe} currency={cur} className="block text-base" />
            ))}
          </div>
          <div className="px-5 py-3">
            <p className="text-zinc-500 dark:text-zinc-400">You are owed</p>
            {entries.map(([cur, t]) => (
              <Amount key={cur} minor={t.owed} currency={cur} className="block text-base" />
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}

function GroupCard({ summary, state }) {
  const { group, myNet, myDebts, currency, bal } = summary
  const members = groupMembers(state, group.id)
  const name = (id) => state.members[id]?.name || 'Someone'
  const hasExpenses = bal.totalSpent > 0 || Object.keys(bal.nets).length > 0
  return (
    <Card>
      <button type="button" className="flex w-full items-center gap-3 p-4 text-left active:opacity-80" onClick={() => navigate(`/group/${group.id}`)}>
        <GroupIcon type={group.type} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold">{group.name}</span>
          <span className="block text-[13px] text-zinc-500 dark:text-zinc-400">
            {members.length} {members.length === 1 ? 'person' : 'people'} · {currency}
          </span>
          {myNet !== 0 ? (
            <span className="mt-1 block text-sm">
              {myNet > 0 ? 'you are owed ' : 'you owe '}
              <Amount minor={myNet} currency={currency} />
            </span>
          ) : (
            <span className="mt-1 block text-sm text-zinc-500">{hasExpenses ? 'settled up' : 'no expenses yet'}</span>
          )}
          {myDebts.slice(0, 2).map((d) => (
            <span key={d.other} className="block truncate text-[13px] text-zinc-500 dark:text-zinc-400">
              {d.dir === 'owed' ? `${name(d.other)} owes you ` : `You owe ${name(d.other)} `}
              <Amount minor={d.dir === 'owed' ? d.amount : -d.amount} currency={currency} className="font-medium" />
            </span>
          ))}
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
      </button>
    </Card>
  )
}
