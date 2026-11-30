// Tiny global toast bus so non-React code (the sync engine) can show messages.
const listeners = new Set()
let seq = 0

/**
 * toast('Saved')
 * toast({ message, kind: 'error'|'success'|'info', action: { label, onClick }, duration })
 */
export function toast(input) {
  const t = typeof input === 'string' ? { message: input } : input
  const item = { id: ++seq, kind: 'info', duration: t.action ? 6000 : 3000, ...t }
  listeners.forEach((fn) => fn(item))
  return item.id
}

export function onToast(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
