import { type TransactionGroup } from "@/lib/data";

export type BudgetGroup = Exclude<TransactionGroup, "income">;

export type BudgetGroupUsage = {
  exceededAmount: number;
  isOverBudget: boolean;
  plannedAmount: number;
  progressValue: number;
  remainingAmount: number;
  spentAmount: number;
  usagePercentage: number;
};

export const BUDGET_GROUP_RATIOS = {
  needs: 0.5,
  wants: 0.3,
  savings: 0.2,
} as const satisfies Record<BudgetGroup, number>;

function toMoneyValue(value: number) {
  return Number(value.toFixed(2));
}

export function calculateBudgetUsage(
  spentAmount: number,
  plannedAmount: number,
): BudgetGroupUsage {
  const safeSpentAmount = Number.isFinite(spentAmount)
    ? Math.max(spentAmount, 0)
    : 0;
  const safePlannedAmount = Number.isFinite(plannedAmount)
    ? Math.max(plannedAmount, 0)
    : 0;
  const usagePercentage =
    safePlannedAmount > 0
      ? Math.round((safeSpentAmount / safePlannedAmount) * 100)
      : 0;
  const remainingAmount = toMoneyValue(safePlannedAmount - safeSpentAmount);
  const exceededAmount = toMoneyValue(
    Math.max(safeSpentAmount - safePlannedAmount, 0),
  );

  return {
    exceededAmount,
    isOverBudget: exceededAmount > 0,
    plannedAmount: safePlannedAmount,
    progressValue: Math.min(Math.max(usagePercentage, 0), 100),
    remainingAmount,
    spentAmount: safeSpentAmount,
    usagePercentage,
  };
}

export function calculateBudgetData(
  monthlyIncome: number,
  spentByGroup: Record<BudgetGroup, number>,
  plannedSpentByGroup?: Record<BudgetGroup, number>,
) {
  const safeMonthlyIncome = Number.isFinite(monthlyIncome)
    ? Math.max(monthlyIncome, 0)
    : 0;

  return {
    needs: createBudgetGroupData({
      budgetRatio: BUDGET_GROUP_RATIOS.needs,
      monthlyIncome: safeMonthlyIncome,
      plannedSpentAmount: plannedSpentByGroup?.needs,
      spentAmount: spentByGroup.needs,
    }),
    savings: createBudgetGroupData({
      budgetRatio: BUDGET_GROUP_RATIOS.savings,
      monthlyIncome: safeMonthlyIncome,
      plannedSpentAmount: plannedSpentByGroup?.savings,
      spentAmount: spentByGroup.savings,
    }),
    wants: createBudgetGroupData({
      budgetRatio: BUDGET_GROUP_RATIOS.wants,
      monthlyIncome: safeMonthlyIncome,
      plannedSpentAmount: plannedSpentByGroup?.wants,
      spentAmount: spentByGroup.wants,
    }),
  };
}

export function sumBudgetUsageByGroup(
  transactions: Array<{
    amount: number;
    group: TransactionGroup;
    isAutomaticSaving?: boolean;
    notes?: string | null;
    savingsFundedAmount?: number;
  }>,
) {
  return transactions.reduce(
    (totals, transaction) => {
      if (
        transaction.group === "income" ||
        // What a month had left was not spent from any budget.
        transaction.isAutomaticSaving ||
        transaction.notes?.includes("paused")
      ) {
        return totals;
      }

      // Part paid from saved funds did not come out of the month's income.
      totals[transaction.group] += Math.max(
        Math.abs(transaction.amount) - (transaction.savingsFundedAmount ?? 0),
        0,
      );
      return totals;
    },
    {
      needs: 0,
      savings: 0,
      wants: 0,
    } satisfies Record<BudgetGroup, number>,
  );
}

function createBudgetGroupData(options: {
  budgetRatio: number;
  monthlyIncome: number;
  plannedSpentAmount?: number;
  spentAmount: number;
}) {
  const budget = toMoneyValue(options.monthlyIncome * options.budgetRatio);
  const usage = calculateBudgetUsage(options.spentAmount, budget);

  return {
    budget,
    percentage: usage.usagePercentage,
    plannedSpent: options.plannedSpentAmount ?? usage.spentAmount,
    spent: usage.spentAmount,
  };
}
