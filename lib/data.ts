export type TransactionType = "income" | "expense" | "saving";
export type TransactionGroup = "needs" | "wants" | "savings" | "income";

export interface Transaction {
  id: string;
  descriptionKey: string;
  amount: number;
  type: TransactionType;
  categoryKey: string;
  categoryId?: string | null;
  group: TransactionGroup;
  date: string;
  icon: string;
  notes?: string | null;
  paymentMethodId?: string | null;
  paymentMethodKey?: string | null;
  paymentMethodDueDay?: number | null;
  paymentMethodClosingDay?: number | null;
  paymentMethodType?: string | null;
  isPlanned?: boolean;
  isCreditCardInvoice?: boolean;
  // Set when this individual purchase's amount is already folded into a
  // sibling isCreditCardInvoice transaction's total (preserveCreditCardInvoicePurchases),
  // so callers summing totals can avoid double-counting it.
  isCreditCardInvoicePurchase?: boolean;
  // A closed month's leftover, derived on read: there is no row to edit.
  isAutomaticSaving?: boolean;
  installmentGroupId?: string | null;
  installmentNumber?: number | null;
  installmentTotal?: number | null;
  advancedToMonth?: string | null;
  advancedAt?: string | null;
  // Part of this expense paid from the saved total instead of the month's balance.
  savingsFundedAmount?: number;
  // financing_plans.id when this row belongs to an interest-bearing operation.
  financingGroupId?: string | null;
  // goals.id this expense pays into, when linked.
  goalId?: string | null;
  invoice?: CreditCardInvoiceDetails;
}

export type CreditCardInvoicePurchase = {
  amount: number;
  categoryKey: string;
  date: string;
  descriptionKey: string;
  id: string;
  installmentLabel?: string | null;
};

export type CreditCardInvoiceDetails = {
  closingDate: string;
  dueDate: string;
  paidAmount: number;
  paymentMethodKey: string;
  // Advance payments made against this invoice, shown as credits.
  payments: CreditCardInvoicePurchase[];
  purchases: CreditCardInvoicePurchase[];
  totalAmount: number;
  startsAt: string;
};
