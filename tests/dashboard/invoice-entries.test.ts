import { describe, expect, it } from "vitest";

import { getInvoiceEntries } from "@/components/dashboard/invoice-advance-payment";
import type { CreditCardInvoicePurchase } from "@/lib/finance/credit-card-invoices";

const entry = (id: string, date: string) =>
  ({ id, date }) as CreditCardInvoicePurchase;

describe("getInvoiceEntries", () => {
  it("interleaves purchases and advance payments, newest first", () => {
    const entries = getInvoiceEntries(
      [entry("p1", "2099-01-05"), entry("p2", "2099-01-20")],
      [entry("a1", "2099-01-10")],
    );

    expect(entries.map(({ item, isPayment }) => [item.id, isPayment])).toEqual([
      ["p2", false],
      ["a1", true],
      ["p1", false],
    ]);
  });

  it("handles a missing payments list", () => {
    expect(
      getInvoiceEntries([entry("p1", "2099-01-05")], undefined),
    ).toHaveLength(1);
  });
});
