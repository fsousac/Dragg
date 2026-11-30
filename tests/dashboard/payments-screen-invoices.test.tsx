import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { PaymentsScreen } from "@/components/dashboard/payments-screen";
import type {
  PaymentInvoiceItem,
  PaymentsDueData,
} from "@/lib/finance/transactions";

beforeAll(() => {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    formatCurrency: (value: number) => `$${value.toFixed(2)}`,
    formatDate: (value: string | Date) =>
      value instanceof Date ? value.toISOString().slice(0, 10) : value,
  }),
}));

function invoice(
  id: string,
  isOpen: boolean,
  cycle: { startsAt: string; closingDate: string; dueDate: string },
  amount: number,
): PaymentInvoiceItem {
  return {
    amount,
    dueDate: cycle.dueDate,
    id,
    invoice: {
      ...cycle,
      paidAmount: 0,
      paymentMethodKey: "Visa",
      purchases: [],
      totalAmount: amount,
    },
    isOpen,
    paidAmount: 0,
    paymentMethodKey: "Visa",
    purchaseCount: 0,
    status: "planned",
    totalAmount: amount,
  };
}

const closedInvoice = invoice(
  "visa:2099-01",
  false,
  { startsAt: "2098-12-10", closingDate: "2099-01-09", dueDate: "2099-01-20" },
  100,
);
const openInvoice = invoice(
  "visa:2099-02",
  true,
  { startsAt: "2099-01-10", closingDate: "2099-02-09", dueDate: "2099-02-20" },
  40,
);

function renderScreen(createInvoiceAdvancePaymentAction = vi.fn()) {
  const paymentsDueData: PaymentsDueData = {
    bills: [],
    currentInvoices: [closedInvoice, openInvoice],
    // The selected month also lists the closed invoice: it must not repeat.
    invoices: [closedInvoice],
    subscriptions: [],
    summary: {
      nextDueDate: null,
      totalBills: 0,
      totalDue: 0,
      totalInvoices: 0,
      totalSubscriptions: 0,
    },
  };
  const noop = vi.fn(async () => {});

  render(
    <PaymentsScreen
      categories={[]}
      createInvoiceAdvancePaymentAction={createInvoiceAdvancePaymentAction}
      createPaymentMethodAction={noop}
      createSubscriptionAction={noop}
      deletePaymentMethodAction={noop}
      deleteSubscriptionAction={noop}
      pauseSubscriptionAction={noop}
      paymentMethods={[]}
      paymentsDueData={paymentsDueData}
      resumeSubscriptionAction={noop}
      selectedMonth="2099-01"
      subscriptions={[]}
      transactionPaymentMethods={[{ id: "pix", label: "Pix", type: "pix" }]}
      updatePaymentMethodAction={noop}
      updateSubscriptionAction={noop}
    />,
  );
}

function invoiceRows() {
  return screen
    .getAllByText("payments.invoicePeriod", { exact: false })
    .map((node) => node.closest("button") as HTMLElement);
}

describe("PaymentsScreen invoices (#79)", () => {
  it("shows the closed and the open invoice once each, with period, status, due date and amount", () => {
    renderScreen();

    const rows = invoiceRows();
    expect(rows).toHaveLength(2);

    const [closedRow, openRow] = rows;
    expect(within(closedRow).getByText("payments.invoiceClosed")).toBeTruthy();
    expect(within(closedRow).getByText(/2098-12-10 - 2099-01-09/)).toBeTruthy();
    expect(within(closedRow).getByText("$100.00")).toBeTruthy();
    expect(within(closedRow).getByText(/2099-01-20/)).toBeTruthy();

    expect(within(openRow).getByText("payments.invoiceOpen")).toBeTruthy();
    expect(within(openRow).getByText(/2099-01-10 - 2099-02-09/)).toBeTruthy();
    expect(within(openRow).getByText("$40.00")).toBeTruthy();
    expect(within(openRow).getByText(/2099-02-20/)).toBeTruthy();
  });

  it("starts the advance-payment flow for the open invoice", async () => {
    const action = vi.fn(async () => {});
    renderScreen(action);

    await userEvent.click(invoiceRows()[1]);
    expect(screen.getByText("payments.invoiceAdvanceTitle")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("payments.details.amount"), {
      target: { value: "1000" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "payments.invoiceAdvanceConfirm" }),
    );

    expect(action).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 10, invoiceId: openInvoice.id }),
    );
  });
});
