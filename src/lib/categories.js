export const CATEGORIES = [
  { id: 'food', label: 'Food & drink', color: '#f97316' },
  { id: 'groceries', label: 'Groceries', color: '#22c55e' },
  { id: 'lodging', label: 'Lodging & rent', color: '#6366f1' },
  { id: 'transport', label: 'Transport', color: '#0ea5e9' },
  { id: 'utilities', label: 'Utilities', color: '#eab308' },
  { id: 'entertainment', label: 'Entertainment', color: '#ec4899' },
  { id: 'other', label: 'Other', color: '#64748b' },
]

const BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]))
export const category = (id) => BY_ID[id] || BY_ID.other

/** Light keyword guess so the category is usually right without tapping. */
export function guessCategory(text) {
  const t = String(text || '').toLowerCase()
  const rules = [
    ['groceries', /grocer|costco|walmart|target|aldi|lidl|trader|whole foods|supermarket|market run|safeway|kroger/],
    ['food', /dinner|lunch|breakfast|brunch|coffee|cafe|restaurant|pizza|sushi|burger|bar\b|drinks|beer|wine|taco|food|snack|nata|uber eats|doordash/],
    ['lodging', /rent|airbnb|hotel|hostel|lodg|motel|booking/],
    ['transport', /uber|lyft|taxi|train|tram|bus|flight|gas\b|fuel|parking|toll|metro|subway|car rental|ferry/],
    ['utilities', /electric|power|water|internet|wifi|phone|utility|utilities|gas bill|trash|heating/],
    ['entertainment', /movie|cinema|concert|show|ticket|museum|netflix|spotify|game|bowling|club|fado/],
  ]
  for (const [id, re] of rules) if (re.test(t)) return id
  return null
}
