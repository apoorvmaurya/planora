import { describe, it, expect } from 'vitest'
import {
  calculateRawSplits,
  calculateSimplifiedSplits,
  inferExpenseCategory,
  Expense,
  Member,
} from '@/lib/utils/splitCalculator'

describe('Expense Split & Settlement Calculator', () => {
  const members: Member[] = [
    { user_id: 'user-a', full_name: 'Alice', avatar_url: '' },
    { user_id: 'user-b', full_name: 'Bob', avatar_url: '' },
    { user_id: 'user-c', full_name: 'Charlie', avatar_url: '' },
  ]

  it('calculates equal splits correctly among members', () => {
    const expenses: Expense[] = [
      {
        id: 'exp-1',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Group Dinner',
        amount: 90,
        split_type: 'equal',
        split_details: {},
      },
    ]

    const settlements = calculateRawSplits(expenses, members)
    // 90 split 3 ways = 30 each. Bob owes Alice 30, Charlie owes Alice 30.
    expect(settlements).toHaveLength(2)

    const bobToAlice = settlements.find((s) => s.from === 'user-b' && s.to === 'user-a')
    const charlieToAlice = settlements.find((s) => s.from === 'user-c' && s.to === 'user-a')

    expect(bobToAlice?.amount).toBeCloseTo(30)
    expect(charlieToAlice?.amount).toBeCloseTo(30)
  })

  it('nets bilateral debts between members correctly', () => {
    const expenses: Expense[] = [
      {
        id: 'exp-1',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Taxi',
        amount: 60, // B owes A 30
        split_type: 'equal',
        split_details: {},
      },
      {
        id: 'exp-2',
        plan_id: 'plan-1',
        paid_by: 'user-b',
        title: 'Museum tickets for 2',
        amount: 20, // A owes B 10
        split_type: 'custom',
        split_details: { 'user-a': 10, 'user-b': 10 },
      },
    ]

    const twoMembers: Member[] = [
      { user_id: 'user-a', full_name: 'Alice', avatar_url: '' },
      { user_id: 'user-b', full_name: 'Bob', avatar_url: '' },
    ]

    const raw = calculateRawSplits(expenses, twoMembers)
    // B owed A 30, A owed B 10 -> Net: B owes A 20
    expect(raw).toHaveLength(1)
    expect(raw[0].from).toBe('user-b')
    expect(raw[0].to).toBe('user-a')
    expect(raw[0].amount).toBeCloseTo(20)
  })

  it('calculates optimal multi-party debt minimization', () => {
    const expenses: Expense[] = [
      {
        id: 'exp-1',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Hotel',
        amount: 300, // 100 each
        split_type: 'equal',
        split_details: {},
      },
    ]

    const settlements = calculateSimplifiedSplits(expenses, members)
    // Total owed: Bob owes 100, Charlie owes 100, Alice receives 200
    const totalAliceReceives = settlements
      .filter((s) => s.to === 'user-a')
      .reduce((sum, s) => sum + s.amount, 0)

    expect(totalAliceReceives).toBeCloseTo(200)
  })

  it('returns empty array when members list is empty (zero-member guard)', () => {
    const expenses: Expense[] = [
      {
        id: 'exp-1',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Lunch',
        amount: 50,
        split_type: 'equal',
        split_details: {},
      },
    ]
    expect(calculateRawSplits(expenses, [])).toEqual([])
    expect(calculateSimplifiedSplits(expenses, [])).toEqual([])
  })

  it('ignores non-positive, NaN, and unknown-payer expenses without emitting dust', () => {
    const expenses: Expense[] = [
      {
        id: 'exp-zero',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Zero',
        amount: 0,
        split_type: 'equal',
        split_details: {},
      },
      {
        id: 'exp-neg',
        plan_id: 'plan-1',
        paid_by: 'user-b',
        title: 'Refund',
        amount: -10,
        split_type: 'equal',
        split_details: {},
      },
      {
        id: 'exp-nan',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Corrupt',
        amount: Number.NaN,
        split_type: 'equal',
        split_details: {},
      },
      {
        id: 'exp-ghost',
        plan_id: 'plan-1',
        paid_by: 'ghost-user',
        title: 'Former Member',
        amount: 120,
        split_type: 'equal',
        split_details: {},
      },
    ]
    expect(calculateRawSplits(expenses, members)).toEqual([])
    expect(calculateSimplifiedSplits(expenses, members)).toEqual([])
  })

  it('keeps repeating decimal splits zero-sum with no <= 0.00 dust transfers', () => {
    const expenses: Expense[] = [
      {
        id: 'exp-1',
        plan_id: 'plan-1',
        paid_by: 'user-a',
        title: 'Ramen',
        amount: 100, // 33.3333... each
        split_type: 'equal',
        split_details: {},
      },
      {
        id: 'exp-2',
        plan_id: 'plan-1',
        paid_by: 'user-b',
        title: 'Coffee',
        amount: 10, // 3.3333... each
        split_type: 'equal',
        split_details: {},
      },
    ]

    const simplified = calculateSimplifiedSplits(expenses, members)
    expect(simplified.length).toBeGreaterThan(0)
    expect(simplified.every((s) => s.amount >= 0.01)).toBe(true)

    // Verify exact zero-sum balance across transfers
    const netByUser: Record<string, number> = {}
    for (const s of simplified) {
      netByUser[s.from] = (netByUser[s.from] ?? 0) - s.amount
      netByUser[s.to] = (netByUser[s.to] ?? 0) + s.amount
    }
    const netSum = Object.values(netByUser).reduce((acc, v) => acc + v, 0)
    expect(Math.abs(netSum)).toBeLessThanOrEqual(0.01)

    // Alice net ideal: +100 - 36.6667 = +63.3333
    // Bob net ideal: +10 - 36.6667 = -26.6667
    // Charlie net ideal: -36.6667
    expect(Math.abs((netByUser['user-a'] ?? 0) - (100 - 110 / 3))).toBeLessThanOrEqual(0.01)
    expect(Math.abs((netByUser['user-b'] ?? 0) - (10 - 110 / 3))).toBeLessThanOrEqual(0.01)
    expect(Math.abs((netByUser['user-c'] ?? 0) - (-110 / 3))).toBeLessThanOrEqual(0.01)
  })

  it('cancels balanced circular debts to zero settlements', () => {
    const expenses: Expense[] = [
      { id: '1', plan_id: 'p', paid_by: 'user-a', title: 'Dinner', amount: 30, split_type: 'equal', split_details: {} },
      { id: '2', plan_id: 'p', paid_by: 'user-b', title: 'Lunch', amount: 30, split_type: 'equal', split_details: {} },
      { id: '3', plan_id: 'p', paid_by: 'user-c', title: 'Breakfast', amount: 30, split_type: 'equal', split_details: {} },
    ]
    expect(calculateSimplifiedSplits(expenses, members)).toEqual([])
    expect(calculateRawSplits(expenses, members)).toEqual([])
  })

  it('reduces transaction count for a debt chain when simplified', () => {
    // A pays for B (50), B pays for C (50) => simplified needs just 1 transfer: C -> A (50)
    const expenses: Expense[] = [
      {
        id: '1',
        plan_id: 'p',
        paid_by: 'user-a',
        title: 'Cab',
        amount: 50,
        split_type: 'custom',
        split_details: { 'user-b': 50 },
      },
      {
        id: '2',
        plan_id: 'p',
        paid_by: 'user-b',
        title: 'Snacks',
        amount: 50,
        split_type: 'custom',
        split_details: { 'user-c': 50 },
      },
    ]

    const raw = calculateRawSplits(expenses, members)
    const simplified = calculateSimplifiedSplits(expenses, members)

    expect(raw).toHaveLength(2)
    expect(simplified).toHaveLength(1)
    expect(simplified[0]).toEqual({ from: 'user-c', to: 'user-a', amount: 50 })
  })

  describe('inferExpenseCategory', () => {
    it('classifies common travel expenses accurately', () => {
      expect(inferExpenseCategory('Dinner at Trattoria Da Enzo')).toBe('Food')
      expect(inferExpenseCategory('Matcha latte & snacks')).toBe('Food')
      expect(inferExpenseCategory('Kyoto Ryokan Stay')).toBe('Stay')
      expect(inferExpenseCategory('Airbnb Downtown')).toBe('Stay')
      expect(inferExpenseCategory('Shinkansen bullet train')).toBe('Transit')
      expect(inferExpenseCategory('JR Pass 7-day')).toBe('Transit')
      expect(inferExpenseCategory('Uber to airport')).toBe('Transit')
      expect(inferExpenseCategory('teamLab Museum Tickets')).toBe('Activity')
      expect(inferExpenseCategory('Hakone Onsen entry')).toBe('Activity')
      expect(inferExpenseCategory('Sim card & adapter')).toBe('Other')
      expect(inferExpenseCategory('')).toBe('Other')
    })

    it('uses word boundaries so substrings like "inn" inside "Dinner" do not misclassify', () => {
      expect(inferExpenseCategory('Group Dinner')).toBe('Food')
      expect(inferExpenseCategory('Embarkation fee')).toBe('Other')
    })
  })
})

