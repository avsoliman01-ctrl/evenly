// Sign-in for cloud mode.
// Password is the default: Supabase's built-in mailer only delivers to the
// project's own team (about 2 emails/hour), so for a small private group the
// admin creates the accounts in the dashboard and nobody needs an email.
// Email *codes* (not links) are the alternative once custom SMTP is set up:
// a link would open Safari, which doesn't share storage with the installed app.
import { useState } from 'react'
import { FlaskConical, KeyRound, Mail } from 'lucide-react'
import { useStore } from '../../store/StoreProvider.jsx'
import { Button, Field, Input, Segmented } from '../ui/primitives.jsx'

export default function AuthScreen() {
  const { service, actions } = useStore()
  const [tab, setTab] = useState('password')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [signUp, setSignUp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const run = async (fn) => {
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await fn()
    } catch (e) {
      setError(e.message || 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim())

  return (
    <div className="scroll-area h-full">
      <div className="pt-safe mx-auto flex min-h-full max-w-sm flex-col justify-center px-6 pb-10">
        <div className="mb-8 mt-10 text-center">
          <img src="icons/icon.svg" alt="" className="mx-auto h-20 w-20 rounded-[22px] shadow-lg shadow-emerald-600/20" />
          <h1 className="mt-5 text-3xl font-bold tracking-tight">Evenly</h1>
          <p className="mt-1 text-zinc-500 dark:text-zinc-400">Split bills with your people. Synced across your phones.</p>
        </div>

        <Segmented
          className="mb-5"
          value={tab}
          onChange={(v) => {
            setTab(v)
            setError('')
            setInfo('')
          }}
          options={[
            { value: 'password', label: 'Password', icon: <KeyRound className="h-4 w-4" /> },
            { value: 'code', label: 'Email code', icon: <Mail className="h-4 w-4" /> },
          ]}
        />

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (tab === 'code' && !sent) run(async () => {
              await service.sendCode(email.trim())
              setSent(true)
              setInfo(`We emailed a sign-in code to ${email.trim()}.`)
            })
            else if (tab === 'code') run(() => service.verifyCode(email.trim(), code))
            else if (signUp)
              run(async () => {
                const r = await service.signUp(email.trim(), password, name.trim())
                if (r.needsConfirmation) setInfo('Check your email to confirm your account, then sign in here.')
              })
            else run(() => service.signInWithPassword(email.trim(), password))
          }}
        >
          <Field label="Email">
            <Input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={tab === 'code' && sent} required />
          </Field>

          {tab === 'code' && sent && (
            <Field label="Code from the email" hint="Paste or type the digits from the email.">
              <Input inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))} autoFocus />
            </Field>
          )}

          {tab === 'password' && (
            <>
              {signUp && (
                <Field label="Your name" hint="Shown to the people in your groups.">
                  <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex" />
                </Field>
              )}
              <Field label="Password">
                <Input type="password" autoComplete={signUp ? 'new-password' : 'current-password'} minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required />
              </Field>
            </>
          )}

          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</p>}
          {info && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">{info}</p>}

          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!validEmail || (tab === 'code' && sent && code.length < 6) || (tab === 'password' && password.length < 6)}>
            {tab === 'code' ? (sent ? 'Verify & sign in' : 'Send me a code') : signUp ? 'Create account' : 'Sign in'}
          </Button>

          {tab === 'code' && sent && (
            <button type="button" className="w-full py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400" onClick={() => { setSent(false); setCode(''); setInfo('') }}>
              Use a different email
            </button>
          )}
          {tab === 'password' && (
            <button type="button" className="w-full py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400" onClick={() => setSignUp(!signUp)}>
              {signUp ? 'I already have an account' : 'New here? Create an account'}
            </button>
          )}
        </form>

        <div className="mt-8 rounded-2xl bg-white p-4 text-sm text-zinc-600 ring-1 ring-black/5 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-white/10">
          <p>
            <b className="text-zinc-900 dark:text-zinc-100">No password yet?</b> Ask the person who set up the app. They create your account and send you the password.
          </p>
          <p className="mt-2">
            <b className="text-zinc-900 dark:text-zinc-100">Joining a friend’s group?</b> Sign in with the email they added for you and the group appears automatically,
            or use their invite code after signing in.
          </p>
        </div>

        <Button variant="ghost" className="mx-auto mt-4" onClick={actions.enterDemo}>
          <FlaskConical className="h-4 w-4" /> Try the demo with sample data
        </Button>
      </div>
    </div>
  )
}
