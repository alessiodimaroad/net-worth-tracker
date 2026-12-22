/**
 * The draft behind the «Tetto e budget» window (CF5, doc/cashflow-revisione/README.md § 5.9): pure
 * helpers that list what a new budget can point at, order the rows the window prints, build a new
 * item and work out what a «Salva» must write. The window edits a LOCAL copy of the whole
 * configuration; nothing here touches Firestore, so every rule is testable on plain objects.
 */

import type { BudgetItem, BudgetKind, BudgetPeriod } from '@/types/budget';
import type { ExpenseCategory } from '@/types/expenses';
import { budgetItemKey, categoryKind } from '@/lib/utils/budgetUtils';

/** Which of the window's three lists a row belongs to. */
export type BudgetSectionId = 'monthly' | 'annual' | 'income';

export function sectionOfItem(item: Pick<BudgetItem, 'kind' | 'period'>): BudgetSectionId {
  if (item.kind === 'income') return 'income';
  return item.period === 'annual' ? 'annual' : 'monthly';
}

/** What a new row in a section is: its kind and its horizon. */
export function sectionShape(section: BudgetSectionId): { kind: BudgetKind; period: BudgetPeriod } {
  if (section === 'income') return { kind: 'income', period: 'monthly' };
  return { kind: 'expense', period: section };
}

/** The row's name as the window prints it — the income target over every income reads «Tutte le entrate». */
export function budgetRowLabel(item: BudgetItem): string {
  if (item.scope === 'type') return 'Tutte le entrate';
  if (item.scope === 'subcategory') return `${item.categoryName ?? ''} › ${item.subCategoryName ?? ''}`;
  return item.categoryName ?? '';
}

/**
 * The rows of one section in the order the window prints them: «Tutte le entrate» first (it spans
 * the categories), then each category with its subcategories right under it; inside each group by
 * the saved `order`. A subcategory whose category has no row of its own keeps its place by the
 * category's first appearance, so the slice never floats away from its parent.
 */
export function orderSectionRows(items: BudgetItem[], section: BudgetSectionId, categories: ReadonlyArray<ExpenseCategory>): BudgetItem[] {
  const rows = items.filter((i) => sectionOfItem(i) === section);
  const byOrder = (a: BudgetItem, b: BudgetItem) => a.order - b.order;
  const types = rows.filter((i) => i.scope === 'type').sort(byOrder);
  const wholes = rows.filter((i) => i.scope === 'category').sort(byOrder);
  const slices = rows.filter((i) => i.scope === 'subcategory');
  const categoryIndex = new Map(categories.map((c, i) => [c.id, i]));
  const subIndex = (item: BudgetItem) => {
    const sub = categories.find((c) => c.id === item.categoryId)?.subCategories.findIndex((s) => s.id === item.subCategoryId);
    return sub == null || sub < 0 ? Number.MAX_SAFE_INTEGER : sub;
  };

  const out: BudgetItem[] = [...types];
  const placed = new Set<string>();
  for (const whole of wholes) {
    out.push(whole);
    for (const slice of slices.filter((s) => s.categoryId === whole.categoryId).sort((a, b) => subIndex(a) - subIndex(b) || byOrder(a, b))) {
      out.push(slice);
      placed.add(slice.id);
    }
  }
  // Slices whose category has no budget: grouped by category, in the category list's order.
  const loose = slices
    .filter((s) => !placed.has(s.id))
    .sort((a, b) => (categoryIndex.get(a.categoryId ?? '') ?? 0) - (categoryIndex.get(b.categoryId ?? '') ?? 0) || subIndex(a) - subIndex(b));
  return [...out, ...loose];
}

/** One thing a new budget can point at: a category or a subcategory (never a type since D-CF42). */
export interface BudgetChoice {
  /** `budgetItemKey` of the item it would create: the one-budget-per-target rule reads it. */
  key: string;
  label: string;
  scope: 'category' | 'subcategory';
  group: 'Categorie' | 'Sottocategorie';
  categoryId?: string;
  categoryName?: string;
  subCategoryId?: string;
  subCategoryName?: string;
}

/**
 * What a new row of `section` can point at: the categories of
 * its kind and their subcategories — minus every target that already has a budget, in any
 * section (a target holds ONE budget, as the single-item dialog refused before).
 */
export function listBudgetChoices(
  section: BudgetSectionId,
  categories: ReadonlyArray<ExpenseCategory>,
  items: ReadonlyArray<BudgetItem>,
): BudgetChoice[] {
  const { kind } = sectionShape(section);
  const taken = new Set(items.map((i) => `${i.kind}:${budgetItemKey(i)}`));
  const out: BudgetChoice[] = [];

  for (const category of categories.filter((c) => categoryKind(c) === kind)) {
    const catKey = budgetItemKey({ scope: 'category', categoryId: category.id });
    if (!taken.has(`${kind}:${catKey}`)) {
      out.push({ key: catKey, label: category.name, scope: 'category', group: 'Categorie', categoryId: category.id, categoryName: category.name });
    }
  }
  for (const category of categories.filter((c) => categoryKind(c) === kind)) {
    for (const sub of category.subCategories) {
      const key = budgetItemKey({ scope: 'subcategory', categoryId: category.id, subCategoryId: sub.id });
      if (taken.has(`${kind}:${key}`)) continue;
      out.push({
        key,
        label: `${category.name} › ${sub.name}`,
        scope: 'subcategory',
        group: 'Sottocategorie',
        categoryId: category.id,
        categoryName: category.name,
        subCategoryId: sub.id,
        subCategoryName: sub.name,
      });
    }
  }
  return out;
}

/** A new item for `choice` in `section`, ordered after the section's last row. */
export function buildBudgetItem(
  choice: BudgetChoice,
  section: BudgetSectionId,
  amount: number,
  existing: ReadonlyArray<BudgetItem>,
  id: string,
): BudgetItem {
  const { kind, period } = sectionShape(section);
  const maxOrder = existing.filter((i) => i.kind === kind && i.period === period).reduce((max, i) => Math.max(max, i.order), -1);
  const item: BudgetItem = { id, kind, period, scope: choice.scope, amount, order: maxOrder + 1 };
  if (choice.categoryId) {
    item.categoryId = choice.categoryId;
    item.categoryName = choice.categoryName;
  }
  if (choice.subCategoryId) {
    item.subCategoryId = choice.subCategoryId;
    item.subCategoryName = choice.subCategoryName;
  }
  return item;
}
