export const EXPENSE_CATEGORIES = ['Food', 'Stay', 'Transit', 'Activity', 'Other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type Expense = {
  id: string;
  plan_id: string;
  paid_by: string;
  title: string;
  amount: number;
  split_type: 'equal' | 'custom';
  split_details: any;
};

export type Member = {
  user_id: string;
  full_name: string;
  avatar_url: string;
};

export type Settlement = {
  from: string;
  to: string;
  amount: number;
};

const CATEGORY_PATTERNS: Array<{ category: ExpenseCategory; pattern: RegExp }> = [
  {
    category: 'Stay',
    pattern: /\b(hotel|hostel|airbnb|ryokan|resort|motel|villa|apartment|lodge|inn|cabin|stay|accommodation|lodging|suite|campsite|camping|room night)\b/i,
  },
  {
    category: 'Transit',
    pattern: /\b(flight|flights|airline|plane|train|rail|shinkansen|metro|subway|mrt|bus|coach|tram|ferry|boat|taxi|cab|uber|lyft|grab|ola|rickshaw|transfer|airport|shuttle|car rental|rental car|fuel|gas|petrol|diesel|parking|toll|transit|suica|pasmo|jr pass|oyster|metrocard|commute|rideshare)\b/i,
  },
  {
    category: 'Food',
    pattern: /\b(dinner|lunch|breakfast|brunch|meal|food|restaurant|cafe|coffee|matcha|ramen|sushi|pizza|pasta|burger|taco|tacos|bar|drink|drinks|pub|bakery|dessert|ice cream|gelato|snack|snacks|groceries|grocery|supermarket|bistro|izakaya|trattoria|tea|wine|beer|cocktail|cocktails|buffet|street food|dining)\b/i,
  },
  {
    category: 'Activity',
    pattern: /\b(ticket|tickets|museum|gallery|tour|temple|shrine|park|zoo|aquarium|show|concert|theater|theatre|cinema|movie|spa|onsen|hike|hiking|trek|diving|snorkel|surfing|ski|skiing|kayak|cruise|excursion|entry|entrance|admission|festival|attraction|experience|activity|guide|workshop|safari|theme park|universal|disney|pass)\b/i,
  },
];

/**
 * Infers an expense display category from its title without requiring a DB column.
 */
export function inferExpenseCategory(title: string): ExpenseCategory {
  if (!title || typeof title !== 'string') return 'Other';
  const normalized = title.trim();
  if (!normalized) return 'Other';

  for (const { category, pattern } of CATEGORY_PATTERNS) {
    if (pattern.test(normalized)) {
      return category;
    }
  }
  return 'Other';
}

function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function calculateRawSplits(expenses: Expense[], members: Member[]): Settlement[] {
  if (members.length === 0) return [];

  // balances[A][B] means A owes B this amount (stored in exact float dollars until netted)
  const balances: Record<string, Record<string, number>> = {};

  // Initialize matrix
  for (const m1 of members) {
    balances[m1.user_id] = {};
    for (const m2 of members) {
      balances[m1.user_id][m2.user_id] = 0;
    }
  }

  for (const expense of expenses) {
    const payer = expense.paid_by;
    const expenseAmount = Number(expense.amount);
    if (!balances[payer] || !Number.isFinite(expenseAmount) || expenseAmount <= 0) continue;

    if (expense.split_type === 'equal') {
      const splitAmount = expenseAmount / members.length;

      for (const member of members) {
        if (member.user_id !== payer) {
          balances[member.user_id][payer] += splitAmount;
        }
      }
    } else if (expense.split_type === 'custom' && expense.split_details) {
      for (const [userId, amount] of Object.entries(expense.split_details)) {
        const numAmount = Number(amount);
        if (userId !== payer && balances[userId] && Number.isFinite(numAmount) && numAmount > 0) {
          balances[userId][payer] += numAmount;
        }
      }
    }
  }

  // Net the balances between each pair in integer cents to avoid dust transfers
  const settlements: Settlement[] = [];
  const processed = new Set<string>();

  for (const m1 of members) {
    for (const m2 of members) {
      if (m1.user_id === m2.user_id) continue;

      const pairKey1 = `${m1.user_id}-${m2.user_id}`;
      const pairKey2 = `${m2.user_id}-${m1.user_id}`;

      if (processed.has(pairKey1) || processed.has(pairKey2)) continue;

      const netCents = toCents(balances[m1.user_id][m2.user_id] - balances[m2.user_id][m1.user_id]);

      if (netCents > 0) {
        settlements.push({ from: m1.user_id, to: m2.user_id, amount: netCents / 100 });
      } else if (netCents < 0) {
        settlements.push({ from: m2.user_id, to: m1.user_id, amount: Math.abs(netCents) / 100 });
      }

      processed.add(pairKey1);
      processed.add(pairKey2);
    }
  }

  return settlements.sort((a, b) => b.amount - a.amount);
}

export function calculateSimplifiedSplits(expenses: Expense[], members: Member[]): Settlement[] {
  if (members.length === 0) return [];

  // 1. Calculate the net balance of each user
  const netBalances: Record<string, number> = {};
  for (const m of members) {
    netBalances[m.user_id] = 0;
  }

  for (const expense of expenses) {
    const payer = expense.paid_by;
    const expenseAmount = Number(expense.amount);
    if (netBalances[payer] === undefined || !Number.isFinite(expenseAmount) || expenseAmount <= 0) {
      continue;
    }

    if (expense.split_type === 'equal') {
      const splitAmount = expenseAmount / members.length;

      netBalances[payer] += expenseAmount;
      for (const member of members) {
        netBalances[member.user_id] -= splitAmount;
      }
    } else if (expense.split_type === 'custom' && expense.split_details) {
      netBalances[payer] += expenseAmount;
      for (const [userId, amount] of Object.entries(expense.split_details)) {
        const numAmount = Number(amount);
        if (netBalances[userId] !== undefined && Number.isFinite(numAmount) && numAmount > 0) {
          netBalances[userId] -= numAmount;
        }
      }
    }
  }

  // 2. Convert to integer cents and separate into debtors (< 0) and creditors (> 0)
  const debtors: { user_id: string; cents: number }[] = [];
  const creditors: { user_id: string; cents: number }[] = [];

  for (const [userId, balance] of Object.entries(netBalances)) {
    const cents = toCents(balance);
    if (cents < 0) {
      debtors.push({ user_id: userId, cents });
    } else if (cents > 0) {
      creditors.push({ user_id: userId, cents });
    }
  }

  // 3. Settle debts greedily in integer cents by matching largest debtor with largest creditor
  const settlements: Settlement[] = [];

  debtors.sort((a, b) => a.cents - b.cents);
  creditors.sort((a, b) => b.cents - a.cents);

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx];
    const creditor = creditors[cIdx];

    const settledCents = Math.min(Math.abs(debtor.cents), creditor.cents);

    if (settledCents > 0) {
      settlements.push({
        from: debtor.user_id,
        to: creditor.user_id,
        amount: settledCents / 100,
      });
    }

    debtor.cents += settledCents;
    creditor.cents -= settledCents;

    if (debtor.cents >= 0) {
      dIdx++;
    }
    if (creditor.cents <= 0) {
      cIdx++;
    }
  }

  return settlements.sort((a, b) => b.amount - a.amount);
}
