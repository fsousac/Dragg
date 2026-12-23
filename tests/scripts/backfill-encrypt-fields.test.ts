import { randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runBackfill } from "../../scripts/backfill-encrypt-fields";
import {
  decryptField,
  encryptDescription,
  encryptField,
  isAlreadyEncrypted,
} from "../../lib/crypto/field-encryption";

process.env.FIELD_ENCRYPTION_KEY = randomBytes(32).toString("base64");

type Row = Record<string, unknown> & { id: string };

function makeTable(rows: Row[]) {
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];

  function select(sortedRows: Row[]) {
    let cursor: string | null = null;
    let limit = sortedRows.length;

    const builder = {
      order: () => builder,
      limit: (n: number) => {
        limit = n;
        return builder;
      },
      gt: (_column: string, value: string) => {
        cursor = value;
        return builder;
      },
      then: (resolve: (result: { data: Row[]; error: null }) => void) => {
        const filtered = cursor
          ? sortedRows.filter((row) => row.id > cursor!)
          : sortedRows;
        resolve({ data: filtered.slice(0, limit), error: null });
      },
    };

    return builder;
  }

  return {
    select: () => select([...rows].sort((a, b) => a.id.localeCompare(b.id))),
    update: (patch: Record<string, unknown>) => ({
      eq: (_column: string, id: string) => {
        updates.push({ id, patch });
        const row = rows.find((r) => r.id === id);
        if (row) Object.assign(row, patch);
        return Promise.resolve({ error: null });
      },
    }),
    updates,
  };
}

function makeSupabase(profiles: Row[], transactions: Row[]) {
  const profilesTable = makeTable(profiles);
  const transactionsTable = makeTable(transactions);

  return {
    from: vi.fn((table: string) => {
      if (table === "profiles") return profilesTable;
      if (table === "transactions") return transactionsTable;
      throw new Error(`Unexpected table: ${table}`);
    }),
    profilesTable,
    transactionsTable,
  };
}

describe("runBackfill", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("encrypts plaintext rows and leaves already-encrypted rows untouched", async () => {
    const supabase = makeSupabase(
      [
        { id: "p1", name: "Ana", email: "ana@example.com" },
        {
          id: "p2",
          name: encryptField("Bea"),
          email: encryptField("bea@example.com"),
        },
      ],
      [
        {
          id: "t1",
          description: "Mercado",
          is_subscription_paused: false,
          notes: "nota livre",
        },
        {
          id: "t2",
          description: encryptDescription("Netflix"),
          is_subscription_paused: false,
          notes: null,
        },
      ],
    );

    const result = await runBackfill(supabase as never);

    expect(result).toEqual({
      profilesUpdated: 1,
      transactionsUpdated: 1,
      unreadable: [],
    });
    expect(supabase.profilesTable.updates).toHaveLength(1);
    expect(supabase.profilesTable.updates[0].id).toBe("p1");
    expect(supabase.transactionsTable.updates).toHaveLength(1);
    expect(supabase.transactionsTable.updates[0].id).toBe("t1");
  });

  it("is idempotent: a second run over the already-backfilled data updates nothing", async () => {
    const profiles = [{ id: "p1", name: "Ana", email: "ana@example.com" }];
    const transactions = [
      {
        id: "t1",
        description: "Mercado",
        is_subscription_paused: false,
        notes: "nota livre",
      },
    ];
    const supabase = makeSupabase(profiles, transactions);

    await runBackfill(supabase as never);
    const secondRun = await runBackfill(supabase as never);

    expect(secondRun).toEqual({
      profilesUpdated: 0,
      transactionsUpdated: 0,
      unreadable: [],
    });
  });

  it("flags subscriptions paused before the column existed, once", async () => {
    const encrypted = (id: string, notes: string) => ({
      id,
      description: encryptDescription("Gym"),
      is_subscription_paused: false,
      notes: encryptField(notes),
    });
    const supabase = makeSupabase(
      [],
      [
        encrypted("t1", "subscription paused 1/12"),
        encrypted("t2", "subscription 1/12"),
      ],
    );

    await runBackfill(supabase as never);
    const secondRun = await runBackfill(supabase as never);

    expect(supabase.transactionsTable.updates).toEqual([
      { id: "t1", patch: { is_subscription_paused: true } },
    ]);
    expect(secondRun.transactionsUpdated).toBe(0);
  });

  it("clears a stale flag on a subscription that is active again", async () => {
    const supabase = makeSupabase(
      [],
      [
        {
          id: "t1",
          description: encryptDescription("Gym"),
          is_subscription_paused: true,
          notes: encryptField("subscription 1/12"),
        },
      ],
    );

    await runBackfill(supabase as never);

    expect(supabase.transactionsTable.updates).toEqual([
      { id: "t1", patch: { is_subscription_paused: false } },
    ]);
  });

  it("stops before writing when the key does not match the stored data", async () => {
    // Shape of a real value (IV + tag + ciphertext) made with another key.
    const foreign = randomBytes(40).toString("base64");
    const supabase = makeSupabase(
      // Read first and still plain: it must not be written with the wrong key.
      [{ id: "p1", name: "Ana", email: "ana@example.com" }],
      [
        {
          id: "t1",
          description: foreign,
          is_subscription_paused: false,
          notes: foreign,
        },
      ],
    );

    await expect(runBackfill(supabase as never)).rejects.toThrow(
      "FIELD_ENCRYPTION_KEY does not match",
    );
    expect(supabase.profilesTable.updates).toEqual([]);
    expect(supabase.transactionsTable.updates).toEqual([]);
  });

  it.each([
    ["a boleto barcode", "23793381286000000000300000000040184340000010"],
    ["a SHA-256 hash", "0a1b2c3d".repeat(8)],
  ])("encrypts %s, which is valid base64 too", async (_name, code) => {
    const transaction = {
      id: "t1",
      description: code,
      is_subscription_paused: false,
      notes: code,
    };
    const supabase = makeSupabase([], [transaction]);

    const result = await runBackfill(supabase as never);

    expect(result.transactionsUpdated).toBe(1);
    expect(result.unreadable).toEqual([]);
    expect(isAlreadyEncrypted(transaction.description)).toBe(true);
    expect(decryptField(transaction.notes)).toBe(code);
  });

  it("reports a value it cannot read, leaves it alone, and carries on", async () => {
    // Either a mixed-case code in plain text or a value from another key.
    const unreadable = randomBytes(40).toString("base64");
    const supabase = makeSupabase(
      [{ id: "p1", name: encryptField("Ana"), email: null }],
      [
        {
          id: "t1",
          description: "Gym",
          is_subscription_paused: true,
          notes: unreadable,
        },
        {
          id: "t2",
          description: "Mercado",
          is_subscription_paused: false,
          notes: null,
        },
      ],
    );

    const result = await runBackfill(supabase as never);

    expect(result.unreadable).toEqual(["transactions t1 (notes)"]);
    // The paused flag comes from the notes, so it stays as it was.
    expect(supabase.transactionsTable.updates).toEqual([
      { id: "t1", patch: { description: encryptDescription("Gym") } },
      { id: "t2", patch: { description: encryptDescription("Mercado") } },
    ]);
  });

  it("returns zero updates when there is nothing to backfill", async () => {
    const supabase = makeSupabase([], []);

    const result = await runBackfill(supabase as never);

    expect(result).toEqual({
      profilesUpdated: 0,
      transactionsUpdated: 0,
      unreadable: [],
    });
  });

  it("handles null profile name/email without treating them as needing encryption", async () => {
    const supabase = makeSupabase([{ id: "p1", name: null, email: null }], []);

    const result = await runBackfill(supabase as never);

    expect(result.profilesUpdated).toBe(0);
  });
});
