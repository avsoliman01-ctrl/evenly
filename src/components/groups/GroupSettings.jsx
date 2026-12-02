import { useMemo, useState } from 'react'
import { Archive, ArchiveRestore, Copy, Download, Link2, Plus, RefreshCw, Share, Trash2, UserMinus, UserCheck } from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Avatar, Button, Card, EmptyState, Field, Input, Segmented, Select, SectionTitle, Sheet, Toggle, cx, inputCls } from '../ui/primitives.jsx'
import { GROUP_TYPES } from '../ui/icons.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { goBack, navigate } from '../../lib/router.js'
import { groupExpenses, groupMembers, groupSettlements, meIn } from '../../lib/selectors.js'
import { CURRENCIES } from '../../lib/money.js'
import { AVATARS, MEMBER_COLORS, pickColor } from '../../lib/people.js'
import { groupLedgerCSV, safeFileName, saveFile } from '../../lib/exporters.js'
import { toast } from '../../lib/toast.js'
import { parseAliases } from '../../lib/zelleAlert.js'

export default function GroupSettings({ groupId }) {
  const { state, uid, actions, service } = useStore()
  const { confirm } = useUI()
  const group = state.groups[groupId]
  const [editing, setEditing] = useState(null) // member object or {} for new
  const [general, setGeneral] = useState(() => (group ? { name: group.name, type: group.type, base_currency: group.base_currency } : null))

  const members = useMemo(() => (group ? groupMembers(state, groupId, { includeRemoved: true, uid }) : []), [state, groupId, group, uid])
  const hasTransactions = useMemo(() => group && (groupExpenses(state, groupId).length > 0 || groupSettlements(state, groupId).length > 0), [state, groupId, group])

  if (!group) {
    return (
      <AppPage title="Settings" onBack={() => goBack('/groups')}>
        <EmptyState title="Group not found" />
      </AppPage>
    )
  }

  const me = meIn(state, groupId, uid)
  const gen = general || { name: group.name, type: group.type, base_currency: group.base_currency }
  const dirty = gen.name.trim() !== group.name || gen.type !== group.type || gen.base_currency !== group.base_currency
  const isCreator = group.created_by === uid

  const saveGeneral = () => {
    if (!gen.name.trim()) return
    actions.updateGroup(groupId, { name: gen.name.trim(), type: gen.type, base_currency: gen.base_currency })
    toast({ kind: 'success', message: 'Group updated' })
  }

  const archive = async () => {
    if (!group.archived && !(await confirm({ title: 'Archive this group?', message: 'It moves to the Archived section for everyone. Balances are kept and you can unarchive any time.', confirmLabel: 'Archive' }))) return
    actions.updateGroup(groupId, { archived: !group.archived })
    toast({ message: group.archived ? 'Group restored' : 'Group archived' })
  }

  const remove = async () => {
    const ok = await confirm({
      title: `Delete “${group.name}” permanently?`,
      message: 'All of its expenses, payments and members are deleted for everyone. This cannot be undone. Consider exporting a backup first.',
      confirmLabel: 'Delete forever',
      danger: true,
    })
    if (!ok) return
    actions.deleteGroup(groupId)
    toast({ message: 'Group deleted' })
    navigate('/groups', { replace: true })
  }

  const exportCsv = () => saveFile(`${safeFileName(group.name)}-ledger.csv`, groupLedgerCSV(state, groupId), 'text/csv')

  return (
    <AppPage title="Group settings" onBack={() => goBack(`/group/${groupId}`)}>
      <SectionTitle>General</SectionTitle>
      <Card className="space-y-3 p-4">
        <Field label="Name">
          <Input value={gen.name} maxLength={80} onChange={(e) => setGeneral({ ...gen, name: e.target.value })} />
        </Field>
        <Segmented size="sm" value={gen.type} onChange={(type) => setGeneral({ ...gen, type })} options={GROUP_TYPES.map((t) => ({ value: t.id, label: t.label, icon: <t.icon className="h-4 w-4" /> }))} />
        <Field label="Group currency" hint={hasTransactions ? 'Locked once the group has expenses, so past balances stay correct.' : 'Balances are kept in this currency.'}>
          <Select value={gen.base_currency} disabled={hasTransactions} onChange={(e) => setGeneral({ ...gen, base_currency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </Field>
        {dirty && (
          <Button className="w-full" onClick={saveGeneral} disabled={!gen.name.trim()}>
            Save changes
          </Button>
        )}
      </Card>

      <SectionTitle
        action={
          <Button size="sm" variant="ghost" onClick={() => setEditing({})}>
            <Plus className="h-4 w-4" /> Add person
          </Button>
        }
      >
        People
      </SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        {members.map((m) => (
          <button key={m.id} type="button" className={cx('flex w-full items-center gap-3 px-4 py-3 text-left', m.removed && 'opacity-50')} onClick={() => setEditing(m)}>
            <Avatar member={m} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {m.name}
                {m.id === me?.id && ' (you)'}
              </span>
              <span className="block truncate text-[13px] text-zinc-500">{m.removed ? 'Removed' : m.email || (service.isCloud ? 'No email' : '')}</span>
            </span>
            {service.isCloud && !m.removed && (
              <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', m.user_id ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800')}>
                {m.user_id ? 'Joined' : 'Invited'}
              </span>
            )}
          </button>
        ))}
      </Card>

      {service.capabilities.invites && <InviteCard group={group} />}

      <SectionTitle>Default split</SectionTitle>
      <DefaultSplitEditor group={group} members={members.filter((m) => !m.removed)} onSave={(default_split) => actions.updateGroup(groupId, { default_split })} />

      <SectionTitle>Settling up</SectionTitle>
      <Card className="px-4 py-1">
        <Toggle checked={!!group.simplify_debts} onChange={(v) => actions.updateGroup(groupId, { simplify_debts: v })} label="Simplify debts" description="Minimise the number of payments needed to settle up." />
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        <RowButton icon={Download} onClick={exportCsv}>
          Export this group as CSV
        </RowButton>
        <RowButton icon={group.archived ? ArchiveRestore : Archive} onClick={archive}>
          {group.archived ? 'Unarchive group' : 'Archive group'}
        </RowButton>
        {isCreator && (
          <RowButton icon={Trash2} danger onClick={remove}>
            Delete group permanently
          </RowButton>
        )}
      </Card>
      {!isCreator && <p className="mt-2 px-1 text-[12px] text-zinc-400">Only the person who created this group can delete it.</p>}

      {editing && <MemberEditor groupId={groupId} member={editing} isMe={editing.id === me?.id} onClose={() => setEditing(null)} index={members.length} />}
    </AppPage>
  )
}

function RowButton({ icon: Icon, children, onClick, danger }) {
  return (
    <button type="button" onClick={onClick} className={cx('flex w-full items-center gap-3 px-4 py-3.5 text-left font-medium transition active:bg-zinc-50 dark:active:bg-zinc-800/60', danger && 'text-red-600')}>
      <Icon className="h-5 w-5" />
      {children}
    </button>
  )
}

function InviteCard({ group }) {
  const { actions } = useStore()
  const [busy, setBusy] = useState(false)
  const code = group.invite_code
  const link = `${window.location.origin}${window.location.pathname}#/groups?join=${code}`
  const share = async () => {
    const text = `Join “${group.name}” on Evenly: open ${link} and enter code ${code}`
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join my group', text })
        return
      } catch {
        /* cancelled */
      }
    }
    await navigator.clipboard?.writeText(text)
    toast({ kind: 'success', message: 'Invite copied' })
  }
  return (
    <>
      <SectionTitle>Invite</SectionTitle>
      <Card className="p-4">
        {code ? (
          <>
            <p className="text-[13px] text-zinc-500">People sign in, tap “Join with invite code” and enter:</p>
            <p className="my-3 text-center font-mono text-3xl font-bold tracking-[0.25em]">{code}</p>
            <div className="grid grid-cols-3 gap-2">
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(code).then(() => toast({ kind: 'success', message: 'Code copied' }))}>
                <Copy className="h-4 w-4" /> Copy
              </Button>
              <Button size="sm" variant="secondary" onClick={share}>
                {navigator.share ? <Share className="h-4 w-4" /> : <Link2 className="h-4 w-4" />} Share
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await actions.regenerateInvite(group.id)
                    toast({ message: 'New code created; the old one no longer works' })
                  } catch (e) {
                    toast({ kind: 'error', message: e.message })
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                <RefreshCw className="h-4 w-4" /> New
              </Button>
            </div>
            <p className="mt-3 text-[12px] text-zinc-400">Or add their email under People: they join automatically when they sign in with it.</p>
          </>
        ) : (
          <p className="text-sm text-zinc-500">The invite code appears once this group has synced.</p>
        )}
      </Card>
    </>
  )
}

function MemberEditor({ groupId, member, isMe, onClose, index }) {
  const { actions, service } = useStore()
  const { confirm } = useUI()
  const isNew = !member.id
  const [m, setM] = useState(() => ({ name: '', email: '', color: pickColor(index), avatar: null, ...member }))
  const [aliasText, setAliasText] = useState(() => (member.aliases || []).join(', '))
  const valid = m.name.trim().length > 0

  const save = () => {
    if (!valid) return
    const aliases = parseAliases(aliasText, m.name)
    // Only send the column when it's in use, so databases that haven't re-run schema.sql keep working.
    const aliasPatch = member.aliases !== undefined || aliases.length ? { aliases } : {}
    actions.upsertMember({ ...member, group_id: groupId, user_id: member.user_id ?? null, name: m.name.trim(), email: m.email?.trim().toLowerCase() || null, color: m.color, avatar: m.avatar, ...aliasPatch, removed: !!m.removed })
    toast({ kind: 'success', message: isNew ? `Added ${m.name.trim()}` : 'Saved' })
    onClose()
  }

  const toggleRemoved = async () => {
    if (!member.removed) {
      const ok = await confirm({
        title: `Remove ${member.name}?`,
        message: 'Their past expenses stay in the history. They won’t appear in new expenses' + (member.user_id ? ' and lose access to this group.' : '.'),
        confirmLabel: 'Remove',
        danger: true,
      })
      if (!ok) return
    }
    actions.upsertMember({ ...member, removed: !member.removed })
    onClose()
  }

  return (
    <Sheet title={isNew ? 'Add person' : 'Edit person'} onClose={onClose} footer={<Button size="lg" className="w-full" onClick={save} disabled={!valid}>{isNew ? 'Add' : 'Save'}</Button>}>
      <div className="space-y-4">
        <div className="flex justify-center">
          <Avatar member={{ ...m, name: m.name || '?' }} size={72} />
        </div>
        <Field label="Name">
          <Input value={m.name} maxLength={60} onChange={(e) => setM({ ...m, name: e.target.value })} autoFocus={isNew} />
        </Field>
        {service.isCloud && (
          <Field label="Email" hint={member.user_id ? 'Linked to their account.' : 'When someone signs in with this email they become this person automatically.'}>
            <Input type="email" inputMode="email" autoCapitalize="none" value={m.email || ''} onChange={(e) => setM({ ...m, email: e.target.value })} disabled={!!member.user_id} />
          </Field>
        )}
        {service.isCloud && (
          <Field label="Other names" hint="Names their bank uses in Zelle texts, like a full legal name. Separate with commas.">
            <Input value={aliasText} autoCapitalize="words" placeholder="e.g. Samuel Smith" onChange={(e) => setAliasText(e.target.value)} />
          </Field>
        )}
        <div>
          <span className="mb-1 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">Color</span>
          <div className="flex flex-wrap gap-2">
            {MEMBER_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => setM({ ...m, color: c })} className={cx('h-9 w-9 rounded-full ring-offset-2 transition dark:ring-offset-zinc-950', m.color === c && 'ring-2 ring-zinc-900 dark:ring-white')} style={{ background: c }} />
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">Avatar</span>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setM({ ...m, avatar: null })} className={cx('h-10 rounded-xl px-3 text-sm font-semibold', !m.avatar ? 'bg-emerald-100 dark:bg-emerald-950' : 'bg-zinc-100 dark:bg-zinc-800')}>
              Aa
            </button>
            {AVATARS.map((a) => (
              <button key={a} type="button" onClick={() => setM({ ...m, avatar: a })} className={cx('h-10 w-10 rounded-xl text-xl', m.avatar === a ? 'bg-emerald-100 dark:bg-emerald-950' : 'bg-zinc-100 dark:bg-zinc-800')}>
                {a}
              </button>
            ))}
          </div>
        </div>
        {!isNew && !isMe && (
          <Button variant={member.removed ? 'secondary' : 'danger-soft'} className="w-full" onClick={toggleRemoved}>
            {member.removed ? <UserCheck className="h-5 w-5" /> : <UserMinus className="h-5 w-5" />}
            {member.removed ? 'Bring back to the group' : 'Remove from group'}
          </Button>
        )}
      </div>
    </Sheet>
  )
}

/** Pro feature: a saved split that pre-fills every new expense in this group. */
function DefaultSplitEditor({ group, members, onSave }) {
  const ds = group.default_split
  const [method, setMethod] = useState(ds?.method || 'equal')
  const [values, setValues] = useState(() => Object.fromEntries(members.map((m) => [m.id, ds?.values?.[m.id] != null ? String(ds.values[m.id]) : method === 'shares' ? '1' : ''])))
  const nums = members.map((m) => Number(String(values[m.id] ?? '').replace(',', '.')) || 0)
  const sum = nums.reduce((a, b) => a + b, 0)
  const error = method === 'percent' && Math.abs(sum - 100) > 0.001 ? `Adds up to ${Math.round(sum * 100) / 100}%` : method === 'shares' && sum <= 0 ? 'Give someone a share' : null

  const save = () => {
    if (method === 'equal') onSave(null)
    else onSave({ method, values: Object.fromEntries(members.map((m, i) => [m.id, nums[i]])) })
    toast({ kind: 'success', message: method === 'equal' ? 'New expenses split equally' : 'Default split saved' })
  }

  return (
    <Card className="p-4">
      <p className="mb-3 text-[13px] text-zinc-500">Pre-fills the split for new expenses in this group, e.g. rent by room size.</p>
      <Segmented
        size="sm"
        value={method}
        onChange={(v) => {
          setMethod(v)
          if (v === 'shares') setValues(Object.fromEntries(members.map((m) => [m.id, values[m.id] || '1'])))
        }}
        options={[
          { value: 'equal', label: 'Equal' },
          { value: 'percent', label: 'Percent' },
          { value: 'shares', label: 'Shares' },
        ]}
      />
      {method !== 'equal' && (
        <div className="mt-3 space-y-2">
          {members.map((m) => (
            <div key={m.id} className="flex items-center gap-3">
              <Avatar member={m} size={30} />
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              <span className="relative inline-flex w-24 items-center">
                <input inputMode="decimal" className={cx(inputCls, 'py-2 pr-8 text-right')} value={values[m.id] ?? ''} onChange={(e) => setValues({ ...values, [m.id]: e.target.value.replace(/[^\d.,]/g, '') })} />
                <span className="pointer-events-none absolute right-3 text-[12px] text-zinc-400">{method === 'percent' ? '%' : '×'}</span>
              </span>
            </div>
          ))}
          {error && <p className="text-[13px] font-medium text-orange-600">{error}</p>}
        </div>
      )}
      <Button className="mt-3 w-full" variant="secondary" onClick={save} disabled={!!error}>
        Save default split
      </Button>
    </Card>
  )
}
