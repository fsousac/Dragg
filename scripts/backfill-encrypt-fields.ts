import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  decryptField,
  encryptDescription,
  encryptField,
  isAlreadyEncrypted,
} from "../lib/crypto/field-encryption";
import { isPausedSubscriptionNote } from "../lib/finance/subscriptions";

const BATCH_SIZE = 500;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required to run this script.`);
  }
  return value;
}

function getClient() {
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, serviceRoleKey);
}

type ProfileRow = { id: string; name: string | null; email: string | null };
type TransactionRow = {
  id: string;
  description: string;
  is_subscription_paused: boolean;
  notes: string | null;
};

type TableSource = { table: string; columns: string };
type BackfillConfig<Row extends { id: string }> = TableSource & {
  encryptedColumns: string[];
  resolvePatch: (row: Row) => Record<string, unknown> | null;
};

async function fetchPage<T>(
  supabase: SupabaseClient,
  config: TableSource,
  cursor: string | null,
): Promise<T[]> {
  let query = supabase
    .from(config.table)
    .select(config.columns)
    .order("id", { ascending: true })
    .limit(BATCH_SIZE);
  if (cursor) query = query.gt("id", cursor);

  const { data, error } = await query;
  if (error) {
    throw new Error(`Unable to page ${config.table}: ${error.message}`);
  }

  return (data ?? []) as unknown as T[];
}

async function applyPatch(
  supabase: SupabaseClient,
  target: { table: string; rowId: string },
  patch: Record<string, unknown>,
) {
  const { error } = await supabase
    .from(target.table)
    .update(patch)
    .eq("id", target.rowId);
  if (error) {
    throw new Error(
      `Unable to update ${target.table} ${target.rowId}: ${error.message}`,
    );
  }
}

async function* readRows<Row extends { id: string }>(
  supabase: SupabaseClient,
  source: TableSource,
): AsyncGenerator<Row> {
  let cursor: string | null = null;

  for (;;) {
    const rows: Row[] = await fetchPage<Row>(supabase, source, cursor);
    yield* rows;
    if (rows.length < BATCH_SIZE) return;
    cursor = rows.at(-1)!.id;
  }
}

async function backfillTable<Row extends { id: string }>(
  supabase: SupabaseClient,
  config: BackfillConfig<Row>,
): Promise<number> {
  let updated = 0;

  for await (const row of readRows<Row>(supabase, config)) {
    const patch = config.resolvePatch(row);
    if (patch) {
      await applyPatch(supabase, { table: config.table, rowId: row.id }, patch);
      updated += 1;
    }
  }

  return updated;
}

// Shaped like ciphertext (IV + auth tag + data, base64) but not decryptable:
// written with another key, or a long code in plain text. Ciphertext is random,
// so at this length it always mixes upper and lower case, unlike a barcode or a
// hash. What is left is ambiguous, and encrypting it again could destroy it.
function isUnreadable(stored: string | null): boolean {
  if (!stored || isAlreadyEncrypted(stored)) return false;

  const bytes = Buffer.from(stored, "base64");
  return (
    bytes.length > 28 &&
    bytes.toString("base64") === stored &&
    /[a-z]/.test(stored) &&
    /[A-Z]/.test(stored)
  );
}

function needsEncryption(stored: string): boolean {
  return !isAlreadyEncrypted(stored) && !isUnreadable(stored);
}

function resolveProfilePatch(row: ProfileRow) {
  const needsName = row.name !== null && needsEncryption(row.name);
  const needsEmail = row.email !== null && needsEncryption(row.email);

  if (!needsName && !needsEmail) return null;

  return {
    ...(needsName ? { name: encryptField(row.name) } : {}),
    ...(needsEmail ? { email: encryptField(row.email) } : {}),
  };
}

function resolveTransactionPatch(row: TransactionRow) {
  const needsDescription = needsEncryption(row.description);
  const needsNotes = row.notes !== null && needsEncryption(row.notes);

  // The encrypted marker is the source of truth: this flags subscriptions
  // paused before migration 015 and clears flags left stale by a rollback.
  // Notes that cannot be read say nothing, so the flag stays.
  const isPaused = isUnreadable(row.notes)
    ? row.is_subscription_paused
    : isPausedSubscriptionNote(decryptField(row.notes));
  const needsPausedFlag = isPaused !== row.is_subscription_paused;

  if (!needsDescription && !needsNotes && !needsPausedFlag) return null;

  return {
    ...(needsDescription
      ? { description: encryptDescription(row.description) }
      : {}),
    ...(needsNotes ? { notes: encryptField(row.notes) } : {}),
    ...(needsPausedFlag ? { is_subscription_paused: isPaused } : {}),
  };
}

const PROFILES: BackfillConfig<ProfileRow> = {
  table: "profiles",
  columns: "id, name, email",
  encryptedColumns: ["name", "email"],
  resolvePatch: resolveProfilePatch,
};

const TRANSACTIONS: BackfillConfig<TransactionRow> = {
  table: "transactions",
  columns: "id, description, notes, is_subscription_paused",
  encryptedColumns: ["description", "notes"],
  resolvePatch: resolveTransactionPatch,
};

// Reads everything before the first write, so a wrong key changes nothing. One
// value that decrypts is enough to prove the key.
async function findUnreadableValues(
  supabase: SupabaseClient,
): Promise<string[]> {
  const unreadable: string[] = [];
  let isKeyProven = false;

  for (const source of [PROFILES, TRANSACTIONS]) {
    const rows = readRows<{ id: string } & Record<string, string | null>>(
      supabase,
      source,
    );
    for await (const row of rows) {
      for (const column of source.encryptedColumns) {
        isKeyProven ||= isAlreadyEncrypted(row[column]);
        if (isUnreadable(row[column])) {
          unreadable.push(`${source.table} ${row.id} (${column})`);
        }
      }
    }
  }

  if (unreadable.length > 0 && !isKeyProven) {
    throw new Error(
      `FIELD_ENCRYPTION_KEY does not match the stored data: nothing decrypts, and ${unreadable.length} value(s) look encrypted, starting with ${unreadable[0]}. Nothing was changed.`,
    );
  }

  return unreadable;
}

export async function runBackfill(supabase: SupabaseClient) {
  const unreadable = await findUnreadableValues(supabase);
  const profilesUpdated = await backfillTable(supabase, PROFILES);
  const transactionsUpdated = await backfillTable(supabase, TRANSACTIONS);

  return { profilesUpdated, transactionsUpdated, unreadable };
}

function getNextStep(updated: number, unreadableCount: number): string {
  if (updated > 0) {
    return "Re-run this script again; Fase 3 requires a run that updates 0 rows.";
  }
  return unreadableCount > 0
    ? "Not ready for Fase 3: sort out the skipped values above first."
    : "Nothing left to backfill — safe to move to Fase 3.";
}

async function main() {
  const { profilesUpdated, transactionsUpdated, unreadable } =
    await runBackfill(getClient());

  console.log(`profiles updated: ${profilesUpdated}`);
  console.log(`transactions updated: ${transactionsUpdated}`);
  if (unreadable.length > 0) {
    console.warn(
      [
        `skipped, looks encrypted but does not decrypt: ${unreadable.length}`,
        ...unreadable.map((value) => `  ${value}`),
        "If the app shows normal text there, save that item again in the app to encrypt it. Otherwise it was written with another key.",
      ].join("\n"),
    );
  }
  console.log(
    getNextStep(profilesUpdated + transactionsUpdated, unreadable.length),
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
