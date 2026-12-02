// Read bank "you got paid via Zelle" text messages and match the sender to a
// group member. Banks word these differently, so the parser looks for the
// amount and the sender separately and treats both as hints the user confirms.
import { toMinor } from './money.js'

const AMOUNT = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/
// Words that end a sender name: "from SAM SMITH on 11/30", "... via Zelle", "... for $25".
const STOP = String.raw`(?=\s+(?:on|for|via|with|has|have|is|was|into|to|at|in|and|ref|conf|memo|using|through|thru)\b|\s+\d|\s*[.,;:!()\[\]$|]|\s*$)`
const SENDER_PATTERNS = [
  // "SAM SMITH sent you $25.00" (optionally after a "Chase:" style prefix)
  /(?:^|[:\-–]\s*)([A-Za-z][A-Za-z.'’&\- ]{1,60}?)\s+(?:has\s+)?sent\s+you\b/i,
  // "... from SAM SMITH ..."
  new RegExp(String.raw`\bfrom\s+([A-Za-z][A-Za-z.'’&\- ]{0,60}?)${STOP}`, 'i'),
]
const OUTGOING = /\b(you\s+sent|you\s+paid|sent\s+to|payment\s+to|to\s+be\s+sent|requested|request\s+from|is\s+requesting|declined|cancell?ed|failed)\b/i
const INCOMING = /\b(received|sent\s+you|deposited|from)\b/i
const NOISE = /\b(zelle|®|the|a|an|your|account|checking|savings)\b/gi

/**
 * Parse one alert. Returns { amount, sender, incoming, zelle } where amount is
 * a number (dollars) or null and sender a cleaned-up name or null.
 */
export function parseZelleAlert(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  const a = t.match(AMOUNT)
  const amount = a ? Number(a[1].replace(/,/g, '')) : null
  let sender = null
  for (const re of SENDER_PATTERNS) {
    const m = t.match(re)
    if (m) {
      const name = cleanName(m[1])
      if (name) {
        sender = name
        break
      }
    }
  }
  return {
    amount: amount > 0 ? amount : null,
    sender,
    incoming: !OUTGOING.test(t) && INCOMING.test(t),
    zelle: /zelle/i.test(t),
  }
}

function cleanName(raw) {
  const name = raw.replace(NOISE, ' ').replace(/[^A-Za-z.'’&\- ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!name || /^(you|me|us|bank|chase|wells fargo|bank of america)$/i.test(name)) return null
  return titleCase(name)
}

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s\-'’])([a-z])/g, (_, p, c) => p + c.toUpperCase())

const tokens = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1)

/** 0 = no match, 1 = some name in common, 2 = first name matches, 3 = all of the member's name matches. */
export function nameScore(memberName, sender) {
  const m = tokens(memberName)
  const s = new Set(tokens(sender))
  if (!m.length || !s.size) return 0
  const hits = m.filter((w) => s.has(w)).length
  if (hits === m.length) return 3
  if (s.has(m[0])) return 2
  return hits ? 1 : 0
}

/** Best score over the member's name, their other names (e.g. a legal name) and their email. */
export function memberScore(member, sender) {
  const names = [member.name, ...(member.aliases || [])]
  if (member.email) names.push(member.email.split('@')[0].replace(/[._\d]+/g, ' '))
  return Math.max(0, ...names.map((n) => nameScore(n, sender)))
}

/** Split an "Other names" input ("Margaret Okonkwo, M. O.") into a clean list. */
export function parseAliases(text, name = '') {
  const seen = new Set([name.trim().toLowerCase()])
  const out = []
  for (const raw of String(text || '').split(/[,;\n]/)) {
    const a = raw.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (a && !seen.has(a.toLowerCase())) {
      seen.add(a.toLowerCase())
      out.push(a)
    }
  }
  return out.slice(0, 10)
}

/**
 * Members (in groups I belong to) who could have sent this payment, best first.
 * Each candidate: { groupId, member, me, score, owedMinor }.
 */
export function matchSender(state, uid, sender, { balancesFor } = {}) {
  const out = []
  for (const group of Object.values(state.groups)) {
    if (group.archived) continue
    const members = Object.values(state.members).filter((m) => m.group_id === group.id && !m.removed)
    const me = members.find((m) => m.user_id === uid)
    if (!me) continue
    for (const m of members) {
      if (m.id === me.id) continue
      const score = memberScore(m, sender)
      if (!score) continue
      const bal = balancesFor?.(state, group.id)
      const owedMinor = bal?.debts.find((d) => d.from === m.id && d.to === me.id)?.amount || 0
      out.push({ groupId: group.id, member: m, me, score, owedMinor })
    }
  }
  const best = Math.max(0, ...out.map((c) => c.score))
  return out.filter((c) => c.score === best).sort((a, b) => b.owedMinor - a.owedMinor)
}

/** Pick the candidate whose debt matches the amount exactly, if any. */
export function bestCandidate(candidates, amount, currency = 'USD') {
  if (!candidates.length) return null
  const minor = amount ? toMinor(amount, currency) : 0
  return candidates.find((c) => c.owedMinor === minor) || (candidates.length === 1 ? candidates[0] : null)
}
