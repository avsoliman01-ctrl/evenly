// App-wide UI state: which sheet is open, confirm dialogs and toasts.
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { UICtx } from './contexts.js'
import { onToast } from '../lib/toast.js'
import { Button, Spinner, cx } from '../components/ui/primitives.jsx'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'

const ExpenseFormSheet = lazy(() => import('../components/expenses/ExpenseFormSheet.jsx'))
const SettleUpSheet = lazy(() => import('../components/settle/SettleUpSheet.jsx'))
const GroupFormSheet = lazy(() => import('../components/groups/GroupFormSheet.jsx'))
const JoinGroupSheet = lazy(() => import('../components/groups/JoinGroupSheet.jsx'))


export const useUI = () => useContext(UICtx)

export function UIProvider({ children }) {
  const [sheet, setSheet] = useState(null)
  const [dialog, setDialog] = useState(null)
  const resolver = useRef(null)

  const close = useCallback(() => setSheet(null), [])

  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        resolver.current = resolve
        setDialog(opts)
      }),
    [],
  )
  const answer = (v) => {
    resolver.current?.(v)
    resolver.current = null
    setDialog(null)
  }

  const value = useMemo(
    () => ({
      openExpense: (props = {}) => setSheet({ type: 'expense', props }),
      openSettle: (props = {}) => setSheet({ type: 'settle', props }),
      openGroupForm: (props = {}) => setSheet({ type: 'group', props }),
      openJoin: (props = {}) => setSheet({ type: 'join', props }),
      closeSheet: close,
      confirm,
    }),
    [close, confirm],
  )

  return (
    <UICtx.Provider value={value}>
      {children}
      <Suspense fallback={<SheetLoading />}>
        {sheet?.type === 'expense' && <ExpenseFormSheet key={sheet.props.expenseId || 'new'} {...sheet.props} onClose={close} />}
        {sheet?.type === 'settle' && <SettleUpSheet {...sheet.props} onClose={close} />}
        {sheet?.type === 'group' && <GroupFormSheet {...sheet.props} onClose={close} />}
        {sheet?.type === 'join' && <JoinGroupSheet {...sheet.props} onClose={close} />}
      </Suspense>
      {dialog && <ConfirmDialog {...dialog} onAnswer={answer} />}
      <Toaster />
    </UICtx.Provider>
  )
}

function SheetLoading() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
      <Spinner className="h-8 w-8 text-white" />
    </div>
  )
}

function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, onAnswer }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6" role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="animate-fade absolute inset-0 bg-black/40" onClick={() => onAnswer(false)} />
      <div className="animate-pop relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl dark:bg-zinc-900">
        <h3 className="text-lg font-semibold">{title}</h3>
        {message && <p className="mt-2 text-[15px] text-zinc-600 dark:text-zinc-400">{message}</p>}
        <div className="mt-5 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => onAnswer(false)}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} className="flex-1" onClick={() => onAnswer(true)} autoFocus>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Toaster() {
  const [items, setItems] = useState([])
  useEffect(
    () =>
      onToast((t) => {
        setItems((xs) => [...xs.slice(-2), t])
        setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), t.duration)
      }),
    [],
  )
  const dismiss = (id) => setItems((xs) => xs.filter((x) => x.id !== id))
  if (!items.length) return null
  return (
    <div className="toaster pointer-events-none fixed inset-x-0 z-[80] flex flex-col items-center gap-2 px-4">
      {items.map((t) => {
        const Icon = t.kind === 'error' ? AlertTriangle : t.kind === 'success' ? CheckCircle2 : Info
        return (
          <div
            key={t.id}
            className={cx(
              'animate-pop pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-[15px] shadow-xl',
              t.kind === 'error' ? 'bg-red-600 text-white' : 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900',
            )}
            role="status"
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="min-w-0 flex-1">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="shrink-0 rounded-lg px-2 py-1 font-semibold underline-offset-2 hover:underline"
                onClick={() => {
                  t.action.onClick()
                  dismiss(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
