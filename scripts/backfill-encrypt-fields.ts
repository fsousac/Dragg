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

type BackfillConfig<Row extends { id: string }> = {
  table: string;
  columns: string;
  resolvePatch: (row: Row) => Record<string, unknown> | null;
};

async function fetchPage<T>(
  supabase: SupabaseClient,
  config: { table: string; columns: string },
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

async function backfillTable<Row extends { id: string }>(
  supabase: SupabaseClient,
  config: BackfillConfig<Row>,
): Promise<number> {
  let updated = 0;
  let cursor: string | null = null;

  for (;;) {
    const rows: Row[] = await fetchPage<Row>(supabase, config, cursor);
    if (!rows.length) break;

    for (const row of rows) {
      const patch = config.resolvePatch(row);
      if (patch) {
        await applyPatch(
          supabase,
          { table: config.table, rowId: row.id },
          patch,
        );
        updated += 1;
      }
    }

    cursor = rows.at(-1)!.id;
    if (rows.length < BATCH_SIZE) break;
  }

  return updated;
}

// A value shaped like ciphertext (IV + auth tag + data, base64) that does not
// decrypt was written with another key; encrypting it again would destroy it.
function needsEncryption(stored: string): boolean {
  if (isAlreadyEncrypted(stored)) return false;

  const bytes = Buffer.from(stored, "base64");
  if (bytes.length > 28 && bytes.toString("base64") === stored) {
    throw new Error("FIELD_ENCRYPTION_KEY does not match the stored data.");
  }
  return true;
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
  const isPaused = isPausedSubscriptionNote(decryptField(row.notes));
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

export async function runBackfill(supabase: SupabaseClient) {
  const profilesUpdated = await backfillTable<ProfileRow>(supabase, {
    table: "profiles",
    columns: "id, name, email",
    resolvePatch: resolveProfilePatch,
  });
  const transactionsUpdated = await backfillTable<TransactionRow>(supabase, {
    table: "transactions",
    columns: "id, description, notes, is_subscription_paused",
    resolvePatch: resolveTransactionPatch,
  });

  return { profilesUpdated, transactionsUpdated };
}

async function main() {
  const supabase = getClient();
  const { profilesUpdated, transactionsUpdated } = await runBackfill(supabase);

  console.log(`profiles updated: ${profilesUpdated}`);
  console.log(`transactions updated: ${transactionsUpdated}`);
  console.log(
    profilesUpdated === 0 && transactionsUpdated === 0
      ? "Nothing left to backfill — safe to move to Fase 3."
      : "Re-run this script again; Fase 3 requires a run that updates 0 rows.",
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
