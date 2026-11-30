import { BedDouble, Car, Film, HandCoins, Heart, Home, Plane, ShoppingCart, Tag, Users, Utensils, Zap } from 'lucide-react'
import { category } from '../../lib/categories.js'
import { cx } from './primitives.jsx'

const CAT_ICONS = { food: Utensils, groceries: ShoppingCart, lodging: BedDouble, transport: Car, utilities: Zap, entertainment: Film, other: Tag, payment: HandCoins }

export function CategoryIcon({ id, size = 40, className }) {
  const Icon = CAT_ICONS[id] || Tag
  const color = id === 'payment' ? '#10b981' : category(id).color
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-xl', className)} style={{ width: size, height: size, background: `${color}1f`, color }}>
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} />
    </span>
  )
}

export const GROUP_TYPES = [
  { id: 'trip', label: 'Trip', icon: Plane, color: '#0ea5e9' },
  { id: 'home', label: 'Home', icon: Home, color: '#10b981' },
  { id: 'couple', label: 'Couple', icon: Heart, color: '#ec4899' },
  { id: 'other', label: 'Other', icon: Users, color: '#8b5cf6' },
]

export function GroupIcon({ type, size = 48, className }) {
  const t = GROUP_TYPES.find((x) => x.id === type) || GROUP_TYPES[3]
  const Icon = t.icon
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-2xl text-white', className)} style={{ width: size, height: size, background: `linear-gradient(135deg, ${t.color}, ${t.color}cc)` }}>
      <Icon style={{ width: size * 0.48, height: size * 0.48 }} />
    </span>
  )
}
