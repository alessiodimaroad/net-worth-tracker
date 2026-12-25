import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { BudgetConfig, BudgetItem, type SavingsGoal } from '@/types/budget';
import { isRetiredTypeBudget } from '@/lib/utils/budgetUtils';

// Budget Service
//
// Manages CRUD for the user's budget configuration stored as a single
// Firestore document at budgets/{userId}. Full replacement on every write
// (no partial merge) to avoid stale array entries.

const BUDGETS_COLLECTION = 'budgets';

// Settings persisted alongside the budget items in the same document.
export interface BudgetConfigSettings {
  overallMonthlyAmount?: number;
  alertsEnabled?: boolean;
  alertThresholds?: number[];
  savingsGoals?: SavingsGoal[];
}

/** Fetch the user's budget config. Returns null if no document exists yet. */
export async function getBudgetConfig(userId: string): Promise<BudgetConfig | null> {
  try {
    const docRef = doc(db, BUDGETS_COLLECTION, userId);
    const docSnap = await getDoc(docRef);

    if (!docSnap.exists()) {
      return null;
    }

    const data = docSnap.data();
    const stored = (data.items || []) as BudgetItem[];
    return {
      userId: data.userId,
      // Migrate items saved before income/expense kind, period, or the
      // monthlyAmount→amount rename existed.
      items: stored.filter((item) => !isRetiredTypeBudget(item)).map(normalizeItem),
      retired: stored.filter(isRetiredTypeBudget).map(describeRetired),
      overallMonthlyAmount: data.overallMonthlyAmount,
      alertsEnabled: data.alertsEnabled,
      alertThresholds: data.alertThresholds,
      savingsGoals: data.savingsGoals,
      updatedAt: data.updatedAt,
    };
  } catch (error) {
    console.error('Error getting budget config:', error);
    throw new Error('Failed to fetch budget config');
  }
}

/** Save the user's budget config (complete replacement). */
export async function saveBudgetConfig(
  userId: string,
  items: BudgetItem[],
  settings: BudgetConfigSettings = {}
): Promise<void> {
  try {
    const docRef = doc(db, BUDGETS_COLLECTION, userId);

    // Strip undefined fields — Firestore rejects them
    const cleanItems = items.map((item) => {
      const normalized = normalizeItem(item);
      const clean: Record<string, unknown> = {
        id: normalized.id,
        kind: normalized.kind,
        scope: normalized.scope,
        period: normalized.period,
        amount: normalized.amount,
        order: normalized.order,
      };
      if (normalized.expenseType != null) clean.expenseType = normalized.expenseType;
      if (normalized.categoryId != null) clean.categoryId = normalized.categoryId;
      if (normalized.categoryName != null) clean.categoryName = normalized.categoryName;
      if (normalized.subCategoryId != null) clean.subCategoryId = normalized.subCategoryId;
      if (normalized.subCategoryName != null) clean.subCategoryName = normalized.subCategoryName;
      return clean;
    });

    const payload: Record<string, unknown> = {
      userId,
      items: cleanItems,
      updatedAt: new Date(),
    };
    if (settings.overallMonthlyAmount != null) payload.overallMonthlyAmount = settings.overallMonthlyAmount;
    if (settings.alertsEnabled != null) payload.alertsEnabled = settings.alertsEnabled;
    if (settings.alertThresholds != null) payload.alertThresholds = settings.alertThresholds;
    if (settings.savingsGoals?.length) payload.savingsGoals = settings.savingsGoals.map(({ from, amount }) => ({ from, amount }));

    await setDoc(docRef, payload);
  } catch (error) {
    console.error('Error saving budget config:', error);
    throw error;
  }
}

const RETIRED_LABELS: Record<string, string> = {
  variable: 'Spese variabili',
  fixed: 'Spese fisse',
  debt: 'Debiti',
};

/** What the window says of a dropped type budget: the name it had, and its amount. */
function describeRetired(item: { expenseType?: string; amount?: number; monthlyAmount?: number }): { label: string; amount: number } {
  return { label: RETIRED_LABELS[item.expenseType ?? ''] ?? 'Tipo di spesa', amount: item.amount ?? item.monthlyAmount ?? 0 };
}

/**
 * Back-fills fields added after the first budget release so older documents keep
 * working:
 *   - `kind`: a 'type'-scope item is income only when expenseType==='income';
 *     category/subcategory items default to 'expense' (reconciled later).
 *   - `period`: defaults to 'monthly'.
 *   - `amount`: falls back to the legacy `monthlyAmount` field.
 */
function normalizeItem(item: BudgetItem): BudgetItem {
  const legacy = item as BudgetItem & { monthlyAmount?: number };
  const kind =
    item.kind === 'expense' || item.kind === 'income'
      ? item.kind
      : item.scope === 'type' && item.expenseType === 'income'
        ? 'income'
        : 'expense';
  return {
    ...item,
    kind,
    period: item.period ?? 'monthly',
    amount: item.amount ?? legacy.monthlyAmount ?? 0,
  };
}
