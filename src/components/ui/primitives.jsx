import { useEffect, useRef } from 'react'
import { X, ChevronLeft, Loader2 } from 'lucide-react'
import { initials } from '../../lib/people.js'
import { formatMinor } from '../../lib/money.js'

export const cx = (...c) => c.filter(Boolean).join(' ')

export const inputCls =
  'w-full rounded-xl bg-zinc-100 px-3 py-2.5 text-[16px] text-zinc-900 outline-none ring-emerald-500 placeholder:text-zinc-400 focus:ring-2 disabled:opacity-60 dark:bg-zinc-800 dark:text-zinc-100'

export function Button({ variant = 'primary', size = 'md', loading, className, children, ...props }) {
  const v = {
    primary: 'bg-emerald-600 text-white shadow-sm shadow-emerald-900/10 hover:bg-emerald-700',
    secondary: 'bg-zinc-100 text-zinc-900 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700',
    ghost: 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    'danger-soft': 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300',
    orange: 'bg-orange-500 text-white hover:bg-orange-600',
  }[variant]
  const s = { sm: 'px-3 py-1.5 text-sm rounded-lg', md: 'px-4 py-2.5 rounded-xl', lg: 'px-5 py-3.5 text-[17px] rounded-2xl' }[size]
  return (
    <button
      type="button"
      className={cx('inline-flex select-none items-center justify-center gap-2 font-semibold transition active:scale-[.98] disabled:pointer-events-none disabled:opacity-50', v, s, className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

export function IconButton({ label, className, children, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 transition hover:bg-zinc-100 active:scale-95 dark:text-zinc-200 dark:hover:bg-zinc-800', className)}
      {...props}
    >
      {children}
    </button>
  )
}

export function Card({ className, children, ...props }) {
  return (
    <div className={cx('rounded-2xl bg-white shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10', className)} {...props}>
      {children}
    </div>
  )
}

export function SectionTitle({ children, action, className }) {
  return (
    <div className={cx('mb-2 mt-6 flex items-center justify-between px-1', className)}>
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{children}</h2>
      {action}
    </div>
  )
}

export function Field({ label, hint, error, children, className }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="mb-1 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">{label}</span>}
      {children}
      {error ? <span className="mt-1 block text-[13px] text-red-600">{error}</span> : hint ? <span className="mt-1 block text-[12px] text-zinc-500">{hint}</span> : null}
    </label>
  )
}

export function Input({ className, ...props }) {
  return <input className={cx(inputCls, className)} {...props} />
}

export function Select({ className, children, ...props }) {
  return (
    <select className={cx(inputCls, 'appearance-none bg-[length:16px] pr-8', className)} {...props}>
      {children}
    </select>
  )
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 py-2 text-left disabled:opacity-50"
    >
      <span>
        <span className="block font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-zinc-500 dark:text-zinc-400">{description}</span>}
      </span>
      <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700')}>
        <span className={cx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  )
}

export function Segmented({ options, value, onChange, className, size = 'md' }) {
  return (
    <div className={cx('flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg font-medium transition',
            size === 'sm' ? 'px-2 py-1.5 text-[13px]' : 'px-2 py-2 text-sm',
            value === o.value ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white' : 'text-zinc-500 dark:text-zinc-400',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Avatar({ member, size = 36, className, ring }) {
  const color = member?.color || '#64748b'
  const style = { width: size, height: size, fontSize: member?.avatar ? size * 0.55 : size * 0.38 }
  return (
    <span
      className={cx('inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold', ring && 'ring-2 ring-white dark:ring-zinc-900', className)}
      style={{ ...style, background: member?.avatar ? `${color}26` : color, color: member?.avatar ? undefined : '#fff' }}
      aria-hidden
    >
      {member?.avatar || initials(member?.name)}
    </span>
  )
}

export function AvatarStack({ members, size = 28, max = 5 }) {
  const shown = members.slice(0, max)
  return (
    <span className="flex -space-x-2">
      {shown.map((m) => (
        <Avatar key={m.id} member={m} size={size} ring />
      ))}
      {members.length > max && (
        <span className="inline-flex items-center justify-center rounded-full bg-zinc-200 text-[11px] font-semibold ring-2 ring-white dark:bg-zinc-700 dark:ring-zinc-900" style={{ width: size, height: size }}>
          +{members.length - max}
        </span>
      )}
    </span>
  )
}

/** Signed amount in minor units: green when owed to you, orange when you owe. */
export function Amount({ minor, currency, className, abs = true }) {
  const tone = minor > 0 ? 'text-emerald-600 dark:text-emerald-400' : minor < 0 ? 'text-orange-600 dark:text-orange-400' : 'text-zinc-500'
  return <span className={cx('font-semibold tabular-nums', tone, className)}>{formatMinor(minor, currency, { abs })}</span>
}

export function EmptyState({ icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon && <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">{icon}</div>}
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-xs text-[15px] text-zinc-500 dark:text-zinc-400">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ListRow({ left, title, subtitle, right, onClick, className }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cx('flex w-full items-center gap-3 px-4 py-3 text-left', onClick && 'transition active:bg-zinc-50 dark:active:bg-zinc-800/60', className)}
    >
      {left}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {subtitle && <span className="block truncate text-[13px] text-zinc-500 dark:text-zinc-400">{subtitle}</span>}
      </span>
      {right}
    </Tag>
  )
}

/** Page = sticky header (respecting the iOS status bar) + scrollable body. */
export function Page({ title, onBack, actions, children, banner, bodyRef, wide }) {
  return (
    <div className="flex h-full flex-col">
      <header className="pt-safe z-10 shrink-0 border-b border-black/5 bg-white/85 backdrop-blur-xl dark:border-white/10 dark:bg-zinc-950/85">
        <div className="flex h-12 items-center gap-1 px-2">
          {onBack ? (
            <IconButton label="Back" onClick={onBack}>
              <ChevronLeft className="h-6 w-6" />
            </IconButton>
          ) : (
            <span className="w-2" />
          )}
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{title}</h1>
          <div className="flex items-center">{actions}</div>
        </div>
        {banner}
      </header>
      <main ref={bodyRef} className="scroll-area min-h-0 flex-1">
        <div className={cx('mx-auto px-4 pb-28 pt-3', wide ? 'max-w-3xl' : 'max-w-xl')}>{children}</div>
      </main>
    </div>
  )
}

/** Bottom sheet modal. Full height on phones, centered card on wider screens. */
export function Sheet({ open = true, title, onClose, children, footer, headerRight, full, z = 50 }) {
  const panel = useRef(null)
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 flex items-end justify-center sm:items-center" style={{ zIndex: z }} role="dialog" aria-modal="true" aria-label={title}>
      <div className="animate-fade absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        ref={panel}
        className={cx(
          'animate-sheet relative flex w-full flex-col overflow-hidden rounded-t-3xl bg-zinc-50 shadow-2xl sm:max-w-lg sm:rounded-3xl dark:bg-zinc-950',
          full ? 'sheet-full' : 'sheet-auto',
        )}
      >
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-black/5 px-2 dark:border-white/10">
          <IconButton label="Close" onClick={onClose}>
            <X className="h-5 w-5" />
          </IconButton>
          <h2 className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold">{title}</h2>
          <div className="flex min-w-10 justify-end">{headerRight}</div>
        </div>
        <div className="scroll-area min-h-0 flex-1 px-4 py-4">{children}</div>
        {footer && <div className="pb-safe shrink-0 border-t border-black/5 bg-white/90 px-4 pt-3 dark:border-white/10 dark:bg-zinc-900/90">{footer}<div className="h-3" /></div>}
      </div>
    </div>
  )
}

export function Spinner({ className }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-emerald-600', className)} />
}
