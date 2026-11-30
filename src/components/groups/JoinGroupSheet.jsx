import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Avatar, Button, Field, Input, Sheet, cx } from '../ui/primitives.jsx'
import { GroupIcon } from '../ui/icons.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { navigate } from '../../lib/router.js'
import { toast } from '../../lib/toast.js'

export default function JoinGroupSheet({ code: initialCode = '', onClose }) {
  const { service, actions, user } = useStore()
  const [code, setCode] = useState(initialCode)
  const [preview, setPreview] = useState(null)
  const [choice, setChoice] = useState(null) // member id or 'new'
  const [name, setName] = useState(user?.name || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const look = async () => {
    setBusy(true)
    setError('')
    try {
      const p = await service.previewInvite(code)
      setPreview(p)
      setChoice(p.members[0]?.id || 'new')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const join = async () => {
    setBusy(true)
    setError('')
    try {
      const gid = await actions.joinWithInvite({ code, memberId: choice === 'new' ? null : choice, name })
      toast({ kind: 'success', message: `You joined ${preview.group.name}` })
      onClose()
      navigate(`/group/${gid}`)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title="Join a group"
      onClose={onClose}
      footer={
        preview ? (
          <Button size="lg" className="w-full" loading={busy} onClick={join} disabled={choice === 'new' && !name.trim()}>
            Join {preview.group.name}
          </Button>
        ) : (
          <Button size="lg" className="w-full" loading={busy} onClick={look} disabled={code.trim().length < 6}>
            Find group
          </Button>
        )
      }
    >
      {!preview ? (
        <div className="space-y-3">
          <p className="text-[15px] text-zinc-600 dark:text-zinc-400">Ask someone in the group for its invite code (Group → Settings → Invite).</p>
          <Field label="Invite code">
            <Input className="text-center font-mono text-2xl uppercase tracking-[0.3em]" autoCapitalize="characters" autoCorrect="off" maxLength={12} placeholder="AB12CD34" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} autoFocus />
          </Field>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl bg-white p-3 dark:bg-zinc-900">
            <GroupIcon type={preview.group.type} />
            <p className="text-lg font-semibold">{preview.group.name}</p>
          </div>
          <p className="text-[15px] text-zinc-600 dark:text-zinc-400">Which one is you?</p>
          {preview.members.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setChoice(m.id)}
              className={cx('flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-3 text-left dark:bg-zinc-900', choice === m.id ? 'border-emerald-500' : 'border-transparent')}
            >
              <Avatar member={m} size={36} />
              <span className="font-medium">I’m {m.name}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setChoice('new')}
            className={cx('flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-3 text-left dark:bg-zinc-900', choice === 'new' ? 'border-emerald-500' : 'border-transparent')}
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <UserPlus className="h-5 w-5" />
            </span>
            <span className="font-medium">I’m not listed — add me</span>
          </button>
          {choice === 'new' && (
            <Field label="Your name in this group">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            </Field>
          )}
        </div>
      )}
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</p>}
    </Sheet>
  )
}
