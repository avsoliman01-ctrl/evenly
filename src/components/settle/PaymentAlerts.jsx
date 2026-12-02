// Zelle (or other bank) text alerts forwarded by an iPhone Shortcut. Each one
// becomes a card: "Got $25 from Sam — record as a payment?" Nothing is
// recorded until you confirm in the Settle up sheet.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { Avatar, Button, Card, Select, SectionTitle } from '../ui/primitives.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { balancesFor } from '../../lib/selectors.js'
import { bestCandidate, matchSender, memberScore, parseZelleAlert } from '../../lib/zelleAlert.js'
import { formatMoney, toMinor } from '../../lib/money.js'
import { timeAgo } from '../../lib/dates.js'
import { toast } from '../../lib/toast.js'

export default function PaymentAlerts() {
  const { service, user } = useStore()
  const [alerts, setAlerts] = useState([])
  const enabled = !!service.capabilities.alerts && !!user

  const load = useCallback(async () => {
    try {
      setAlerts(await service.listAlerts())
    } catch {
      /* offline or the table isn't set up yet: just show nothing */
    }
  }, [service])

  useEffect(() => {
    if (!enabled) return
    load()
    const onVisible = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVisible)
    const off = service.onAlerts(load)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      off()
    }
  }, [enabled, load, service])

  const resolve = async (id, status, settlementId) => {
    setAlerts((a) => a.filter((x) => x.id !== id))
    try {
      await service.resolveAlert(id, status, settlementId)
    } catch (e) {
      toast({ kind: 'error', message: `Couldn’t update the alert: ${e.message}` })
      load()
    }
  }

  if (!enabled || !alerts.length) return null
  return (
    <div className="mb-4">
      <SectionTitle className="mt-0">
        <span className="inline-flex items-center gap-1.5">
          <BellRing className="h-3.5 w-3.5" /> Payments to review ({alerts.length})
        </span>
      </SectionTitle>
      <div className="space-y-3">
        {alerts.map((a) => (
          <AlertCard key={a.id} alert={a} onResolve={resolve} />
        ))}
      </div>
    </div>
  )
}

function AlertCard({ alert, onResolve }) {
  const { state, uid, actions } = useStore()
  const { openSettle } = useUI()
  const parsed = useMemo(() => parseZelleAlert(alert.text), [alert.text])
  const candidates = useMemo(() => (parsed.sender ? matchSender(state, uid, parsed.sender, { balancesFor }) : []), [state, uid, parsed.sender])
  const best = bestCandidate(candidates, parsed.amount)
  const myGroups = useMemo(
    () =>
      Object.values(state.groups)
        .filter((g) => !g.archived && Object.values(state.members).some((m) => m.group_id === g.id && m.user_id === uid && !m.removed))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [state, uid],
  )
  const [groupId, setGroupId] = useState('')

  const record = (c) => {
    const gid = c?.groupId || groupId || myGroups[0]?.id
    if (!gid) return
    const base = state.groups[gid].base_currency || 'USD'
    const me = c?.me || Object.values(state.members).find((m) => m.group_id === gid && m.user_id === uid && !m.removed)
    openSettle({
      groupId: gid,
      from: c?.member.id,
      to: me?.id,
      amount: parsed.amount ? toMinor(parsed.amount, base) : undefined,
      note: 'Zelle',
      onSaved: (settlementId, saved) => {
        onResolve(alert.id, 'recorded', settlementId)
        if (!candidates.length) rememberName(saved?.from)
      },
    })
  }

  // The sender's name didn't match anyone and the user picked who paid: remember
  // it (e.g. a legal name the bank uses) so the next alert from them matches.
  const rememberName = (memberId) => {
    const m = state.members[memberId]
    const name = parsed.sender
    if (!name || !m || m.user_id === uid || !Array.isArray(m.aliases) || m.aliases.length >= 10) return
    if (memberScore(m, name) >= 2) return
    actions.upsertMember({ ...m, aliases: [...m.aliases, name] })
    toast({ message: `“${name}” will match ${m.name} from now on` })
  }

  const first = (m) => m.name.split(' ')[0]
  const groupName = (gid) => state.groups[gid]?.name
  const headline = [parsed.amount != null ? formatMoney(parsed.amount, 'USD') : 'A payment', parsed.sender && `from ${parsed.sender}`].filter(Boolean).join(' ')

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {parsed.incoming ? headline : `Sent or requested? ${headline}`}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[13px] text-zinc-500 dark:text-zinc-400">
            {timeAgo(alert.received_at)} · “{alert.text}”
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss alert"
          className="-mr-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          onClick={() => onResolve(alert.id, 'dismissed')}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {best ? (
        <div className="mt-3 flex items-center gap-3">
          <Avatar member={best.member} size={32} />
          <p className="min-w-0 flex-1 text-sm">
            <b>{first(best.member)}</b> in {groupName(best.groupId)}
            {best.owedMinor > 0 ? ' owes you this' : ''}
          </p>
          <Button size="sm" onClick={() => record(best)}>
            Record
          </Button>
        </div>
      ) : candidates.length > 1 ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Which one?</p>
          {candidates.map((c) => (
            <button
              key={c.member.id}
              type="button"
              onClick={() => record(c)}
              className="flex w-full items-center gap-3 rounded-xl p-2 text-left ring-1 ring-black/5 active:scale-[.99] dark:ring-white/10"
            >
              <Avatar member={c.member} size={28} />
              <span className="flex-1 text-sm">
                <b>{c.member.name}</b> · {groupName(c.groupId)}
              </span>
            </button>
          ))}
        </div>
      ) : myGroups.length ? (
        <div className="mt-3 flex items-center gap-2">
          <Select aria-label="Group" className="flex-1" value={groupId || myGroups[0].id} onChange={(e) => setGroupId(e.target.value)}>
            {myGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="secondary" onClick={() => record(null)}>
            Record
          </Button>
        </div>
      ) : null}
    </Card>
  )
}
