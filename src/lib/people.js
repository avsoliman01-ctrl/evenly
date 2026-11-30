export const MEMBER_COLORS = ['#10b981', '#6366f1', '#f59e0b', '#ec4899', '#0ea5e9', '#ef4444', '#8b5cf6', '#14b8a6', '#f97316', '#64748b']
export const AVATARS = ['🦊', '🐼', '🦁', '🐸', '🐙', '🦄', '🐝', '🐧', '🐨', '🐯', '🐵', '🦉', '🐢', '🐬', '🌵', '🍕', '🚀', '⚡️', '🎸', '🌈']

export function pickColor(i) {
  return MEMBER_COLORS[i % MEMBER_COLORS.length]
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/)
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
