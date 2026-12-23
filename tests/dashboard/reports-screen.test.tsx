import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ReportsScreen } from "@/components/dashboard/reports-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/reports",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/dashboard/page-header", () => ({
  PageHeader: () => null,
}));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    formatCurrency: (value: number) => `$${value.toFixed(2)}`,
    formatDate: (value: string) => value,
    t: (key: string) => key,
  }),
}));

function report(month: string, savings: number) {
  return {
    excessExpenses: 0,
    expenses: 0,
    grossSavings: 0,
    income: 0,
    month,
    monthKey: month,
    netWorth: 0,
    savings,
    year: "2026",
  };
}

describe("ReportsScreen", () => {
  it("shows an improvement after a month that used up savings", () => {
    render(
      <ReportsScreen
        reportsData={{
          monthlyReports: [report("2026-11", 300), report("2026-10", -200)],
          periodMonths: 6,
          selectedMonth: "2026-11",
          transactions: [],
        }}
      />,
    );

    const card = screen.getByText("data.group.savings").parentElement!;
    expect(card).toHaveTextContent("$300.00");
    const change = screen.getByText(/250\.0%/);
    expect(card).toContainElement(change);
    expect(change).toHaveClass("text-income");
  });
});
