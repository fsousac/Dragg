import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TransactionForm,
  type TransactionFormData,
} from "@/components/dashboard/transaction-form";
import {
  type TransactionFormCategory,
  type TransactionFormPaymentMethod,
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

const { pushMock, refreshMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  refreshMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: refreshMock }),
  useSearchParams: () => new URLSearchParams("month=2026-07"),
}));

vi.mock("@/app/transactions/actions", () => ({
  getFundingContextAction: vi
    .fn()
    .mockResolvedValue({ totalSaved: 5000, availableBalance: 5000 }),
  getGoalOptionsAction: vi.fn().mockResolvedValue([]),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const translations: Record<string, string> = {
  "common.required": "Required",
  "transaction.typeExpense": "Expense",
  "transaction.typeIncome": "Income",
  "transaction.typeSaving": "Saving",
  "transaction.amount": "Amount",
  "transaction.category": "Category",
  "transaction.addCategory": "Add category",
  "transaction.description": "Description",
  "transaction.descriptionPlaceholder": "e.g. Groceries",
  "transaction.paymentMethod": "Payment method",
  "transaction.addPaymentMethod": "Add payment method",
  "transaction.date": "Date",
  "transaction.installmentCount": "Number of installments",
  "transaction.installmentRange": "Whole number from 1 to 120",
  "transaction.notes": "Notes",
  "transaction.notesPlaceholder": "Add a note",
  "transaction.saving": "Saving...",
  "transaction.save": "Save",
  "transaction.recordSuccess": "Transaction saved",
  "transaction.recordError": "Could not save transaction",
  "data.category.rent": "Rent",
  "data.category.entertainment": "Entertainment",
  "data.category.investments": "Investments",
  "data.category.receipts": "Receipts",
  "pm.debit": "Debit Card",
  "pm.credit": "Credit Card",
  "pm.boleto": "Boleto",
  "pm.storeBoleto": "Store Boleto Plan",
  "screen.categories.newCategory": "New category",
  "category.createDescription": "Create a new category",
  "screen.payments.newPayment": "New payment method",
  "paymentMethod.createDescription": "Create a new payment method",
};

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    formatCurrency: (value: number) => `$${value.toFixed(2)}`,
    formatDate: (value: string | Date) =>
      value instanceof Date ? value.toISOString().slice(0, 10) : value,
    formatNumber: (value: number) => String(value),
    locale: "en",
    t: (key: string) => translations[key] ?? key,
  }),
}));

const categories: TransactionFormCategory[] = [
  {
    group: "needs",
    id: "cat-needs",
    icon: "🏠",
    label: "data.category.rent",
    monthlyLimit: 1000,
  },
  {
    group: "wants",
    id: "cat-wants",
    icon: "🎬",
    label: "data.category.entertainment",
    monthlyLimit: 300,
  },
  {
    group: "savings",
    id: "cat-savings",
    icon: "💰",
    label: "data.category.investments",
    monthlyLimit: 500,
  },
  {
    group: "income",
    id: "cat-income",
    icon: "💵",
    label: "data.category.receipts",
    monthlyLimit: 0,
  },
];

const categoriesNoSavings = categories.filter((c) => c.group !== "savings");

const paymentMethods: TransactionFormPaymentMethod[] = [
  { id: "pm-debit", label: "pm.debit", type: "debit" },
  { id: "pm-credit", label: "pm.credit", type: "credit" },
];

const paymentMethodsAllTypes: TransactionFormPaymentMethod[] = [
  { id: "pm-debit", label: "pm.debit", type: "debit" },
  { id: "pm-credit", label: "pm.credit", type: "credit" },
  { id: "pm-boleto", label: "pm.boleto", type: "boleto" },
  { id: "pm-storeboleto", label: "pm.storeBoleto", type: "other" },
];

type FormProps = React.ComponentProps<typeof TransactionForm>;

function baseProps(overrides: Partial<FormProps> = {}): FormProps {
  return {
    categories,
    paymentMethods,
    onSubmit: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function fillRequiredFields(overrides?: {
  description?: string;
  amount?: string;
}) {
  fireEvent.change(screen.getByPlaceholderText("e.g. Groceries"), {
    target: { value: overrides?.description ?? "Groceries" },
  });
  fireEvent.change(screen.getByPlaceholderText("0,00"), {
    target: { value: overrides?.amount ?? "10000" },
  });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /Save/ }));
}

beforeEach(() => {
  pushMock.mockClear();
  refreshMock.mockClear();
});

describe("TransactionForm rendering", () => {
  it("renders expense category chips (excluding income/savings) and both payment methods by default", () => {
    render(<TransactionForm {...baseProps()} />);

    expect(screen.getByText("Rent")).toBeInTheDocument();
    expect(screen.getByText("Entertainment")).toBeInTheDocument();
    expect(screen.queryByText("Investments")).not.toBeInTheDocument();
    expect(screen.queryByText("Receipts")).not.toBeInTheDocument();

    expect(screen.getByText("Debit Card")).toBeInTheDocument();
    expect(screen.getByText("Credit Card")).toBeInTheDocument();
    expect(screen.getByText("Add category")).toBeInTheDocument();
    expect(screen.getByText("Add payment method")).toBeInTheDocument();
  });

  it("keeps the original field order: category, description, payment method, date, installments", () => {
    render(<TransactionForm {...baseProps()} />);

    const ordered = [
      screen.getByText("Category"),
      screen.getByPlaceholderText("e.g. Groceries"),
      screen.getByText("Payment method"),
      screen.getByText("Date"),
      screen.getByText("Number of installments"),
    ];
    ordered.slice(1).forEach((el, i) => {
      expect(
        ordered[i].compareDocumentPosition(el) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
  });
});

describe("TransactionForm type tabs", () => {
  it("shows the synthetic income chip only, and the savings chip when switching to saving", () => {
    render(<TransactionForm {...baseProps()} />);

    fireEvent.click(screen.getByText("Income"));
    expect(screen.getByText("Receipts")).toBeInTheDocument();
    expect(screen.queryByText("Rent")).not.toBeInTheDocument();
    expect(screen.queryByText("Entertainment")).not.toBeInTheDocument();
    expect(screen.queryByText("Investments")).not.toBeInTheDocument();
    expect(screen.queryByText("Add category")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Saving"));
    expect(screen.getByText("Investments")).toBeInTheDocument();
    expect(screen.queryByText("Rent")).not.toBeInTheDocument();
    expect(screen.queryByText("Receipts")).not.toBeInTheDocument();
    expect(screen.queryByText("Add category")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Expense"));
    expect(screen.getByText("Rent")).toBeInTheDocument();
    expect(screen.getByText("Entertainment")).toBeInTheDocument();
    expect(screen.getByText("Add category")).toBeInTheDocument();
  });

  it("falls back to all expense categories for saving type when there are no savings categories", () => {
    render(
      <TransactionForm {...baseProps({ categories: categoriesNoSavings })} />,
    );

    fireEvent.click(screen.getByText("Saving"));
    expect(screen.getByText("Rent")).toBeInTheDocument();
    expect(screen.getByText("Entertainment")).toBeInTheDocument();
  });

  it("selecting a category chip marks it selected", () => {
    render(<TransactionForm {...baseProps()} />);

    fireEvent.click(screen.getByText("Entertainment"));
    expect(screen.getByText("Entertainment").closest("button")).toHaveClass(
      "bg-warning-bg",
    );
  });

  it("falls back to the default chip style for a category whose group is unrecognized", () => {
    const categoriesWithUnknownGroup: TransactionFormCategory[] = [
      ...categories,
      {
        group: "other" as TransactionFormCategory["group"],
        id: "cat-other",
        icon: "❓",
        label: "data.category.other-thing",
        monthlyLimit: 0,
      },
    ];

    render(
      <TransactionForm
        {...baseProps({ categories: categoriesWithUnknownGroup })}
      />,
    );

    fireEvent.click(screen.getByText("data.category.other-thing"));
    expect(
      screen.getByText("data.category.other-thing").closest("button"),
    ).toHaveClass("border-foreground/30");
  });

  it("keeps a still-valid savings category on a categories prop change, and falls back once it becomes invalid while on saving type", () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <TransactionForm {...baseProps({ onSubmit })} />,
    );

    fireEvent.click(screen.getByText("Saving"));
    expect(screen.getByText("Investments").closest("button")).toHaveClass(
      "border-green-500/40",
    );

    // New (but equivalent) categories reference forces the sync effect to
    // re-run while still on "saving" and the selected category is still
    // valid -> exercises the "keep current category" branch.
    rerender(
      <TransactionForm
        {...baseProps({ onSubmit, categories: [...categories] })}
      />,
    );
    expect(screen.getByText("Investments").closest("button")).toHaveClass(
      "border-green-500/40",
    );

    // Now the savings category disappears entirely while still on "saving"
    // -> exercises the fallback branch, resetting to the first expense
    // category.
    rerender(
      <TransactionForm
        {...baseProps({ onSubmit, categories: categoriesNoSavings })}
      />,
    );
    expect(screen.getByText("Rent").closest("button")).toHaveClass(
      "border-blue-500/40",
    );

    fillRequiredFields();
    submit();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ category: "cat-needs" }),
    );
  });

  it("re-runs the sync effect while on income (keeps the income category) when categories/paymentMethods change reference", () => {
    const { rerender } = render(<TransactionForm {...baseProps()} />);

    fireEvent.click(screen.getByText("Income"));
    expect(screen.getByText("Receipts")).toBeInTheDocument();

    // A new categories/paymentMethods reference forces the sync effect to
    // re-run while still on "income" -> exercises the income branch inside
    // the effect (as opposed to the tab-click handler, which sets it directly).
    rerender(
      <TransactionForm
        {...baseProps({
          categories: [...categories],
          paymentMethods: [...paymentMethods],
        })}
      />,
    );
    expect(screen.getByText("Receipts")).toBeInTheDocument();
  });

  it("falls back to the default expense category when switching from income straight back to expense", () => {
    render(<TransactionForm {...baseProps()} />);

    fireEvent.click(screen.getByText("Income"));
    fireEvent.click(screen.getByText("Expense"));

    expect(screen.getByText("Rent").closest("button")).toHaveClass(
      "border-blue-500/40",
    );
  });
});

describe("empty categories/payment methods edge case", () => {
  it("falls back to 'none' defaults everywhere and still submits successfully", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { toast } = await import("sonner");
    render(
      <TransactionForm
        {...baseProps({ onSubmit, categories: [], paymentMethods: [] })}
      />,
    );

    fillRequiredFields();
    submit();

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ category: "none", paymentMethod: "none" }),
    );
    expect(toast.success).toHaveBeenCalled();
  });
});

describe("handlePaymentMethodChange defensive fallback", () => {
  it("falls back gracefully when the clicked payment method id is no longer present in the current list", () => {
    const mutablePaymentMethods: TransactionFormPaymentMethod[] = [
      { id: "pm-debit", label: "pm.debit", type: "debit" },
      { id: "pm-credit", label: "pm.credit", type: "credit" },
    ];
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: mutablePaymentMethods })}
      />,
    );

    const creditButton = screen.getByText("Credit Card").closest("button")!;

    // Mutate the very same array reference in place (simulating the payment
    // method having disappeared between render and click) so the component's
    // closure over `paymentMethods` no longer contains the clicked entry —
    // exercises handlePaymentMethodChange's "not found" fallback branch.
    mutablePaymentMethods.length = 1;

    fireEvent.click(creditButton);

    expect(screen.getByLabelText("Number of installments")).toBeDisabled();
  });
});

describe("installment eligibility across payment method types", () => {
  const installmentInput = () =>
    screen.getByLabelText("Number of installments") as HTMLInputElement;

  it("enables the installment input for credit/boleto/label-contains-boleto methods and disables it for debit, resetting the count on non-installment methods", () => {
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: paymentMethodsAllTypes })}
      />,
    );

    // Default payment method is debit -> input stays visible but disabled, with the reason.
    expect(installmentInput()).toBeDisabled();
    expect(
      screen.getByText("transaction.installmentUnavailable"),
    ).toBeInTheDocument();

    // Switch to credit -> input is enabled (type === "credit" branch).
    fireEvent.click(screen.getByText("Credit Card"));
    expect(installmentInput()).toBeEnabled();
    expect(
      screen.queryByText("transaction.installmentUnavailable"),
    ).not.toBeInTheDocument();
    expect(installmentInput().value).toBe("1");

    // Bump installment count to 3 while on the credit method.
    fireEvent.change(installmentInput(), { target: { value: "3" } });
    expect(installmentInput().value).toBe("3");

    // Re-selecting an installment-capable method preserves the count.
    fireEvent.click(screen.getByText("Boleto"));
    expect(installmentInput().value).toBe("3");

    // Label-contains-"boleto" branch: type is "other" but label includes "boleto".
    fireEvent.click(screen.getByText("Store Boleto Plan"));
    expect(installmentInput().value).toBe("3");

    // Switching to a non-installment method disables the input and resets the count.
    fireEvent.click(screen.getByText("Debit Card"));
    expect(installmentInput()).toBeDisabled();
    expect(installmentInput().value).toBe("1");

    // Switching back to credit confirms the count was reset to 1 (lump sum).
    fireEvent.click(screen.getByText("Credit Card"));
    expect(installmentInput().value).toBe("1");
  });

  it("hides the installment input outside of expense type even with a credit payment method", () => {
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: paymentMethodsAllTypes })}
      />,
    );

    fireEvent.click(screen.getByText("Credit Card"));
    expect(screen.getByLabelText("Number of installments")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Saving"));
    expect(
      screen.queryByLabelText("Number of installments"),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["accepts a value above the old 24-installment ceiling", "36", "36"],
    ["clamps a value above the 120-installment cap down to 120", "121", "120"],
    ["clamps a larger value down to 120", "150", "120"],
    ["clamps zero up to 1", "0", "1"],
  ])("%s (%s -> %s)", (_name, typed, shown) => {
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: paymentMethodsAllTypes })}
      />,
    );
    fireEvent.click(screen.getByText("Credit Card"));

    fireEvent.change(installmentInput(), { target: { value: typed } });
    expect(installmentInput().value).toBe(shown);
  });

  it("lets the user clear the field (placeholder 1) and replace it with a new count", () => {
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: paymentMethodsAllTypes })}
      />,
    );
    fireEvent.click(screen.getByText("Credit Card"));

    fireEvent.change(installmentInput(), { target: { value: "3" } });
    fireEvent.change(installmentInput(), { target: { value: "" } });
    expect(installmentInput().value).toBe("");
    expect(installmentInput().placeholder).toBe("1");

    fireEvent.change(installmentInput(), { target: { value: "12" } });
    expect(installmentInput().value).toBe("12");
  });

  it("rejects decimal, negative, exponent and non-numeric input, keeping the previous value", () => {
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: paymentMethodsAllTypes })}
      />,
    );
    fireEvent.click(screen.getByText("Credit Card"));
    fireEvent.change(installmentInput(), { target: { value: "6" } });

    for (const value of ["2.5", "-5", "1e3", "abc"]) {
      fireEvent.change(installmentInput(), { target: { value } });
      expect(installmentInput().value).toBe("6");
    }
  });

  it("describes the 1-120 range to assistive tech and caps the input width", () => {
    render(
      <TransactionForm
        {...baseProps({ paymentMethods: paymentMethodsAllTypes })}
      />,
    );
    fireEvent.click(screen.getByText("Credit Card"));

    expect(installmentInput()).toHaveAccessibleDescription(/1 to 120/);
    expect(installmentInput().maxLength).toBe(3);
    expect(installmentInput().className).toContain("max-w-[9rem]");
  });

  it("submits 1 when the field is left empty", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <TransactionForm
        {...baseProps({ onSubmit, paymentMethods: paymentMethodsAllTypes })}
      />,
    );
    fireEvent.click(screen.getByText("Credit Card"));
    fireEvent.change(installmentInput(), { target: { value: "3" } });
    fireEvent.change(installmentInput(), { target: { value: "" } });
    fillRequiredFields();
    submit();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].installmentCount).toBe(1);
  });
});

describe("date field", () => {
  it("defaults to today's date, round-trips a valid typed date, and clears back to today on an invalid date", () => {
    const today = new Date();
    const todayInputValue = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    render(<TransactionForm {...baseProps()} />);

    const dateInput = screen.getByLabelText("Date") as HTMLInputElement;
    expect(dateInput.value).toBe(todayInputValue);

    fireEvent.change(dateInput, { target: { value: "2026-01-15" } });
    expect(dateInput.value).toBe("2026-01-15");

    fireEvent.change(dateInput, { target: { value: "2026-13-45" } });
    expect(dateInput.value).toBe(todayInputValue);
  });
});

describe("validation", () => {
  it("blocks submit and shows inline errors for empty description and zero amount", () => {
    const onSubmit = vi.fn();
    render(<TransactionForm {...baseProps({ onSubmit })} />);

    submit();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByText("Required").length).toBeGreaterThanOrEqual(2);
  });

  it("shows a payment method error when the resolved payment method id is empty", () => {
    const onSubmit = vi.fn();
    render(
      <TransactionForm
        {...baseProps({
          onSubmit,
          paymentMethods: [{ id: "", label: "pm.debit", type: "debit" }],
        })}
      />,
    );

    fillRequiredFields();
    submit();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByText("Required").length).toBeGreaterThanOrEqual(1);
  });

  it("shows a date error when the date field is cleared to an invalid value", () => {
    const onSubmit = vi.fn();
    render(<TransactionForm {...baseProps({ onSubmit })} />);

    fillRequiredFields();
    fireEvent.change(screen.getByLabelText("Date"), {
      target: { value: "2026-13-45" },
    });
    submit();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByText("Required").length).toBeGreaterThanOrEqual(1);
  });
});

describe("successful submission", () => {
  it("submits the expected payload, shows a success toast, resets the form, and refreshes the router", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { toast } = await import("sonner");
    render(<TransactionForm {...baseProps({ onSubmit })} />);

    fillRequiredFields({ description: "Groceries" });
    fireEvent.change(screen.getByPlaceholderText("Add a note"), {
      target: { value: "weekly run" },
    });

    submit();

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      type: "expense",
      date: expect.any(String),
      amount: 100,
      category: "cat-needs",
      paymentMethod: "pm-debit",
      installmentCount: 1,
      description: "Groceries",
      notes: "weekly run",
    } satisfies TransactionFormData);

    expect(toast.success).toHaveBeenCalledWith("Transaction saved");
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));

    await vi.waitFor(() => {
      expect(
        (screen.getByPlaceholderText("e.g. Groceries") as HTMLInputElement)
          .value,
      ).toBe("");
    });
    expect(
      (screen.getByPlaceholderText("0,00") as HTMLInputElement).value,
    ).toBe("");
  });
});

describe("failed submission", () => {
  it("logs the error, shows an error toast, and resets the loading state", async () => {
    const error = new Error("network down");
    const onSubmit = vi.fn().mockRejectedValue(error);
    const { toast } = await import("sonner");
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    render(<TransactionForm {...baseProps({ onSubmit })} />);
    fillRequiredFields();
    submit();

    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Error submitting transaction:",
        error,
      );
    });
    expect(toast.error).toHaveBeenCalledWith("Could not save transaction");

    await vi.waitFor(() => {
      const button = screen.getByRole("button", { name: "Save" });
      expect(button).not.toBeDisabled();
    });

    consoleErrorSpy.mockRestore();
  });
});

describe("add category / add payment method chips", () => {
  it("opens the NewCategoryDialog and NewPaymentMethodDialog when create actions are provided", async () => {
    render(
      <TransactionForm
        {...baseProps({
          createCategoryAction: vi.fn().mockResolvedValue(undefined),
          createPaymentMethodAction: vi.fn().mockResolvedValue(undefined),
        })}
      />,
    );

    fireEvent.click(screen.getByText("Add category"));
    expect(await screen.findByText("New category")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Add payment method"));
    expect(await screen.findByText("New payment method")).toBeInTheDocument();
  });

  it("closes the new-payment-method dialog after a payment method is successfully created", async () => {
    const createPaymentMethodAction = vi.fn().mockResolvedValue(undefined);
    render(<TransactionForm {...baseProps({ createPaymentMethodAction })} />);

    fireEvent.click(screen.getByText("Add payment method"));
    await screen.findByText("New payment method");

    fireEvent.change(
      screen.getByPlaceholderText("paymentMethod.namePlaceholder"),
      {
        target: { value: "Cash Wallet" },
      },
    );
    fireEvent.click(screen.getByText("paymentMethod.create"));

    await vi.waitFor(() => {
      expect(createPaymentMethodAction).toHaveBeenCalled();
    });
    await vi.waitFor(() => {
      expect(screen.queryByText("New payment method")).not.toBeInTheDocument();
    });
  });

  it("pushes to /categories and /payments (preserving the month) when create actions are not provided", () => {
    render(<TransactionForm {...baseProps()} />);

    fireEvent.click(screen.getByText("Add category"));
    expect(pushMock).toHaveBeenCalledWith("/categories?month=2026-07");

    fireEvent.click(screen.getByText("Add payment method"));
    expect(pushMock).toHaveBeenCalledWith("/payments?month=2026-07");
  });
});

describe("advanced options", () => {
  it("is hidden by default and does not change the plain payload", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<TransactionForm {...baseProps({ onSubmit })} />);
    expect(screen.queryByText("transaction.advanced.payWith")).toBeNull();
    fillRequiredFields();
    submit();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("financing");
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("savingsFundedAmount");
  });

  it("submits a savings-funded expense", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<TransactionForm {...baseProps({ onSubmit })} />);
    fillRequiredFields();
    await userEvent.click(
      screen.getByRole("switch", { name: "transaction.advanced.toggle" }),
    );
    await userEvent.click(
      screen.getByRole("radio", {
        name: "transaction.advanced.fundingSavings",
      }),
    );
    submit();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      amount: 100,
      savingsFundedAmount: 100,
    });
  });

  it("enables the installment count on a debit method when interest is on, and submits financing", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<TransactionForm {...baseProps({ onSubmit })} />);
    fillRequiredFields();
    expect(screen.getByLabelText("Number of installments")).toBeDisabled();
    await userEvent.click(
      screen.getByRole("switch", { name: "transaction.advanced.toggle" }),
    );
    await userEvent.click(
      screen.getByRole("switch", {
        name: "transaction.advanced.interestToggle",
      }),
    );
    expect(screen.getByLabelText("Number of installments")).toBeEnabled();
    fireEvent.change(screen.getByLabelText("transaction.advanced.rate"), {
      target: { value: "2" },
    });
    submit();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].financing).toMatchObject({
      rate: 2,
      rateInputMode: "rate",
    });
  });

  it("submits a single installment on a debit method once interest is turned off again", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<TransactionForm {...baseProps({ onSubmit })} />);
    fillRequiredFields();
    await user.click(
      screen.getByRole("switch", { name: "transaction.advanced.toggle" }),
    );
    const interestToggle = screen.getByRole("switch", {
      name: "transaction.advanced.interestToggle",
    });
    await user.click(interestToggle);
    fireEvent.change(screen.getByLabelText("Number of installments"), {
      target: { value: "3" },
    });
    await user.click(interestToggle);
    expect(screen.getByLabelText("Number of installments")).toBeDisabled();
    expect(
      (screen.getByLabelText("Number of installments") as HTMLInputElement)
        .value,
    ).toBe("1");
    submit();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ installmentCount: 1 });
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("financing");
  });
});
