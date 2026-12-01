import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, Cloud, CloudOff, Database, Download, FileJson, FlaskConical, LogOut, Moon, RefreshCw, RotateCcw, Share, Smartphone, Sun, SunMoon, Trash2, Upload,
} from 'lucide-react'
import AppPage from '../layout/AppPage.jsx'
import { Avatar, Button, Card, Field, Input, Segmented, Select, SectionTitle, cx } from '../ui/primitives.jsx'
import { useStore, opLabel } from '../../store/StoreProvider.jsx'
import { useUI } from '../../store/UIProvider.jsx'
import { usePrefs } from '../../lib/prefs.js'
import { useRates } from '../../lib/useRates.js'
import { refreshRates } from '../../lib/currency.js'
import { CURRENCIES } from '../../lib/money.js'
import { allLedgersCSV, saveFile } from '../../lib/exporters.js'
import { timeAgo, todayISO } from '../../lib/dates.js'
import { toast } from '../../lib/toast.js'
import { cloudConfigured } from '../../services/db/index.js'
import { useRoute } from '../../lib/router.js'
import ZelleAlertsSetup from './ZelleAlertsSetup.jsx'

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone

export default function AccountView() {
  const { user, service, isDemo, sync, online, pendingCount, failedOps, actions, state } = useStore()
  const { confirm } = useUI()
  const [prefs, setPrefs] = usePrefs()
  const rates = useRates()
  const [name, setName] = useState(user?.name || '')
  const fileRef = useRef(null)
  const syncRef = useRef(null)
  const route = useRoute()

  useEffect(() => {
    if (route.query.section === 'sync') syncRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [route.query.section])

  const counts = {
    groups: Object.keys(state.groups).length,
    expenses: Object.values(state.expenses).filter((e) => !e.deleted_at).length,
  }

  const saveName = async () => {
    try {
      await actions.updateProfile({ name: name.trim() })
      toast({ kind: 'success', message: 'Name saved. It’s used for groups you create or join from now on.' })
    } catch (e) {
      toast({ kind: 'error', message: e.message })
    }
  }

  const exportJson = async () => {
    const r = await saveFile(`evenly-backup-${todayISO()}.json`, actions.exportBackup(), 'application/json')
    if (r === 'downloaded') toast({ kind: 'success', message: 'Backup downloaded' })
  }
  const exportCsv = () => saveFile(`evenly-all-ledgers-${todayISO()}.csv`, allLedgersCSV(state, user.id), 'text/csv')

  const importJson = async (file) => {
    if (!file) return
    try {
      const text = await file.text()
      const ok = await confirm({
        title: 'Import this backup?',
        message: `It will be merged into ${isDemo ? 'the demo sandbox' : service.isCloud ? 'your synced data (all group members will see it)' : 'the data on this device'}. Existing items with the same id are overwritten with the backup’s version.`,
        confirmLabel: 'Import',
      })
      if (!ok) return
      const r = actions.importBackup(text)
      toast({ kind: 'success', message: `Imported ${r.groups} groups, ${r.expenses} expenses, ${r.settlements} payments` })
    } catch (e) {
      toast({ kind: 'error', message: e.message })
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const statusText = {
    idle: 'Up to date',
    syncing: 'Syncing…',
    offline: 'Offline — will retry',
    error: 'Sync error',
  }[sync.status]

  return (
    <AppPage title="Account">
      {/* Profile */}
      <Card className="flex items-center gap-4 p-4">
        <Avatar member={{ name: user?.name, color: '#10b981' }} size={56} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{user?.name}</p>
          <p className="truncate text-sm text-zinc-500">{user?.email || (isDemo ? 'Demo user' : 'Local profile')}</p>
        </div>
      </Card>
      <Card className="mt-3 flex items-end gap-2 p-4">
        <Field label="Your name" className="flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <Button variant="secondary" onClick={saveName} disabled={!name.trim() || name.trim() === user?.name}>
          Save
        </Button>
      </Card>

      {/* Install */}
      {!isStandalone && (
        <Card className="mt-3 flex gap-3 bg-emerald-50 p-4 dark:bg-emerald-950/40">
          <Smartphone className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <p className="text-sm text-emerald-900 dark:text-emerald-200">
            {isIOS ? (
              <>
                Install on your iPhone: tap <Share className="inline h-4 w-4" /> <b>Share</b> in Safari, then <b>Add to Home Screen</b>.
              </>
            ) : (
              <>Install this app from your browser menu (“Install app” / “Add to Home screen”) for a full-screen experience.</>
            )}
          </p>
        </Card>
      )}

      <SectionTitle>Appearance</SectionTitle>
      <Card className="space-y-3 p-4">
        <Segmented
          value={prefs.theme}
          onChange={(theme) => setPrefs({ theme })}
          options={[
            { value: 'system', label: 'Auto', icon: <SunMoon className="h-4 w-4" /> },
            { value: 'light', label: 'Light', icon: <Sun className="h-4 w-4" /> },
            { value: 'dark', label: 'Dark', icon: <Moon className="h-4 w-4" /> },
          ]}
        />
        <Field label="Currency for cross-group totals and charts">
          <Select value={prefs.displayCurrency} onChange={(e) => setPrefs({ displayCurrency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-center justify-between text-[13px] text-zinc-500">
          <span>
            Exchange rates: {rates.source}
            {rates.fetchedAt ? `, ${timeAgo(rates.fetchedAt)}` : ''}
          </span>
          <button type="button" className="flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400" onClick={() => refreshRates({ force: true }).then(() => toast('Rates refreshed'))}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </Card>

      {/* Sync */}
      <div ref={syncRef} />
      <SectionTitle>Sync</SectionTitle>
      <Card className="p-4">
        <div className="flex items-center gap-3">
          {service.isCloud ? (online ? <Cloud className="h-6 w-6 text-emerald-600" /> : <CloudOff className="h-6 w-6 text-zinc-400" />) : isDemo ? <FlaskConical className="h-6 w-6 text-amber-600" /> : <Database className="h-6 w-6 text-zinc-500" />}
          <div className="min-w-0 flex-1">
            <p className="font-medium">{service.label}</p>
            <p className="text-[13px] text-zinc-500">
              {service.isCloud ? (
                <>
                  {statusText}
                  {sync.lastSyncedAt ? ` · last synced ${timeAgo(sync.lastSyncedAt)}` : ''}
                  {pendingCount ? ` · ${pendingCount} waiting` : ''}
                  {' · live updates '}
                  {sync.realtime === 'SUBSCRIBED' ? 'on' : 'reconnecting'}
                </>
              ) : (
                `${counts.groups} groups · ${counts.expenses} expenses stored on this device`
              )}
            </p>
          </div>
          {service.isCloud && (
            <Button size="sm" variant="secondary" onClick={actions.syncNow}>
              <RefreshCw className={cx('h-4 w-4', sync.status === 'syncing' && 'animate-spin')} /> Sync
            </Button>
          )}
        </div>
        {sync.error && sync.status !== 'idle' && <p className="mt-2 text-[13px] text-orange-600">{sync.error}</p>}
        {!service.isCloud && !isDemo && !cloudConfigured && (
          <p className="mt-3 rounded-xl bg-zinc-100 p-3 text-[13px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            Cloud sync isn’t configured in this build. Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see README) to sync across phones. Export a backup here and import it after switching.
          </p>
        )}
        {failedOps.length > 0 && (
          <div className="mt-3 rounded-xl bg-red-50 p-3 dark:bg-red-950/40">
            <p className="flex items-center gap-2 text-sm font-semibold text-red-800 dark:text-red-200">
              <AlertTriangle className="h-4 w-4" /> {failedOps.length} change{failedOps.length === 1 ? '' : 's'} could not be saved
            </p>
            <ul className="mt-2 space-y-2">
              {failedOps.map((op) => (
                <li key={op.id} className="text-[13px]">
                  <p className="font-medium">
                    {opLabel(op)}
                    {op.payload?.description ? ` “${op.payload.description}”` : op.payload?.group?.name ? ` “${op.payload.group.name}”` : ''}
                  </p>
                  <p className="text-red-700 dark:text-red-300">{op.error}</p>
                  <div className="mt-1 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => actions.retryOp(op.id)}>
                      Retry
                    </Button>
                    <Button size="sm" variant="danger-soft" onClick={() => actions.discardOp(op.id)}>
                      Discard (undo locally)
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {service.capabilities.alerts && <ZelleAlertsSetup />}

      <SectionTitle>Backup & export</SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        <Row icon={FileJson} onClick={exportJson}>
          Export full backup (.json)
        </Row>
        <Row icon={Upload} onClick={() => fileRef.current?.click()}>
          Import backup (.json)
        </Row>
        <Row icon={Download} onClick={exportCsv}>
          Export all ledgers (.csv)
        </Row>
      </Card>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => importJson(e.target.files?.[0])} />

      <SectionTitle>Sample data</SectionTitle>
      <Card className="p-4">
        {isDemo ? (
          <>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">You’re in the demo sandbox. Changes here stay on this device and never touch your real groups.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={async () => (await confirm({ title: 'Reset the demo?', message: 'Restores the original sample data.', confirmLabel: 'Reset' })) && actions.resetDemo()}>
                <RotateCcw className="h-4 w-4" /> Reset demo
              </Button>
              <Button onClick={actions.exitDemo}>Exit demo</Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Explore every feature with sample groups in an isolated sandbox. Your real {service.isCloud ? 'synced ' : ''}data isn’t touched or mixed in.</p>
            <Button variant="secondary" className="mt-3 w-full" onClick={actions.enterDemo}>
              <FlaskConical className="h-4 w-4" /> Load sample data (demo sandbox)
            </Button>
          </>
        )}
      </Card>

      <SectionTitle>Reset</SectionTitle>
      <Card className="divide-y divide-black/5 dark:divide-white/10">
        {service.isCloud && (
          <Row
            icon={RotateCcw}
            onClick={async () => {
              const pending = pendingCount + failedOps.length
              const ok = await confirm({
                title: 'Clear this device’s cache?',
                message: `Re-downloads everything from the cloud. Nothing is deleted online.${pending ? ` ${pending} unsynced change${pending === 1 ? '' : 's'} will be lost.` : ''}`,
                confirmLabel: 'Clear cache',
                danger: pending > 0,
              })
              if (ok) actions.clearLocalCache()
            }}
          >
            Clear local cache &amp; re-sync
          </Row>
        )}
        {!service.isCloud && !isDemo && (
          <Row
            icon={Trash2}
            danger
            onClick={async () => {
              const ok = await confirm({ title: 'Erase all data on this device?', message: 'Deletes every group and expense stored locally. This cannot be undone. Export a backup first if you might need it.', confirmLabel: 'Erase', danger: true })
              if (ok) actions.resetLocalData()
            }}
          >
            Erase all local data
          </Row>
        )}
        {service.isCloud && (
          <Row
            icon={LogOut}
            onClick={async () => {
              const ok = await confirm({ title: 'Sign out?', message: pendingCount ? `${pendingCount} change(s) haven’t synced yet and will be lost.` : 'Your data stays in the cloud.', confirmLabel: 'Sign out', danger: pendingCount > 0 })
              if (ok) actions.signOut()
            }}
          >
            Sign out
          </Row>
        )}
      </Card>
      {service.isCloud && <p className="mt-2 px-1 text-[12px] text-zinc-400">To remove shared data, open a group’s settings: archive it, or (if you created it) delete it permanently.</p>}

      <p className="mt-8 text-center text-[12px] text-zinc-400">Evenly · v1.0</p>
    </AppPage>
  )
}

function Row({ icon: Icon, children, onClick, danger }) {
  return (
    <button type="button" onClick={onClick} className={cx('flex w-full items-center gap-3 px-4 py-3.5 text-left font-medium active:bg-zinc-50 dark:active:bg-zinc-800/60', danger && 'text-red-600')}>
      <Icon className="h-5 w-5" />
      {children}
    </button>
  )
}
