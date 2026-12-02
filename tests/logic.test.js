// Run with: npm test   (uses Node's built-in test runner, no extra deps)
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { allocate, parseAmount, toMinor } from '../src/lib/money.js'
import { computeSplits, computePayers, computeItemized } from '../src/lib/splits.js'
import { expenseNets, groupBalances, simplifyDebts } from '../src/lib/balances.js'
import { dueOccurrences, buildOccurrence, occurrenceDate } from '../src/lib/recurring.js'
import { parseReceiptText, receiptScore } from '../src/lib/receiptParser.js'
import { applyOp, applyOps, emptyState, makeOp, opsFromBackup, buildBackup, parseBackup } from '../src/lib/state.js'
import { deterministicUuid, isUuid, uuid } from '../src/lib/ids.js'
import { csvEscape } from '../src/lib/exporters.js'
import { buildSampleData } from '../src/lib/sampleData.js'
import { balancesFor, friendsSummary, userGroupSummaries } from '../src/lib/selectors.js'
import { bestCandidate, matchSender, memberScore, nameScore, parseAliases, parseZelleAlert } from '../src/lib/zelleAlert.js'

const sum = (a) => a.reduce((x, y) => x + y, 0)

test('allocate always sums to the total', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33])
  assert.deepEqual(allocate(1000, [50, 25, 25]), [500, 250, 250])
  assert.deepEqual(allocate(-100, [1, 1, 1]), [-34, -33, -33])
  assert.deepEqual(allocate(10, [0, 0]), [0, 0])
  for (let t = 0; t < 500; t += 7) assert.equal(sum(allocate(t, [3, 1.5, 2.25, 0.1])), t)
})

test('toMinor rounds float noise correctly', () => {
  assert.equal(toMinor(1.005, 'USD'), 101)
  assert.equal(toMinor(19.99, 'USD'), 1999)
  assert.equal(toMinor(1234.5, 'JPY'), 1235)
  assert.equal(toMinor(-2.675, 'USD'), -268)
})

test('parseAmount handles separators', () => {
  assert.equal(parseAmount('1,234.50'), 1234.5)
  assert.equal(parseAmount('1.234,50'), 1234.5)
  assert.equal(parseAmount('12,50'), 12.5)
  assert.equal(parseAmount('1,234'), 1234)
  assert.equal(parseAmount('1,234,567'), 1234567)
  assert.equal(parseAmount('$12'), 12)
  assert.ok(Number.isNaN(parseAmount('')))
})

const ids = ['a', 'b', 'c']

test('equal split distributes leftover cents deterministically', () => {
  const r = computeSplits({ method: 'equal', total: 100, memberIds: ids, included: { a: true, b: true, c: true } })
  assert.equal(r.error, null)
  assert.deepEqual(r.splits.map((s) => s.amount), [33.34, 33.33, 33.33])
})

test('exact split reports what is left', () => {
  const r = computeSplits({ method: 'exact', total: 50, memberIds: ids, values: { a: '20', b: '20' } })
  assert.equal(r.remainingMinor, 1000)
  assert.match(r.error, /left to assign/)
  const ok = computeSplits({ method: 'exact', total: 50, memberIds: ids, values: { a: '20', b: '20', c: '10' } })
  assert.equal(ok.error, null)
})

test('percent split must total 100', () => {
  const bad = computeSplits({ method: 'percent', total: 90, memberIds: ids, values: { a: 50, b: 30 } })
  assert.match(bad.error, /80%/)
  const r = computeSplits({ method: 'percent', total: 90, memberIds: ids, values: { a: 50, b: 25, c: 25 } })
  assert.equal(r.error, null)
  assert.deepEqual(r.splits.map((s) => s.amount), [45, 22.5, 22.5])
})

test('shares split', () => {
  const r = computeSplits({ method: 'shares', total: 2400, memberIds: ids, values: { a: 2, b: 1, c: 1 } })
  assert.deepEqual(r.splits.map((s) => s.amount), [1200, 600, 600])
})

test('itemized split spreads tax and tip proportionally', () => {
  const r = computeItemized({
    items: [
      { name: 'Pizza', price: 30, member_ids: ['a', 'b', 'c'] },
      { name: 'Wine', price: 20, member_ids: ['a', 'b'] },
      { name: 'Salad', price: 10, member_ids: ['c'] },
    ],
    tax: 6,
    tip: 12,
    memberOrder: ids,
  })
  // Subtotals: a 20, b 20, c 20 -> tax and tip split three ways
  assert.equal(r.totalMinor, 7800)
  assert.deepEqual(ids.map((id) => r.perMember[id].total), [2600, 2600, 2600])
  const s = computeSplits({ method: 'itemized', memberIds: ids, itemized: { items: [{ name: 'X', price: 10, member_ids: [] }] } })
  assert.match(s.error, /assigned/)
})

test('multiple payers must add up', () => {
  const r = computePayers({ mode: 'multiple', amounts: { a: 60, b: 30 }, total: 100, memberIds: ids })
  assert.match(r.error, /isn’t paid/)
  const ok = computePayers({ mode: 'multiple', amounts: { a: 70, b: 30 }, total: 100, memberIds: ids })
  assert.equal(ok.error, null)
})

const group = { id: 'g', base_currency: 'USD', simplify_debts: false }
const exp = (over) => ({ id: uuid(), group_id: 'g', currency: 'USD', fx_rate: 1, deleted_at: null, ...over })

test('expense nets sum to zero even with currency conversion', () => {
  const e = exp({ amount: 100, currency: 'EUR', fx_rate: 1.0837, payers: [{ member_id: 'a', amount: 100 }], splits: [{ member_id: 'a', amount: 33.34 }, { member_id: 'b', amount: 33.33 }, { member_id: 'c', amount: 33.33 }] })
  const n = expenseNets(e, 'USD')
  assert.equal(sum(Object.values(n)), 0)
  assert.equal(n.b, -3612)
})

test('pairwise vs simplified debts', () => {
  // a pays 30 for a,b,c; b pays 30 for a,b,c -> c owes a 10 and b 10
  // b pays 60 for a only -> a owes b 60. Nets: a -50, b +70, c -20
  const expenses = [
    exp({ amount: 30, payers: [{ member_id: 'a', amount: 30 }], splits: ids.map((m) => ({ member_id: m, amount: 10 })) }),
    exp({ amount: 30, payers: [{ member_id: 'b', amount: 30 }], splits: ids.map((m) => ({ member_id: m, amount: 10 })) }),
    exp({ amount: 60, payers: [{ member_id: 'b', amount: 60 }], splits: [{ member_id: 'a', amount: 60 }] }),
  ]
  const r = groupBalances(group, expenses, [])
  assert.deepEqual(r.nets, { a: -5000, b: 7000, c: -2000 })
  assert.equal(sum(r.pairwise.map((d) => d.amount)), 8000) // a->b 60 (70-10), c->a 10, c->b 10
  assert.equal(r.simplified.length, 2)
  assert.deepEqual(r.simplified, [{ from: 'a', to: 'b', amount: 5000 }, { from: 'c', to: 'b', amount: 2000 }])
  // Settling clears balances
  const s = [{ id: 's1', group_id: 'g', from_member: 'a', to_member: 'b', amount: 50, currency: 'USD' }, { id: 's2', group_id: 'g', from_member: 'c', to_member: 'b', amount: 20, currency: 'USD' }]
  const after = groupBalances({ ...group, simplify_debts: true }, expenses, s)
  assert.deepEqual(after.nets, {})
  assert.deepEqual(after.debts, [])
})

test('simplifyDebts needs at most n-1 transfers', () => {
  const nets = { a: 500, b: -200, c: -200, d: -100, e: 0 }
  const t = simplifyDebts(nets)
  assert.ok(t.length <= 3)
  assert.equal(sum(t.map((x) => x.amount)), 500)
})

test('recurring occurrences are deterministic and drift-free', () => {
  assert.equal(occurrenceDate('2026-01-31', 'monthly', 1), '2026-02-28')
  assert.equal(occurrenceDate('2026-01-31', 'monthly', 2), '2026-03-31')
  const tpl = exp({ date: '2026-08-15', recurrence: 'monthly', recurrence_next: '2026-09-15', amount: 10, payers: [], splits: [] })
  const due = dueOccurrences(tpl, '2026-11-30')
  assert.deepEqual(due.dates, ['2026-09-15', '2026-10-15', '2026-11-15'])
  assert.equal(due.next, '2026-12-15')
  const o1 = buildOccurrence(tpl, '2026-09-15')
  const o2 = buildOccurrence(tpl, '2026-09-15')
  assert.equal(o1.id, o2.id)
  assert.ok(isUuid(o1.id))
  assert.equal(o1.recurrence, 'none')
  assert.equal(deterministicUuid('x'), deterministicUuid('x'))
  assert.notEqual(deterministicUuid('x'), deterministicUuid('y'))
})

test('receipt parser picks items, tax, tip, total', () => {
  const text = `TRATTORIA ROMA
123 Main St  Tel 555-1234
2 x Margherita Pizza   24.00
Caesar Salad          11.50
House Wine           $18.00
Tiramisu  8.25
SUBTOTAL 61.75
Sales Tax 5.40
Tip 11.00
TOTAL $78.15
VISA ****1234  78.15
CHANGE 0.00`
  const r = parseReceiptText(text)
  assert.deepEqual(r.items.map((i) => i.name), ['Margherita Pizza', 'Caesar Salad', 'House Wine', 'Tiramisu'])
  assert.deepEqual(r.items.map((i) => i.price), [24, 11.5, 18, 8.25])
  assert.equal(r.items[0].qty, 2)
  assert.equal(r.subtotal, 61.75)
  assert.equal(r.tax, 5.4)
  assert.equal(r.tip, 11)
  assert.equal(r.total, 78.15)
  assert.deepEqual(r.warnings, [])
})

test('receipt parser handles warehouse-club receipts (multi-buy lines, garbled tax flags)', () => {
  // Real tesseract.js output from a warehouse-club receipt (personal details removed).
  // Note the tax flags read as "0", "o", "©" and "©O", and the "2 AT 1 FOR" price lines.
  const text = `0980202624 MMPLAINYOGR
2 AT 1 FOR 4.87 9.74 0
0000436344 CTC CEREAL 7.98 0
0000987644 MM PESTO 8.64 O
0990293165 MM MIXDFRUI 12.92 o
0980203975 COOK SHRIMP 16.47 ©O
0000504331 BROCCOLI 4.97 N
0980417102 GROUND BEEF 19.74 ©
0980417102 GROUND BEEF 19.74 ©
0980122937 MMGRANOLA 6.56 O
0990450382 MM JAL BEEF
2 AT 1 FOR 11.98 23.96 O
0990098814 MM HONEY 8.78 O
0990467597 TUNA_POKEKI 19.96 O
0990416887 NURRI VANIL
2 AT 1 FOR 21.98 43.96 0
0000561914 MM WATER 4.28 0
SUBTOTAL 207.70
TAX 12 0 % 0.00
TOTAL 207.70
VISA CREDIT TEND 207.70
CHANGE DUE 0.00`
  const r = parseReceiptText(text)
  assert.equal(r.items.length, 14)
  assert.equal(sum(r.items.map((i) => Math.round(i.price * 100))), 20770)
  assert.deepEqual(r.items[0], { name: 'MMPLAINYOGR', price: 9.74, qty: 2 })
  assert.deepEqual(r.items[9], { name: 'MM JAL BEEF', price: 23.96, qty: 2 })
  assert.deepEqual(r.items[12], { name: 'NURRI VANIL', price: 43.96, qty: 2 })
  assert.equal(r.items[11].name, 'TUNA POKEKI')
  assert.equal(r.subtotal, 207.7)
  assert.equal(r.total, 207.7)
  assert.equal(r.tax, 0)
  assert.deepEqual(r.warnings, [])
  // Trailing-minus discounts
  assert.deepEqual(parseReceiptText('INSTANT COUPON 3.00-\nAPPLES 5.00').items.map((i) => i.price), [-3, 5])

  // Splitting every item three ways: leftover cents rotate, so nobody pays more than a cent or two extra
  const split = computeItemized({ items: r.items.map((it) => ({ ...it, member_ids: ids })), memberOrder: ids })
  const totals = ids.map((id) => split.perMember[id].total)
  assert.equal(sum(totals), 20770)
  assert.ok(Math.max(...totals) - Math.min(...totals) <= 2, `uneven split: ${totals}`)
})

test('receipt parser handles photographed supercenter receipts (barcodes, TAX1, a lost price)', () => {
  // tesseract.js output from a phone photo of a supercenter receipt (store/transaction numbers replaced).
  // Barcodes sit between name and price; the first line's price was lost to a shadow; TOTAL is garbled.
  const text = `WM Supercenter
ST# 01234 OP# 001234 TE# 01 TR# 01234
# ITEMS SOLD 9
TC# 1111 2222 3333 4444 5555 O
FECT TER
2PK WLN SHLF £93735330463 aa
FLOOR LAMP 798919005530 13.97 X
BHG CWL TWST 810212672310 19.88 X
LIGHTBULB 046135415120 10.93 XK
LIGHTBULB 046135415020 11.44 X
LIGHTBULB 046135415000 8.72 X
MS BLK GLB 069445960000 12.74 X
MS 40 PALM 744162958410 34.47 X
LAMSTA0TFIG 744162958430 34.47 KX
SUBTOTAL 159.18
TAX1 7.5000 % 11.94
TOTAL ink 2
} VISA TEND 171.12
CHANGE DUE 0.00
AID A0000000099999
TERMINAL # 12345678`
  const r = parseReceiptText(text)
  assert.equal(r.items.length, 9)
  assert.deepEqual(r.items[0], { name: '2PK WLN SHLF', price: 12.56, qty: 1, guessed: true })
  assert.equal(r.items[1].name, 'FLOOR LAMP') // barcode stripped
  assert.equal(sum(r.items.map((i) => Math.round(i.price * 100))), 15918)
  assert.equal(r.tax, 11.94) // "TAX1" is tax, not an item
  assert.equal(r.subtotal, 159.18)
  assert.equal(r.warnings.length, 1)
  assert.match(r.warnings[0], /2PK WLN SHLF/)
  // Two candidate lines for one missing price: don't guess.
  const ambiguous = parseReceiptText(text.replace('FLOOR LAMP 798919005530 13.97 X', 'FLOOR LAMP 798919005530 l3.9? X'))
  assert.ok(!ambiguous.items.some((i) => i.guessed))
})

// Store formats seen in real receipt photos (OCR-style text, no personal details).
const cents = (items) => sum(items.map((i) => Math.round(i.price * 100)))

test('receipt parser: Aldi (two-character tax codes, "Taxable @%" tax lines, card line before subtotal)', () => {
  const r = parseReceiptText(`ALDI
Your cashier today was Pat
Sparkling Apple 2.29 F3
Hot Cocoa Mix 1.19 F3
Solid Choc Balls 1.99 F2
Holiday Tableware 0.99 N2
ABF Ground Pork 3.49 FB
ABF Ground Pork CANCEL -3.49 FB
ABF Ground Pork NewPRC 1.74 FB
Bananas LRW 1.14 FB
2.38 lb x 0.48/lb
Stuffing Mix 0.59 £3
VISA 10.28
SUBTOTAL 9.93
3.97  2-Taxable @7.250% 0.29
5.96 3-Taxable @1.000% 0.06
AMOUNT DUE 10.28
T O T A L 10.28
9 ITEMS`)
  assert.equal(r.items.length, 9)
  assert.equal(cents(r.items), 993)
  assert.equal(r.items[0].name, 'Sparkling Apple')
  assert.equal(r.items[5].price, -3.49)
  assert.equal(r.tax, 0.35)
  assert.equal(r.total, 10.28)
  assert.equal(receiptScore(r), 3)
})

test('receipt parser: Costco (item numbers, coupons on an item, "6 @" lines, item-count line)', () => {
  const r = parseReceiptText(`COSTCO WHOLESALE
**********Bottom of Basket**********
E 1199652 BUTER CROISS 5.99
E 2 WHOLE MILK 4.98
1239521 KS ULTRA LIQ 15.99 A
0000227822 /1239521 3.20-A
6 @ 8.99
158088 WOODBRG MERL 53.94 A
TOTAL NUMBER OF ITEMS SOLD = 6
E 5685 SPINACH 4.99
SUBTOTAL 82:69
TAX 4.06
**** TOTAL 86.75`)
  assert.deepEqual(r.items.map((i) => [i.name, i.price]), [
    ['BUTER CROISS', 5.99],
    ['WHOLE MILK', 4.98],
    ['KS ULTRA LIQ', 15.99],
    ['KS ULTRA LIQ discount', -3.2],
    ['WOODBRG MERL', 53.94],
    ['SPINACH', 4.99],
  ])
  assert.equal(r.subtotal, 82.69) // "82:69": OCR read the decimal point as a colon
  assert.equal(r.tax, 4.06)
  assert.equal(receiptScore(r), 3)
})

test('receipt parser: Publix (Order Total, multi-buy lines, coupons, voided items)', () => {
  const r = parseReceiptText(`Publix
A&W ROOT BEER
1 @ 2 FOR 6.00 3.00 T F
You Saved 0.50
7 UP 6PK -3.00 F
Vendor Coupon -3.00 F
NURSERY PURE WATER 1.35 F
Voided Item
NURSERY PURE WATER -1.35 F
PUPPERONI DG SNACK 6.19 T
Promotion -6.19 T
BLUE SML BRD DGFD 18.99 T -
Order Total 15.99
Sales Tax 1.12
Grand Total 17.11
Credit Payment 17.11
Savings Summary
Special Price Savings 6.19`)
  assert.equal(r.items[0].name, 'A&W ROOT BEER')
  assert.equal(r.items[0].price, 3)
  assert.equal(r.items.at(-1).price, 18.99) // a stray " -" after the flag isn't a discount
  assert.equal(cents(r.items), 1599)
  assert.equal(r.subtotal, 15.99)
  assert.equal(r.tax, 1.12)
  assert.equal(r.total, 17.11)
  assert.equal(receiptScore(r), 3)
})

test("receipt parser: Sam's Club (voids between two subtotals, noisy flags) and Target (tax on an amount)", () => {
  const sams = parseReceiptText(`E 601887 POM JUICE F 9.98 N
E 674109 TOMATO I 4.68 N as
E 601923 WALNUTS F 11.74 N
E 553528 PECAN PIECEF 10.68 N
SUBTOTAL 37.08
VL 601923 WALNUTS F 11.74-N
VL 553528 PECAN PIECEF 10.68-N
SUBTOTAL 14.66
TAX 1 6.000 % 0.88
TOTAL 15.54
DEBIT TEND 15.54`)
  assert.equal(sams.items.length, 6)
  assert.equal(cents(sams.items), 1466)
  assert.equal(sams.subtotal, 14.66)
  assert.equal(sams.tax, 0.88)
  assert.equal(receiptScore(sams), 3)

  const target = parseReceiptText(`GROCERY
267008011 BANANA FT $0.39
SUBTOTAL $0.39
T = HI TAX 4.7120% on $0.39 30.02
TOTAL 0.41
CASH PAYMENT $0.41`)
  assert.deepEqual(target.items.map((i) => [i.name, i.price]), [['BANANA FT', 0.39]])
  assert.equal(target.tax, 0.02) // garbled "$0.02": taken from total - subtotal instead
})

test('receipt parser: Walmart weighed items and voided entries', () => {
  const r = parseReceiptText(`HUMMUS W/RO 040822017510 F 4.72 Y
BANANAS 000000040110KF
2.21 1b. @ 1 1b. /0.46 1.02 R
** VOIDED ENTRY **
QTIPS 300 CT 305210179000
DEVILED EGG 078742213510 F 4.94 Y
SUBTOTAL 10.68
TAX2 6.9750 % 0.74
TOTAL 11.42`)
  assert.deepEqual(r.items.map((i) => [i.name, i.price]), [
    ['HUMMUS W/RO', 4.72],
    ['BANANAS', 1.02],
    ['DEVILED EGG', 4.94],
  ])
  assert.ok(!r.items.some((i) => i.guessed)) // the voided Q-tips line isn't a lost price
  assert.equal(receiptScore(r), 3)
})

test('ops are idempotent and replayable', () => {
  const g = { id: uuid(), name: 'Home', base_currency: 'USD' }
  const m = { id: uuid(), group_id: g.id, name: 'Me', user_id: 'u1' }
  const e = exp({ group_id: g.id, amount: 5, payers: [], splits: [] })
  const ops = [makeOp('group.create', { group: g, members: [m] }, 'u1'), makeOp('expense.save', e, 'u1'), makeOp('expense.delete', { id: e.id }, 'u1')]
  const once = applyOps(emptyState(), ops)
  const twice = applyOps(once, ops)
  assert.deepEqual(twice, once)
  assert.ok(once.expenses[e.id].deleted_at)
  const restored = applyOp(once, makeOp('expense.restore', { id: e.id }, 'u1'))
  assert.equal(restored.expenses[e.id].deleted_at, null)
  const gone = applyOp(once, makeOp('group.delete', { id: g.id }, 'u1'))
  assert.deepEqual(gone, emptyState())
})

test('backup round-trip remaps the owner and drops other account links', () => {
  const state = buildSampleData('demo-user')
  const backup = JSON.parse(JSON.stringify(buildBackup(state, { userId: 'demo-user', mode: 'demo' })))
  const parsed = parseBackup(JSON.stringify(backup))
  const ops = opsFromBackup(parsed, emptyState(), 'new-user')
  const imported = applyOps(emptyState(), ops)
  assert.equal(Object.keys(imported.expenses).length, Object.keys(state.expenses).length)
  for (const m of Object.values(imported.members)) assert.ok(m.user_id === 'new-user' || m.user_id === null)
  assert.throws(() => parseBackup('{"app":"other"}'), /isn’t an Evenly backup/)
})

test('sample data balances are consistent', () => {
  const state = buildSampleData('me')
  const summaries = userGroupSummaries(state, 'me')
  assert.equal(summaries.length, 3)
  for (const s of summaries) assert.equal(sum(Object.values(s.bal.nets)), 0)
  const friends = friendsSummary(state, 'me')
  assert.deepEqual(friends.map((f) => f.name).sort(), ['Alex', 'Sam'])
})

test('csv escaping blocks formula injection', () => {
  assert.equal(csvEscape('=SUM(A1)'), "'=SUM(A1)")
  assert.equal(csvEscape('-12.5'), '-12.5')
  assert.equal(csvEscape('a,b'), '"a,b"')
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""')
})

test('receiptScore uses the subtotal as a checksum', () => {
  const ok = parseReceiptText('A 1.00\nB 2.50\nSUBTOTAL 3.50\nTAX 0.30\nTOTAL 3.80')
  const off = parseReceiptText('A 1.00\nB 2.90\nSUBTOTAL 3.50\nTOTAL 3.50')
  const noTotals = parseReceiptText('A 1.00\nB 2.50')
  const nothing = parseReceiptText('hello')
  assert.equal(receiptScore(ok), 3)
  assert.ok(receiptScore(off) > 1 && receiptScore(off) < 2)
  assert.ok(receiptScore(noTotals) > 1 && receiptScore(noTotals) < 2)
  assert.equal(receiptScore(nothing), 0)
  // Falls back to total - tax when there is no subtotal line
  assert.equal(receiptScore(parseReceiptText('A 1.00\nB 2.50\nTAX 0.30\nTOTAL 3.80')), 3)
})

test('Zelle alerts: amount, sender and direction across bank wordings', () => {
  const cases = [
    ['Chase: SAM SMITH sent you $25.00 with Zelle®. Reply STOP to end.', 25, 'Sam Smith', true],
    ['You received $1,230.50 from Jordan Lee via Zelle.', 1230.5, 'Jordan Lee', true],
    ['BofA: Zelle payment from TAYLOR R KIM for $40.00 has been deposited into your account', 40, 'Taylor R Kim', true],
    ['Wells Fargo: ZELLE FROM ALEX P ON 11/30 REF # ABC123 $12.34', 12.34, 'Alex P', true],
    ['Zelle: Casey O’Neil sent you $8', 8, 'Casey O’Neil', true],
    ['You sent $30.00 to Sam Smith with Zelle', 30, null, false],
    ['Sam Smith is requesting $15.00 from you with Zelle', 15, null, false],
  ]
  for (const [text, amount, sender, incoming] of cases) {
    const r = parseZelleAlert(text)
    assert.equal(r.amount, amount, text)
    assert.equal(r.incoming, incoming, text)
    if (incoming) assert.equal(r.sender, sender, text)
    assert.equal(r.zelle, true, text)
  }
  assert.equal(parseZelleAlert('Your code is 123456').amount, null)
})

test('Zelle alerts: sender matches group members, preferring the exact debt', () => {
  assert.equal(nameScore('Sam', 'Sam Smith'), 3)
  assert.equal(nameScore('Sam Jones', 'Sam Smith'), 2)
  assert.equal(nameScore('Alex', 'Sam Smith'), 0)
  const state = buildSampleData('me-uid')
  const someone = Object.values(state.members).find((m) => m.user_id !== 'me-uid' && !m.removed)
  const cands = matchSender(state, 'me-uid', someone.name.toUpperCase() + ' X', { balancesFor })
  assert.ok(cands.length >= 1)
  assert.ok(cands.every((c) => c.member.name.split(' ')[0] === someone.name.split(' ')[0]))
  assert.ok(cands.every((c) => c.me.user_id === 'me-uid'))
  assert.equal(matchSender(state, 'me-uid', 'Nobody Here', { balancesFor }).length, 0)
  const owed = cands.find((c) => c.owedMinor > 0)
  if (owed) assert.equal(bestCandidate(cands, owed.owedMinor / 100), owed)
})

test('Zelle alerts: other names (e.g. a legal name) match the member', () => {
  const state = buildSampleData('me-uid')
  const someone = Object.values(state.members).find((m) => m.user_id !== 'me-uid' && !m.removed)
  const text = 'Truist Alerts: MARGARET OKONKWO sent you $40.00 with Zelle for lunch.'
  const sender = parseZelleAlert(text).sender
  assert.equal(sender, 'Margaret Okonkwo')
  assert.equal(matchSender(state, 'me-uid', sender, { balancesFor }).length, 0)
  const withAlias = { ...state, members: { ...state.members, [someone.id]: { ...someone, aliases: ['Margaret Okonkwo'] } } }
  const cands = matchSender(withAlias, 'me-uid', sender, { balancesFor })
  assert.ok(cands.length >= 1 && cands.every((c) => c.member.id === someone.id))
  assert.equal(memberScore({ name: 'Maggie', aliases: ['Margaret Okonkwo'] }, 'Margaret Okonkwo'), 3)
  assert.deepEqual(parseAliases(' Margaret  Okonkwo, maggie ,, M Okonkwo;margaret okonkwo', 'Maggie'), ['Margaret Okonkwo', 'M Okonkwo'])
})
