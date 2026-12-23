import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { createTestUser } from "./fixtures/test-user";

// Runs the real calculate_total_saved function (issue #81). It needs no
// browser, so playwright.config.ts leaves it out of the mobile project.
//
// The function treats months before today as closed, so fixtures that need an
// open month are dated a century ahead.

async function signUpClient() {
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false } },
  );
  const { email, password } = createTestUser();
  const { data, error } = await client.auth.signUp({ email, password });
  expect(error).toBeNull();
  const userId = data.user!.id;

  return {
    async add(
      kind: "income" | "expense" | "saving",
      amount: number,
      date: string,
      extra: Record<string, unknown> = {},
    ) {
      const { data: row, error: insertError } = await client
        .from("transactions")
        .insert({
          amount,
          date,
          description: "e2e",
          kind,
          user_id: userId,
          ...extra,
        })
        .select("id")
        .single();
      expect(insertError).toBeNull();
      return row!.id as string;
    },
    async addSavingsCategory() {
      const { data: category, error: categoryError } = await client
        .from("categories")
        .insert({
          group_type: "wants",
          name: "Moved to savings later",
          user_id: userId,
        })
        .select("id")
        .single();
      expect(categoryError).toBeNull();
      const id = category!.id as string;
      return {
        link: { category_id: id },
        async moveToSavings() {
          const { error: moveError } = await client
            .from("categories")
            .update({ group_type: "savings" })
            .eq("id", id);
          expect(moveError).toBeNull();
        },
      };
    },
    async addCard(closingDay: number | null, dueDay: number) {
      const { data: card, error: cardError } = await client
        .from("payment_methods")
        .insert({
          closing_day: closingDay,
          due_day: dueDay,
          name: `Card ${closingDay}/${dueDay}`,
          type: "credit",
          user_id: userId,
        })
        .select("id")
        .single();
      expect(cardError).toBeNull();
      return { payment_method_id: card!.id as string };
    },
    async totalSaved(month: string, excludedIds?: string[] | null) {
      const { data: total, error: rpcError } = await client.rpc(
        "calculate_total_saved",
        {
          p_selected_month: `${month}-01`,
          // Left out unless given: the deployed app only sends the month.
          ...(excludedIds === undefined ? {} : { p_excluded_ids: excludedIds }),
        },
      );
      expect(rpcError).toBeNull();
      return Number(total);
    },
  };
}

test("rolls a positive leftover over once the month closes", async () => {
  const user = await signUpClient();
  await user.add("income", 1000, "2126-10-05");
  await user.add("expense", 600, "2126-10-06");
  await user.add("saving", 206.81, "2126-10-07");

  expect(await user.totalSaved("2126-09")).toBe(0);
  expect(await user.totalSaved("2126-10")).toBeCloseTo(206.81, 2);
  expect(await user.totalSaved("2126-11")).toBe(400);
  // Reading is idempotent, in any order.
  expect(await user.totalSaved("2127-03")).toBe(400);
  expect(await user.totalSaved("2126-10")).toBeCloseTo(206.81, 2);
  expect(await user.totalSaved("2126-11")).toBe(400);
});

test("a month that has ended counts its leftover in its own total", async () => {
  const user = await signUpClient();
  await user.add("income", 1000, "2020-10-05");
  await user.add("expense", 600, "2020-10-06");
  await user.add("saving", 206.81, "2020-10-07");

  expect(await user.totalSaved("2020-09")).toBe(0);
  expect(await user.totalSaved("2020-10")).toBe(400);
  expect(await user.totalSaved("2020-11")).toBe(400);

  // An expense remembered later lowers it, down to using up the savings.
  await user.add("expense", 100, "2020-10-20");
  expect(await user.totalSaved("2020-10")).toBe(300);
  await user.add("expense", 350, "2020-10-21");
  expect(await user.totalSaved("2020-10")).toBe(0);
});

test("the current month is still open", async () => {
  const user = await signUpClient();
  const today = new Date().toISOString().slice(0, 10);
  await user.add("income", 1000, today);
  await user.add("saving", 200, today);

  expect(await user.totalSaved(today.slice(0, 7))).toBe(200);
});

test("a month that closes at zero changes nothing", async () => {
  const user = await signUpClient();
  await user.add("income", 1000, "2126-10-05");
  await user.add("expense", 700, "2126-10-06");
  await user.add("saving", 300, "2126-10-07");

  expect(await user.totalSaved("2126-10")).toBe(300);
  expect(await user.totalSaved("2126-11")).toBe(300);
});

test("covers a negative closing balance from the savings", async () => {
  const user = await signUpClient();
  await user.add("income", 1000, "2126-08-05");
  // Overspent: 200 short.
  await user.add("income", 500, "2126-09-05");
  await user.add("expense", 700, "2126-09-06");
  // Saved 300 with only 100 left over.
  await user.add("income", 500, "2126-10-05");
  await user.add("expense", 400, "2126-10-06");
  await user.add("saving", 300, "2126-10-07");

  expect(await user.totalSaved("2126-09")).toBe(800);
  expect(await user.totalSaved("2126-10")).toBe(900);
  expect(await user.totalSaved("2126-11")).toBe(900);
});

test("a deficit takes at most what is saved and is not carried over", async () => {
  const user = await signUpClient();
  await user.add("income", 100, "2126-08-05");
  await user.add("expense", 500, "2126-09-05");
  await user.add("income", 250, "2126-10-05");

  expect(await user.totalSaved("2126-08")).toBe(0);
  expect(await user.totalSaved("2126-09")).toBe(0);
  expect(await user.totalSaved("2126-10")).toBe(0);
  expect(await user.totalSaved("2126-11")).toBe(250);
});

test("ignores paused subscriptions and counts active ones", async () => {
  const user = await signUpClient();
  await user.add("income", 1000, "2126-10-05");
  await user.add("expense", 100, "2126-10-06");
  await user.add("expense", 40, "2126-10-07", { is_subscription_paused: true });

  expect(await user.totalSaved("2126-11")).toBe(900);
});

test("counts card purchases in their invoice month", async () => {
  const user = await signUpClient();
  const card = await user.addCard(10, 17);
  const dueDayOnly = await user.addCard(null, 20);
  await user.add("income", 1000, "2126-11-05");
  await user.add("income", 1000, "2126-12-05");
  await user.add("expense", 100, "2126-11-10", card);
  await user.add("expense", 10, "2126-11-11", card);
  await user.add("expense", 1, "2126-11-20", dueDayOnly);
  await user.add("expense", 2, "2126-11-21", dueDayOnly);
  await user.add("expense", 20, "2126-12-31", card);

  expect(await user.totalSaved("2126-12")).toBe(899);
  expect(await user.totalSaved("2127-01")).toBe(899 + 988 - 20);
  expect(await user.totalSaved("2127-02")).toBe(899 + 988 - 20);
});

test("takes savings-funded expenses from the savings only once", async () => {
  const user = await signUpClient();
  await user.add("income", 1000, "2126-09-05");
  await user.add("income", 500, "2126-10-05");
  await user.add("expense", 300, "2126-10-06", { savings_funded_amount: 200 });

  expect(await user.totalSaved("2126-10")).toBe(800);
  expect(await user.totalSaved("2126-11")).toBe(1200);
});

test("counts expenses in a savings category as saved", async () => {
  const user = await signUpClient();
  const category = await user.addSavingsCategory();
  await user.add("income", 1000, "2126-09-05");
  await user.add("income", 1000, "2126-10-05");
  // Funded while the category was still a regular one.
  await user.add("expense", 300, "2126-10-06", {
    ...category.link,
    savings_funded_amount: 200,
  });
  await category.moveToSavings();

  // October closes at 900 on screen: 1000 - (300 - 200).
  expect(await user.totalSaved("2126-10")).toBe(1100);
  expect(await user.totalSaved("2126-11")).toBe(2000);
});

test("answers what would be saved without the excluded rows", async () => {
  const user = await signUpClient();
  await user.add("income", 100, "2126-08-05");
  const funded = await user.add("expense", 100, "2126-09-05", {
    savings_funded_amount: 100,
  });
  expect(await user.totalSaved("2126-10")).toBe(0);
  expect(await user.totalSaved("2126-10", [funded])).toBe(100);

  // Overspending takes the same 100, so removing the expense frees nothing.
  await user.add("expense", 100, "2126-09-06");
  expect(await user.totalSaved("2126-10", [funded])).toBe(0);

  await user.add("income", 40, "2126-09-07");
  expect(await user.totalSaved("2126-10", [funded])).toBe(40);
  for (const nothing of [undefined, null, []]) {
    expect(await user.totalSaved("2126-10", nothing)).toBe(0);
  }
});

test("never mixes users", async () => {
  const [owner, other] = await Promise.all([signUpClient(), signUpClient()]);
  await owner.add("income", 1000, "2126-10-05");

  expect(await owner.totalSaved("2126-11")).toBe(1000);
  expect(await other.totalSaved("2126-11")).toBe(0);
});
