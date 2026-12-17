import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { PaymentsScreen } from "@/components/dashboard/payments-screen";
import type { PaymentInvoiceItem } from "@/lib/finance/transactions";

beforeAll(() => {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    formatCurrency: (value: number) => `$${value.toFixed(2)}`,
    formatDate: (value: string | Date) =>
      value instanceof Date ? value.toISOString().slice(0, 10) : value,
    formatNumber: (value: number) => String(value),
    locale: "en",
    t: (key: string) => key,
  }),
}));

const invoice: PaymentInvoiceItem = {
  amount: 300,
  dueDate: "2099-02-10",
  id: "tx-invoice",
  invoice: {
    closingDate: "2099-02-01",
    dueDate: "2099-02-10",
    paidAmount: 0,
    paymentMethodKey: "data.paymentMethod.card",
    purchases: [],
    startsAt: "2099-01-02",
    totalAmount: 300,
  },
  paidAmount: 0,
  paymentMethodKey: "data.paymentMethod.card",
  purchaseCount: 0,
  status: "planned",
  totalAmount: 300,
};

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function renderScreen(
  initialInvoiceId?: string,
  invoiceOverrides: Partial<PaymentInvoiceItem> = {},
) {
  const action = vi.fn().mockResolvedValue(undefined);
  const createInvoiceAdvancePaymentAction = vi
    .fn()
    .mockResolvedValue(undefined);
  render(
    <PaymentsScreen
      categories={[]}
      createInvoiceAdvancePaymentAction={createInvoiceAdvancePaymentAction}
      createPaymentMethodAction={action}
      createSubscriptionAction={action}
      deletePaymentMethodAction={action}
      deleteSubscriptionAction={action}
      initialInvoiceId={initialInvoiceId}
      pauseSubscriptionAction={action}
      paymentMethods={[]}
      paymentsDueData={{
        bills: [],
        currentInvoices: [],
        invoices: [{ ...invoice, ...invoiceOverrides }],
        subscriptions: [],
        summary: {
          nextDueDate: invoice.dueDate,
          totalBills: 0,
          totalDue: 300,
          totalInvoices: 300,
          totalSubscriptions: 0,
        },
      }}
      resumeSubscriptionAction={action}
      selectedMonth="2099-02"
      subscriptions={[]}
      transactionPaymentMethods={[]}
      updatePaymentMethodAction={action}
      updateSubscriptionAction={action}
    />,
  );
  return { createInvoiceAdvancePaymentAction };
}

describe("PaymentsScreen initialInvoiceId", () => {
  it("opens the advance payment dialog for the linked invoice", () => {
    renderScreen("tx-invoice");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("payments.invoiceAdvanceTitle")).toBeTruthy();
  });

  it("does not open a dialog without a linked invoice", () => {
    renderScreen();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ignores an unknown invoice id", () => {
    renderScreen("missing");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("drops the invoice param from the URL once opened", () => {
    window.history.replaceState(
      null,
      "",
      "/payments?month=2099-02&invoice=tx-invoice",
    );
    renderScreen("tx-invoice");
    expect(window.location.search).toBe("?month=2099-02");
  });

  it("submits a partial advance payment for the linked invoice", async () => {
    const user = userEvent.setup();
    const { createInvoiceAdvancePaymentAction } = renderScreen("tx-invoice");
    const dialog = screen.getByRole("dialog");

    await user.type(
      within(dialog).getByLabelText("payments.details.amount"),
      "10000",
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: "payments.invoiceAdvanceConfirm",
      }),
    );

    expect(createInvoiceAdvancePaymentAction).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 100, invoiceId: "tx-invoice" }),
    );
  });

  it("applies the existing validation to the deep-linked dialog", async () => {
    const user = userEvent.setup();
    const { createInvoiceAdvancePaymentAction } = renderScreen("tx-invoice");
    const dialog = screen.getByRole("dialog");

    await user.type(
      within(dialog).getByLabelText("payments.details.amount"),
      "40000",
    );
    await user.click(
      within(dialog).getByRole("button", {
        name: "payments.invoiceAdvanceConfirm",
      }),
    );

    expect(createInvoiceAdvancePaymentAction).not.toHaveBeenCalled();
  });

  it("marks a closed invoice as paid with the remaining amount", async () => {
    const user = userEvent.setup();
    const { createInvoiceAdvancePaymentAction } = renderScreen("tx-invoice", {
      isOpen: false,
    });

    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "payments.invoiceMarkPaid",
      }),
    );

    expect(createInvoiceAdvancePaymentAction).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 300, invoiceId: "tx-invoice" }),
    );
  });

  it("does not offer mark as paid on the open invoice", () => {
    renderScreen("tx-invoice", { isOpen: true });

    expect(
      within(screen.getByRole("dialog")).queryByRole("button", {
        name: "payments.invoiceMarkPaid",
      }),
    ).toBeNull();
  });
});
