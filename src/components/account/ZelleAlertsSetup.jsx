// Account → "Zelle text alerts": make the secret key an iPhone Shortcut uses to
// forward bank texts, and show the values to paste into the Shortcut.
import { useEffect, useState } from 'react'
import { BellRing, Copy, KeyRound } from 'lucide-react'
import { Button, Card, SectionTitle } from '../ui/primitives.jsx'
import { useStore } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { toast } from '../../lib/toast.js'

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text)
    toast({ kind: 'success', message: `${what} copied` })
  } catch {
    toast({ kind: 'error', message: 'Couldn’t copy. Press and hold the text to copy it instead.' })
  }
}

export default function ZelleAlertsSetup() {
  const { service } = useStore()
  const { confirm } = useUI()
  const [hasKey, setHasKey] = useState(null)
  const [newKey, setNewKey] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    service.hasAlertKey().then(setHasKey, () => setHasKey(false))
  }, [service])

  const makeKey = async () => {
    if (hasKey && !(await confirm({ title: 'Make a new key?', message: 'Your current Shortcut stops working until you paste the new key into it.', confirmLabel: 'New key' }))) return
    setBusy(true)
    try {
      setNewKey(await service.createAlertKey())
      setHasKey(true)
    } catch (e) {
      toast({ kind: 'error', message: e.message })
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    if (!(await confirm({ title: 'Turn off text forwarding?', message: 'Your Shortcut’s key stops working. You can make a new one any time.', confirmLabel: 'Turn off', danger: true }))) return
    try {
      await service.deleteAlertKey()
      setHasKey(false)
      setNewKey(null)
    } catch (e) {
      toast({ kind: 'error', message: e.message })
    }
  }

  const { url, apikey } = service.alertEndpoint
  return (
    <>
      <SectionTitle>Zelle text alerts</SectionTitle>
      <Card className="p-4">
        <div className="flex items-start gap-3">
          <BellRing className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1 text-[14px]">
            <p className="font-medium">{hasKey ? 'Forwarding is on' : 'Turn bank texts into payment suggestions'}</p>
            <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
              An iPhone Shortcut forwards texts like “Sam sent you $25 with Zelle”. They show up on the Groups tab for you to record or dismiss. Nothing is recorded automatically.
            </p>
          </div>
        </div>

        {newKey ? (
          <div className="mt-4 space-y-3 text-[13px]">
            <p className="rounded-xl bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Copy the key now. It isn’t shown again; if you lose it, make a new one.
            </p>
            <CopyRow label="URL" value={url} />
            <CopyRow label="Header apikey" value={apikey} />
            <CopyRow label="JSON field key" value={newKey} />
            <ol className="list-decimal space-y-1 pl-5 text-zinc-600 dark:text-zinc-300">
              <li>Shortcuts → Automation → + → <b>Message</b>. Message Contains <b>Zelle</b>. Choose <b>Run Immediately</b>.</li>
              <li>
                Add <b>Get Contents of URL</b> with the URL above. Method <b>POST</b>. Add a header <b>apikey</b> with the value above.
              </li>
              <li>
                Request Body <b>JSON</b>: field <b>key</b> (Text) = the key above, field <b>text</b> (Text) = <b>Shortcut Input</b> (tap it and pick <b>Content</b>).
              </li>
              <li>Test it: text yourself “Zelle: Test sent you $1”. It should show on the Groups tab within seconds. Then set the automation’s Sender to your bank so other texts aren’t forwarded.</li>
            </ol>
            <Button size="sm" variant="secondary" onClick={() => setNewKey(null)}>
              Done
            </Button>
          </div>
        ) : (
          hasKey !== null && (
            <div className="mt-4 flex gap-2">
              <Button size="sm" variant={hasKey ? 'secondary' : 'primary'} onClick={makeKey} loading={busy}>
                <KeyRound className="h-4 w-4" /> {hasKey ? 'New key' : 'Set up'}
              </Button>
              {hasKey && (
                <Button size="sm" variant="danger-soft" onClick={turnOff}>
                  Turn off
                </Button>
              )}
            </div>
          )
        )}
      </Card>
    </>
  )
}

function CopyRow({ label, value }) {
  return (
    <div>
      <p className="mb-1 font-medium text-zinc-600 dark:text-zinc-300">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-lg bg-zinc-100 px-2 py-1.5 text-[12px] dark:bg-zinc-800">{value}</code>
        <button type="button" aria-label={`Copy ${label}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40" onClick={() => copy(value, label)}>
          <Copy className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
