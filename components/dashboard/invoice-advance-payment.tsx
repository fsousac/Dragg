"use client";

import {
  useState,
  useTransition,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { createInvoiceAdvancePaymentAction } from "@/app/transactions/actions";
import { CurrencyInput } from "@/components/dashboard/form-inputs/currency-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type CreditCardInvoicePurchase } from "@/lib/data";
import { type TransactionFormPaymentMethod } from "@/lib/finance/transactions";

type Translate = (key: string) => string;

export type InvoicePaymentFormState = {
  amount: number;
  date: string;
  paymentMethod: string;
};

type PaymentMethodOption = Pick<TransactionFormPaymentMethod, "id" | "label">;

// An invoice is paid from cash or a debit account, never from another card.
export function getInvoicePaymentMethodOptions(
  paymentMethods: TransactionFormPaymentMethod[],
) {
  return paymentMethods.filter(
    (paymentMethod) => paymentMethod.type !== "credit",
  );
}

export function createInvoicePaymentForm(
  paymentMethods: TransactionFormPaymentMethod[],
  today: string,
): InvoicePaymentFormState {
  return {
    amount: 0,
    date: today,
    paymentMethod:
      getInvoicePaymentMethodOptions(paymentMethods)[0]?.id ??
      paymentMethods[0]?.id ??
      "none",
  };
}

export function validateInvoiceAdvanceAmount(
  amount: number,
  invoiceAmount: number,
  t: Translate,
) {
  if (amount <= 0) return t("payments.invoiceAdvanceAmountRequired");
  if (amount > invoiceAmount) return t("payments.invoiceAdvanceAmountTooHigh");
  return null;
}

type InvoiceAdvancePaymentFormProps = {
  invoicePaymentForm: InvoicePaymentFormState;
  setInvoicePaymentForm: Dispatch<SetStateAction<InvoicePaymentFormState>>;
  invoicePaymentMethodOptions: PaymentMethodOption[];
  transactionPaymentMethods: PaymentMethodOption[];
  t: Translate;
};

function InvoiceAdvanceMethodField({
  invoicePaymentForm,
  setInvoicePaymentForm,
  invoicePaymentMethodOptions,
  transactionPaymentMethods,
  t,
}: InvoiceAdvancePaymentFormProps) {
  const paymentMethodOptions = invoicePaymentMethodOptions.length
    ? invoicePaymentMethodOptions
    : transactionPaymentMethods;

  return (
    <div className="grid gap-2">
      <Label>{t("payments.details.paymentMethod")}</Label>
      <Select
        value={invoicePaymentForm.paymentMethod}
        onValueChange={(value) =>
          setInvoicePaymentForm((current) => ({
            ...current,
            paymentMethod: value,
          }))
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {paymentMethodOptions.map((paymentMethod) => (
            <SelectItem key={paymentMethod.id} value={paymentMethod.id}>
              {t(paymentMethod.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function InvoiceAdvanceDateField({
  invoicePaymentForm,
  setInvoicePaymentForm,
  t,
}: Pick<
  InvoiceAdvancePaymentFormProps,
  "invoicePaymentForm" | "setInvoicePaymentForm" | "t"
>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="invoice-advance-date">
        {t("payments.details.transactionDate")}
      </Label>
      <Input
        id="invoice-advance-date"
        type="date"
        value={invoicePaymentForm.date}
        onChange={(event) =>
          setInvoicePaymentForm((current) => ({
            ...current,
            date: event.target.value,
          }))
        }
        className="w-full max-w-full min-w-0 appearance-none overflow-hidden pr-3 text-left [&::-webkit-calendar-picker-indicator]:shrink-0 [&::-webkit-date-and-time-value]:min-w-0 [&::-webkit-date-and-time-value]:overflow-hidden [&::-webkit-date-and-time-value]:text-left"
      />
    </div>
  );
}

export function InvoiceAdvancePaymentForm(
  props: InvoiceAdvancePaymentFormProps,
) {
  const { invoicePaymentForm, setInvoicePaymentForm, t } = props;

  return (
    <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4">
      <div>
        <p className="text-sm font-medium">
          {t("payments.invoiceAdvanceTitle")}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("payments.invoiceAdvanceDescription")}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="grid gap-2">
          <CurrencyInput
            id="invoice-advance-amount"
            label={t("payments.details.amount")}
            value={invoicePaymentForm.amount}
            onValueChange={(amount) =>
              setInvoicePaymentForm((current) => ({ ...current, amount }))
            }
            labelClassName="normal-case tracking-normal text-foreground"
          />
        </div>
        <InvoiceAdvanceMethodField {...props} />
        <InvoiceAdvanceDateField {...props} />
      </div>
    </div>
  );
}

// Same form as Payments, self-contained for screens that only show an invoice.
export function InvoiceAdvancePaymentPanel({
  invoiceId,
  invoiceAmount,
  paymentMethods,
  t,
  onPaid,
}: {
  readonly invoiceId: string;
  readonly invoiceAmount: number;
  readonly paymentMethods: TransactionFormPaymentMethod[];
  readonly t: Translate;
  readonly onPaid?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [form, setForm] = useState(() =>
    createInvoicePaymentForm(
      paymentMethods,
      new Date().toISOString().slice(0, 10),
    ),
  );

  const handleConfirm = () => {
    const validationError = validateInvoiceAdvanceAmount(
      form.amount,
      invoiceAmount,
      t,
    );
    if (validationError) {
      toast.error(validationError);
      return;
    }

    startTransition(async () => {
      try {
        await createInvoiceAdvancePaymentAction({ ...form, invoiceId });
        toast.success(t("payments.invoiceAdvanceSuccess"));
        onPaid?.();
        router.refresh();
      } catch (error) {
        console.error("Error creating invoice advance payment:", error);
        toast.error(t("payments.invoiceAdvanceError"));
      }
    });
  };

  return (
    <div className="grid gap-3">
      <InvoiceAdvancePaymentForm
        invoicePaymentForm={form}
        setInvoicePaymentForm={setForm}
        invoicePaymentMethodOptions={getInvoicePaymentMethodOptions(
          paymentMethods,
        )}
        transactionPaymentMethods={paymentMethods}
        t={t}
      />
      <Button type="button" disabled={isPending} onClick={handleConfirm}>
        {isPending
          ? t("payments.invoiceAdvanceSaving")
          : t("payments.invoiceAdvanceConfirm")}
      </Button>
    </div>
  );
}

// Purchases and advance payments in one list, newest first, like transactions.
export function getInvoiceEntries(
  purchases: CreditCardInvoicePurchase[],
  payments: CreditCardInvoicePurchase[] | undefined,
) {
  return [
    ...purchases.map((item) => ({ item, isPayment: false })),
    ...(payments ?? []).map((item) => ({ item, isPayment: true })),
  ].sort((a, b) => b.item.date.localeCompare(a.item.date));
}

// Advance payments read as credits in the invoice list, like income rows.
export function InvoicePaymentRow({
  payment,
  t,
  formatCurrency,
  formatDate,
}: {
  readonly payment: CreditCardInvoicePurchase;
  readonly t: Translate;
  readonly formatCurrency: (value: number) => string;
  readonly formatDate: (
    value: string,
    options?: Intl.DateTimeFormatOptions,
  ) => string;
}) {
  return (
    <div className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {t(payment.descriptionKey)}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {formatDate(payment.date, { day: "numeric", month: "short" })}
        </p>
      </div>
      <p className="text-sm font-semibold tabular-nums text-income sm:text-right">
        +{formatCurrency(payment.amount)}
      </p>
    </div>
  );
}
