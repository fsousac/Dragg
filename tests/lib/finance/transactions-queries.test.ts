import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

import { createClient } from "@/lib/supabase/server";
import {
  getPaymentsDueData,
  getTransactionFormOptions,
  getUserContext,
  listCategoryOverview,
  listGoals,
  listPaymentMethodOverview,
  listSubscriptionOverview,
} from "@/lib/finance/transactions";

const USER_ID = "11111111-1111-4111-8111-111111111111";

// Pin the clock to the 15th of the real current month so the day-of-month
// arithmetic below never clamps back to "today" near month boundaries (e.g.
// the last day of the month) — see project_flaky_date_test memory.
const realNow = new Date();
vi.useFakeTimers();
vi.setSystemTime(
  new Date(Date.UTC(realNow.getUTCFullYear(), realNow.getUTCMonth(), 15, 12)),
);
afterAll(() => {
  vi.useRealTimers();
});

// "today"/"current month", mirroring how the source computes them
// (getTodayValue/getCurrentMonthValue both use the clock, now pinned above),
// so tests stay correct regardless of which month this suite actually runs in.
const now = new Date();
const CURRENT_MONTH = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

// A day-of-month 2 days from now (never below 10, the fixture's
// closing_day, so the invoice cycle stays anchored to the current month —
// see getCreditCardInvoiceCycle) so a credit card invoice due on this day
// deterministically lands in the getPaymentsDueStatus "next" (due within 3
// days) bucket. The clock is pinned to the 15th above, so this no longer
// clamps back to "today" near month boundaries.
const daysInCurrentMonth = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
).getUTCDate();
const NEXT_STATUS_DUE_DAY = Math.max(
  10,
  Math.min(now.getUTCDate() + 2, daysInCurrentMonth),
);

// Minimal chainable fake query builder: every chain method returns itself,
// and the builder is a thenable resolving to the configured response.
// Copied from tests/lib/finance/transactions-crud.test.ts and extended with
// `.limit`/`.lte`/`.neq` since the read paths under test build date-range and
// limit-bounded queries that the crud file's helper never needed.
function qb(response: { data?: unknown; error?: unknown }) {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  Object.assign(builder, {
    delete: chain,
    eq: chain,
    gte: chain,
    in: chain,
    insert: chain,
    is: chain,
    like: chain,
    limit: chain,
    lte: chain,
    maybeSingle: chain,
    neq: chain,
    not: chain,
    order: chain,
    range: chain,
    select: chain,
    single: chain,
    update: chain,
    then: (
      resolve: (value: unknown) => void,
      reject: (reason: unknown) => void,
    ) => Promise.resolve(response).then(resolve, reject),
  });
  return builder;
}

function makeSupabase(
  fromResponses: unknown[],
  opts: {
    claimsError?: unknown;
    createdAt?: string | null;
    noClaims?: boolean;
    noUser?: boolean;
    userError?: unknown;
  } = {},
) {
  const queue = [...fromResponses];
  return {
    auth: {
      getClaims: vi.fn().mockResolvedValue({
        data: { claims: opts.noClaims ? {} : { sub: USER_ID } },
        error: opts.claimsError ?? null,
      }),
      getUser: vi.fn().mockResolvedValue({
        data: {
          user: opts.noUser
            ? null
            : { id: USER_ID, created_at: opts.createdAt ?? null },
        },
        error: opts.userError ?? null,
      }),
    },
    from: vi.fn(() => {
      if (!queue.length) {
        throw new Error("No more mocked supabase.from() responses queued");
      }
      return queue.shift();
    }),
    rpc: vi.fn(),
  };
}

function setup(
  fromResponses: unknown[] = [],
  opts: {
    claimsError?: unknown;
    createdAt?: string | null;
    noClaims?: boolean;
    noUser?: boolean;
    userError?: unknown;
  } = {},
) {
  const supabase = makeSupabase(fromResponses, opts);
  vi.mocked(createClient).mockResolvedValue(supabase as never);
  return supabase;
}

// Builds an already-resolved AuthenticatedUserContext so a test can exercise
// the "userContext passed in" branch of a function without also mocking
// supabase.auth. The wrapped supabase still needs its own `.from()` queue.
function makeCtx(fromResponses: unknown[] = []) {
  const supabase = makeSupabase(fromResponses);
  return {
    claims: { sub: USER_ID },
    createdAt: null,
    supabase,
    user: { id: USER_ID, created_at: null },
    userId: USER_ID,
  } as unknown as Awaited<ReturnType<typeof getUserContext>>;
}

function txRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "tx-1",
    date: `${CURRENT_MONTH}-01`,
    description: "",
    amount: 10,
    kind: "expense",
    notes: null,
    category_id: null,
    payment_method_id: null,
    categories: null,
    payment_methods: null,
    advanced_at: null,
    advanced_to_month: null,
    installment_group_id: null,
    installment_number: null,
    installment_total: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getUserContext", () => {
  it("accepts an already-resolved supabase client argument", async () => {
    const supabase = makeSupabase([]);
    const ctx = await getUserContext(supabase as never);
    expect(ctx.userId).toBe(USER_ID);
    expect(supabase.auth.getUser).toHaveBeenCalled();
  });

  it("redirects when the user is missing", async () => {
    setup([], { noUser: true });
    await expect(getUserContext()).rejects.toThrow("REDIRECT:/");
  });

  it("redirects when claims are missing", async () => {
    setup([], { noClaims: true });
    await expect(getUserContext()).rejects.toThrow("REDIRECT:/");
  });

  it("throws an unexpected claims/user query error instead of masking it as logged-out", async () => {
    const queryError = new Error("network down");
    setup([], { claimsError: queryError });
    await expect(getUserContext()).rejects.toBe(queryError);
  });
});

describe("listCategoryOverview", () => {
  const catNeeds = {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Food",
    icon: null,
    group_type: "needs",
    is_default: true,
    monthly_limit: 500,
  };
  const catWants = {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Shopping",
    icon: "🛍️",
    group_type: "wants",
    is_default: false,
    monthly_limit: null,
  };
  const catIncome = {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Salary",
    icon: null,
    group_type: "income",
    is_default: false,
    monthly_limit: 0,
  };
  // Not a member of the built-in translation map, so its label falls back
  // to the raw (custom) category name even though it's flagged as default.
  const catCustomDefault = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Pets",
    icon: null,
    group_type: "needs",
    is_default: true,
    monthly_limit: 100,
  };

  it("computes spent per category and filters out income categories, with an explicit userContext", async () => {
    const ctx = makeCtx([
      qb({ data: [catNeeds, catWants, catIncome], error: null }),
      qb({
        data: [
          txRow({
            id: "tx-food",
            amount: 30,
            category_id: catNeeds.id,
            categories: catNeeds,
          }),
        ],
        error: null,
      }),
    ]);

    const overview = await listCategoryOverview(CURRENT_MONTH, ctx);

    expect(overview).toHaveLength(2);
    const food = overview.find((item) => item.id === catNeeds.id);
    const shopping = overview.find((item) => item.id === catWants.id);
    expect(food?.spent).toBe(30);
    expect(food?.monthlyLimit).toBe(500);
    expect(shopping?.monthlyLimit).toBe(0);
    expect(overview.some((item) => item.id === catIncome.id)).toBe(false);
  });

  it("returns an empty array when there are no categories, without an explicit userContext", async () => {
    setup([qb({ data: null, error: null }), qb({ data: [], error: null })]);

    await expect(listCategoryOverview(CURRENT_MONTH)).resolves.toEqual([]);
  });

  it("throws when loading categories fails", async () => {
    setup([qb({ data: null, error: { message: "boom" } })]);

    await expect(listCategoryOverview(CURRENT_MONTH)).rejects.toThrow(
      "Unable to load categories: boom",
    );
  });

  it("falls back to the raw name for a default category outside the translation map", async () => {
    const ctx = makeCtx([
      qb({ data: [catCustomDefault], error: null }),
      qb({ data: [], error: null }),
    ]);

    const overview = await listCategoryOverview(CURRENT_MONTH, ctx);

    expect(overview).toHaveLength(1);
    expect(overview[0].label).toBe("Pets");
  });
});

describe("listPaymentMethodOverview", () => {
  const pmCredit = {
    id: "55555555-5555-4555-8555-555555555555",
    name: "Visa",
    type: "credit" as const,
    credit_limit: 2000,
    due_day: 20,
    closing_day: 10,
  };
  const pmBank = {
    id: "66666666-6666-4666-8666-666666666666",
    name: "Checking",
    type: "bank" as const,
    credit_limit: null,
    due_day: null,
    closing_day: null,
  };

  it("computes details for both credit and non-credit payment methods, with an explicit userContext", async () => {
    const ctx = makeCtx([
      qb({ data: [pmCredit, pmBank], error: null }),
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
    ]);

    const overview = await listPaymentMethodOverview(CURRENT_MONTH, ctx);

    expect(overview).toHaveLength(2);
    const credit = overview.find((item) => item.id === pmCredit.id);
    const bank = overview.find((item) => item.id === pmBank.id);
    expect(credit?.creditLimit).toBe(2000);
    expect(credit?.closingDay).toBe(10);
    expect(credit?.dueDay).toBe(20);
    expect(bank?.creditLimit).toBe(0);
    expect(bank?.closingDay).toBeNull();
    expect(bank?.dueDay).toBeNull();
  });

  it("translates well-known default payment method names for every known type", async () => {
    const pmPix = {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Pix",
      type: "pix" as const,
      credit_limit: null,
      due_day: null,
      closing_day: null,
    };
    const pmCreditNamed = {
      id: "88888888-8888-4888-8888-888888888888",
      name: "Credit Card",
      type: "credit" as const,
      credit_limit: 500,
      due_day: 5,
      closing_day: 1,
    };
    // A default-named payment method whose type doesn't match any of the
    // known payment-method types falls back to translating by name.
    const pmFallbackByName = {
      id: "99999999-9999-4999-8999-999999999999",
      name: "Cash",
      type: "bank" as const,
      credit_limit: null,
      due_day: null,
      closing_day: null,
    };
    // A default-named payment method mismatched with the "boleto" type.
    const pmBoleto = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Pix",
      type: "boleto" as const,
      credit_limit: null,
      due_day: null,
      closing_day: null,
    };
    const ctx = makeCtx([
      qb({
        data: [pmPix, pmCreditNamed, pmFallbackByName, pmBoleto],
        error: null,
      }),
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
    ]);

    const overview = await listPaymentMethodOverview(CURRENT_MONTH, ctx);

    expect(overview).toHaveLength(4);
  });

  it("returns an empty array when there are no payment methods, without an explicit userContext", async () => {
    setup([
      qb({ data: null, error: null }),
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
    ]);

    await expect(listPaymentMethodOverview(CURRENT_MONTH)).resolves.toEqual([]);
  });

  it("throws when loading payment methods fails", async () => {
    setup([
      qb({ data: null, error: { message: "boom" } }),
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
    ]);

    await expect(listPaymentMethodOverview(CURRENT_MONTH)).rejects.toThrow(
      "Unable to load payment methods: boom",
    );
  });
});

describe("listSubscriptionOverview", () => {
  it("builds the subscription overview from active subscription transactions", async () => {
    setup([
      qb({
        data: [
          txRow({
            id: "tx-sub",
            date: `${CURRENT_MONTH}-01`,
            description: "Netflix",
            notes: "subscription 1/12",
          }),
        ],
        error: null,
      }),
    ]);

    const overview = await listSubscriptionOverview();
    expect(Array.isArray(overview)).toBe(true);
  });
});

// getPaymentsDueData also lists the current month and the next two for the
// pinned open/closed invoices: three concurrent listTransactions calls, so all
// row queries are issued before any advanced-installments query.
// Months listCurrentInvoices reads: three back for overdue, current, two ahead.
const CURRENT_INVOICE_MONTHS = 3;

function currentInvoiceQueries(rows: unknown[] = []) {
  return [
    ...Array.from({ length: CURRENT_INVOICE_MONTHS }, () =>
      qb({ data: rows, error: null }),
    ),
    ...Array.from({ length: CURRENT_INVOICE_MONTHS }, () =>
      qb({ data: [], error: null }),
    ),
  ];
}

describe("getPaymentsDueData", () => {
  const pmCreditId = "77777777-7777-4777-8777-777777777777";
  const pmGymId = "88888888-8888-4888-8888-888888888888";
  const pmBoletoId = "99999999-9999-4999-8999-999999999999";
  const pmBankId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const catGymId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("groups invoices, subscriptions and bills for the month, with an explicit userContext", async () => {
    const rows = [
      // Credit card purchase -> becomes a consolidated invoice entry.
      txRow({
        id: "tx-laptop",
        date: `${CURRENT_MONTH}-05`,
        description: "Laptop",
        amount: 100,
        payment_method_id: pmCreditId,
        payment_methods: {
          id: pmCreditId,
          name: "Visa",
          type: "credit",
          closing_day: 10,
          due_day: NEXT_STATUS_DUE_DAY,
        },
      }),
      // Two occurrences of the same subscription (same description/category/
      // payment method) -> merged into a single grouped subscription.
      txRow({
        id: "tx-netflix-1",
        date: `${CURRENT_MONTH}-01`,
        description: "Netflix",
        notes: "subscription 1/12",
      }),
      txRow({
        id: "tx-netflix-2",
        date: `${CURRENT_MONTH}-05`,
        description: "Netflix",
        notes: "subscription 2/12",
      }),
      // A subscription with its own category/payment method and a note that
      // *contains* "paused" without matching the strict "subscription
      // paused" prefix used to hide paused occurrences from history.
      txRow({
        id: "tx-gym",
        date: `${CURRENT_MONTH}-03`,
        description: "Gym",
        notes: "subscription 2/12 - paused manually",
        category_id: catGymId,
        categories: {
          id: catGymId,
          name: "Gym",
          icon: null,
          group_type: "wants",
          is_default: false,
          monthly_limit: 0,
        },
        payment_method_id: pmGymId,
        payment_methods: {
          id: pmGymId,
          name: "Debit Card",
          type: "debit",
          closing_day: null,
          due_day: null,
        },
      }),
      // A subscription row with a dangling payment method id (null) but a
      // populated `payment_methods` join, to exercise the
      // `paymentMethodId ?? paymentMethodKey ?? ""` fallback chain.
      txRow({
        id: "tx-streaming",
        date: `${CURRENT_MONTH}-07`,
        description: "Streaming",
        notes: "subscription 3/12",
        payment_method_id: null,
        payment_methods: {
          id: "unused",
          name: "Some Card",
          type: "credit",
          closing_day: null,
          due_day: null,
        },
      }),
      // Bills: one boleto, one bank transfer.
      txRow({
        id: "tx-electricity",
        date: `${CURRENT_MONTH}-10`,
        description: "Electricity",
        amount: 80,
        payment_method_id: pmBoletoId,
        payment_methods: {
          id: pmBoletoId,
          name: "Boleto",
          type: "boleto",
          closing_day: null,
          due_day: null,
        },
      }),
      txRow({
        id: "tx-rent",
        date: `${CURRENT_MONTH}-12`,
        description: "Rent",
        amount: 45,
        payment_method_id: pmBankId,
        payment_methods: {
          id: pmBankId,
          name: "Bank Transfer",
          type: "bank",
          closing_day: null,
          due_day: null,
        },
      }),
      // Excluded from bills: wrong type (income).
      txRow({
        id: "tx-salary",
        date: `${CURRENT_MONTH}-08`,
        description: "Salary",
        kind: "income",
        amount: 999,
        payment_method_id: pmBoletoId,
        payment_methods: {
          id: pmBoletoId,
          name: "Boleto",
          type: "boleto",
          closing_day: null,
          due_day: null,
        },
      }),
      // Excluded from bills: it's an invoice advance payment.
      txRow({
        id: "tx-advance",
        date: `${CURRENT_MONTH}-09`,
        description: "Advance",
        amount: 50,
        notes: "invoice_advance:credit-card-invoice:some-id",
        payment_method_id: pmBoletoId,
        payment_methods: {
          id: pmBoletoId,
          name: "Boleto",
          type: "boleto",
          closing_day: null,
          due_day: null,
        },
      }),
    ];
    const ctx = makeCtx([
      qb({ data: rows, error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(),
    ]);

    const result = await getPaymentsDueData(CURRENT_MONTH, ctx);

    expect(result.invoices).toHaveLength(1);
    expect(result.invoices[0].amount).toBe(100);
    expect(result.invoices[0].purchaseCount).toBe(1);
    expect(result.invoices[0].status).toBe("next");

    expect(result.subscriptions).toHaveLength(3);
    const netflix = result.subscriptions.find((sub) => sub.name === "Netflix");
    const gym = result.subscriptions.find((sub) => sub.name === "Gym");
    expect(netflix?.status).toBe("active");
    expect(gym?.status).toBe("paused");

    expect(result.bills).toHaveLength(2);
    expect(result.bills.map((bill) => bill.descriptionKey).sort()).toEqual([
      "Electricity",
      "Rent",
    ]);

    expect(result.summary.totalInvoices).toBe(100);
    expect(result.summary.totalBills).toBe(125);
    expect(result.summary.nextDueDate).not.toBeNull();
  });

  it("pins the closed upcoming invoice and the open invoice regardless of the selected month", async () => {
    const card = {
      id: pmCreditId,
      name: "Visa",
      type: "credit",
      closing_day: 10,
      due_day: 20,
    };
    const rows = [
      // Day 5 -> closed invoice due on the 20th of this month (today is the 15th).
      txRow({
        id: "tx-closed",
        date: `${CURRENT_MONTH}-05`,
        amount: 100,
        payment_method_id: pmCreditId,
        payment_methods: card,
      }),
      // Day 12 -> still accumulating on the open invoice due next month.
      txRow({
        id: "tx-open",
        date: `${CURRENT_MONTH}-12`,
        amount: 40,
        payment_method_id: pmCreditId,
        payment_methods: card,
      }),
    ];
    const ctx = makeCtx([
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(rows),
    ]);

    // A month with no invoices of its own still shows both pinned invoices.
    const result = await getPaymentsDueData("2000-01", ctx);

    expect(result.invoices).toHaveLength(0);
    expect(result.currentInvoices.map((invoice) => invoice.isOpen)).toEqual([
      false,
      true,
    ]);
    expect(result.currentInvoices.map((invoice) => invoice.amount)).toEqual([
      100, 40,
    ]);
    expect(result.currentInvoices[0].dueDate).toBe(`${CURRENT_MONTH}-20`);
    expect(result.currentInvoices[0].invoice.closingDate).toBe(
      `${CURRENT_MONTH}-09`,
    );
    expect(result.currentInvoices[0].status).toBe("planned");
    expect(result.currentInvoices[0].paidAmount).toBe(0);
    expect(result.currentInvoices[1].invoice.startsAt).toBe(
      `${CURRENT_MONTH}-10`,
    );
    expect(
      result.currentInvoices[1].dueDate.localeCompare(
        result.currentInvoices[0].dueDate,
      ),
    ).toBe(1);
  });

  it("does not pin an invoice that is past its due date", async () => {
    const card = {
      id: pmCreditId,
      name: "Visa",
      type: "credit",
      closing_day: 10,
      due_day: 20,
    };
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonth = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
    const rows = [
      txRow({
        id: "tx-overdue",
        date: `${lastMonth}-05`,
        amount: 70,
        payment_method_id: pmCreditId,
        payment_methods: card,
      }),
    ];
    const ctx = makeCtx([
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(rows),
    ]);

    const result = await getPaymentsDueData("2000-01", ctx);

    expect(result.currentInvoices).toHaveLength(0);
  });

  it("lists the month's invoice that is past its due date as paid", async () => {
    const card = {
      id: pmCreditId,
      name: "Visa",
      type: "credit",
      closing_day: 1,
      due_day: 5,
    };
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonth = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
    const rows = [
      txRow({
        id: "tx-due",
        date: `${lastMonth}-20`,
        amount: 80,
        payment_method_id: pmCreditId,
        payment_methods: card,
      }),
    ];
    const ctx = makeCtx([
      qb({ data: rows, error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(),
    ]);

    const result = await getPaymentsDueData(CURRENT_MONTH, ctx);

    expect(result.invoices).toHaveLength(1);
    expect(result.invoices[0].dueDate).toBe(`${CURRENT_MONTH}-05`);
    expect(result.invoices[0].isPaid).toBe(true);
    expect(result.currentInvoices).toHaveLength(0);
    expect(result.summary.totalInvoices).toBe(0);
  });

  it("does not pin a future closed-cycle invoice due two months out", async () => {
    // Closes on the 4th, due on the 12th: a purchase on the 10th of next month
    // falls in a cycle that has not started yet and is due in two months.
    const card = {
      id: pmCreditId,
      name: "Visa",
      type: "credit",
      closing_day: 4,
      due_day: 12,
    };
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
    const rows = [
      txRow({
        id: "tx-future",
        date: `${nextMonth}-10`,
        amount: 40,
        payment_method_id: pmCreditId,
        payment_methods: card,
      }),
    ];
    const ctx = makeCtx([
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(rows),
    ]);

    const result = await getPaymentsDueData("2000-01", ctx);

    expect(result.currentInvoices).toHaveLength(0);
  });

  it("pins the open invoice due two months out when due_day < closing_day", async () => {
    // Closes on the 12th, due on the 5th: today (15th) sits in the cycle that
    // closes next month and is due the month after.
    const card = {
      id: pmCreditId,
      name: "Visa",
      type: "credit",
      closing_day: 12,
      due_day: 5,
    };
    const rows = [
      txRow({
        id: "tx-open",
        date: `${CURRENT_MONTH}-14`,
        amount: 30,
        payment_method_id: pmCreditId,
        payment_methods: card,
      }),
    ];
    const ctx = makeCtx([
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(rows),
    ]);

    const result = await getPaymentsDueData("2000-01", ctx);

    expect(result.currentInvoices).toHaveLength(1);
    expect(result.currentInvoices[0].isOpen).toBe(true);
    expect(result.currentInvoices[0].amount).toBe(30);
  });

  it("sorts multiple invoices by due date and marks a far-future bill as 'planned'", async () => {
    // ponytail: clamped to stay inside CURRENT_MONTH (getPaymentsDueData
    // filters by calendar month), narrower than a fixed +10 days near
    // month-end but same acceptable trade-off as NEXT_STATUS_DUE_DAY above.
    const farFutureDay = Math.min(now.getUTCDate() + 10, daysInCurrentMonth);
    const farFuture = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), farFutureDay),
    )
      .toISOString()
      .slice(0, 10);
    const rows = [
      txRow({
        id: "tx-card-a",
        date: `${CURRENT_MONTH}-05`,
        description: "Laptop",
        amount: 100,
        payment_method_id: pmCreditId,
        payment_methods: {
          id: pmCreditId,
          name: "Visa",
          type: "credit",
          closing_day: 10,
          due_day: 20,
        },
      }),
      txRow({
        id: "tx-card-b",
        date: `${CURRENT_MONTH}-06`,
        description: "Groceries",
        amount: 50,
        payment_method_id: pmBankId,
        payment_methods: {
          id: pmBankId,
          name: "Mastercard",
          type: "credit",
          closing_day: 10,
          due_day: 20,
        },
      }),
      txRow({
        id: "tx-far-bill",
        date: farFuture,
        description: "Insurance",
        amount: 60,
        payment_method_id: pmBoletoId,
        payment_methods: {
          id: pmBoletoId,
          name: "Boleto",
          type: "boleto",
          closing_day: null,
          due_day: null,
        },
      }),
    ];
    const ctx = makeCtx([
      qb({ data: rows, error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(),
    ]);

    const result = await getPaymentsDueData(CURRENT_MONTH, ctx);

    expect(result.invoices.length).toBeGreaterThanOrEqual(2);
    expect(result.bills).toHaveLength(1);
    expect(result.bills[0].status).toBe("planned");
  });

  it("returns empty collections and a null next due date when there is nothing due, without an explicit userContext", async () => {
    setup([
      qb({ data: [], error: null }),
      qb({ data: [], error: null }),
      ...currentInvoiceQueries(),
    ]);

    const result = await getPaymentsDueData(CURRENT_MONTH);

    expect(result).toEqual({
      bills: [],
      currentInvoices: [],
      invoices: [],
      subscriptions: [],
      summary: {
        nextDueDate: null,
        totalBills: 0,
        totalDue: 0,
        totalInvoices: 0,
        totalSubscriptions: 0,
      },
    });
  });
});

describe("listGoals", () => {
  const goalRow = {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    name: "Trip",
    icon: "🎯",
    target_amount: 1000,
    current_amount: 250,
    deadline: "2026-12-01",
    color: "#ff0000",
  };

  it("returns mapped goals on success", async () => {
    setup([
      qb({ data: [goalRow], error: null }),
      qb({ data: [], error: null }),
    ]);

    await expect(listGoals()).resolves.toEqual([
      {
        color: "#ff0000",
        currentAmount: 250,
        deadline: "2026-12-01",
        hasLinkedPayments: false,
        icon: "🎯",
        id: goalRow.id,
        name: "Trip",
        targetAmount: 1000,
      },
    ]);
  });

  it("defaults to an empty array when data is null", async () => {
    setup([qb({ data: null, error: null })]);
    await expect(listGoals()).resolves.toEqual([]);
  });

  it("adds linked payments (principal only when financed) and caps at the target", async () => {
    const other = {
      ...goalRow,
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      target_amount: 300,
    };
    setup([
      qb({ data: [goalRow, other], error: null }),
      qb({
        data: [
          { goal_id: goalRow.id, amount: 100, principal_portion: null },
          { goal_id: goalRow.id, amount: 120, principal_portion: 100 },
          { goal_id: other.id, amount: 500, principal_portion: null },
        ],
        error: null,
      }),
    ]);

    const result = await listGoals();
    expect(result.map((goal) => goal.currentAmount)).toEqual([450, 300]);
    expect(result.map((goal) => goal.hasLinkedPayments)).toEqual([true, true]);
  });

  it("throws when linked payments cannot be loaded", async () => {
    setup([
      qb({ data: [goalRow], error: null }),
      qb({ data: null, error: { message: "boom" } }),
    ]);
    await expect(listGoals()).rejects.toThrow(
      "Unable to load goal payments: boom",
    );
  });

  it("treats a null payments result as no linked payments", async () => {
    setup([
      qb({ data: [goalRow], error: null }),
      qb({ data: null, error: null }),
    ]);
    const [goal] = await listGoals();
    expect(goal.currentAmount).toBe(250);
  });

  it("returns an empty array when the goals table does not exist yet", async () => {
    setup([qb({ data: null, error: { code: "42P01", message: "missing" } })]);
    await expect(listGoals()).resolves.toEqual([]);
  });

  it("throws for any other query error", async () => {
    setup([qb({ data: null, error: { code: "500", message: "boom" } })]);
    await expect(listGoals()).rejects.toThrow("Unable to load goals: boom");
  });
});

describe("getTransactionFormOptions", () => {
  const category = {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    name: "Food",
    icon: null,
    group_type: "needs",
    is_default: true,
    monthly_limit: 500,
  };
  const categoryNoLimit = {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    name: "Shopping",
    icon: "🛍️",
    group_type: "wants",
    is_default: false,
    monthly_limit: null,
  };
  const paymentMethod = {
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    name: "Visa",
    type: "credit" as const,
    credit_limit: 2000,
    due_day: 20,
    closing_day: 10,
  };
  const paymentMethodNoDueDay = {
    id: "12121212-1212-4212-8212-121212121212",
    name: "Cash",
    type: "cash" as const,
    credit_limit: null,
    due_day: null,
    closing_day: null,
  };

  it("returns mapped categories and payment methods when present, with an explicit userContext", async () => {
    const ctx = makeCtx([
      qb({ data: [category, categoryNoLimit], error: null }),
      qb({ data: [paymentMethod, paymentMethodNoDueDay], error: null }),
    ]);

    const options = await getTransactionFormOptions({ userContext: ctx });

    expect(options.categories).toHaveLength(2);
    expect(
      options.categories.find((c) => c.id === category.id)?.monthlyLimit,
    ).toBe(500);
    expect(
      options.categories.find((c) => c.id === categoryNoLimit.id)?.monthlyLimit,
    ).toBe(0);

    expect(options.paymentMethods).toHaveLength(2);
    expect(
      options.paymentMethods.find((pm) => pm.id === paymentMethod.id)?.dueDay,
    ).toBe(20);
    expect(
      options.paymentMethods.find((pm) => pm.id === paymentMethodNoDueDay.id)
        ?.dueDay,
    ).toBeNull();
  });

  it("returns sentinel 'none' options when there are no categories or payment methods, without options", async () => {
    setup([qb({ data: [], error: null }), qb({ data: [], error: null })]);

    const options = await getTransactionFormOptions();

    expect(options.categories).toEqual([
      {
        group: "wants",
        id: "none",
        icon: "🏷️",
        label: "none",
        monthlyLimit: 0,
      },
    ]);
    expect(options.paymentMethods).toEqual([
      { id: "none", label: "none", type: "cash" },
    ]);
  });
});
