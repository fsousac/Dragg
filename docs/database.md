# Database Notes

Database changes live in `supabase/migrations`.

## Current tables

The current committed schema defines these Supabase tables:

- `profiles`
- `categories`
- `payment_methods`
- `transactions`
- `monthly_budgets`
- `goals`
- `privacy_requests`
- `financing_plans`

## Current migrations

- `001_init.sql`: creates the finance schema, indexes, initial RLS policies, profile/category/payment-method defaults, and the initial auth user seed trigger.
- `002_security_lgpd_hardening.sql`: adds `updated_at` and `deleted_at` columns, moves helper functions into the private schema, adds privacy requests, hardens grants and RLS policies, validates transaction ownership references, and adds LGPD-oriented comments.
- `005_add_installment_group_metadata.sql`: adds stable installment grouping metadata and an authenticated-user scoped installment group index.
- `006_add_installment_prepayment_metadata.sql`: adds installment prepayment metadata and an authenticated-user scoped prepayment month index.
- `010_stop_writing_plaintext_profile_pii.sql`: stops the signup trigger from writing plaintext `profiles.name`/`email` (application-layer encryption now owns these fields, see `lib/crypto/field-encryption.ts`), and drops the now-unused `transactions_user_id_notes_idx` partial index.
- `011_add_financing_plans.sql`: adds the immutable, RLS-scoped `financing_plans` table and the transaction columns `financing_plan_id` (on delete cascade), `principal_portion`, `interest_portion`, and `savings_funded_amount`. It also extends the owner-refs trigger to financing plans, adds an update trigger that keeps `savings_funded_amount` and financed rows consistent on edit, and makes `calculate_total_saved` take savings-funded expenses out of the saved total.
- `012_add_debt_amortization.sql`: adds `transactions.is_amortization`, which flags the extra payment row of a financing plan (no installment number, whole amount is principal). Amortizing pays the interest accrued since the last payment first, then replaces the plan's future installments with smaller ones over the same term, or with as many as the old payment needs (shorter term).
- `013_add_transaction_goal_link.sql`: adds nullable `transactions.goal_id` (on delete set null, expenses only) and extends the owner-refs trigger to goals. A linked row counts toward the goal once its date is reached; `listGoals` adds `principal_portion` (or `amount`) of those rows to `goals.current_amount`, capped at the target.
- `015_align_total_saved_with_month_balance.sql`: adds `transactions.is_subscription_paused` and makes `calculate_total_saved` roll over the month balance the app shows: it skips paused subscriptions, counts card purchases in their invoice month, takes every negative closing balance out of the savings, and floors the total at zero each month. An optional second argument, `p_excluded_ids`, answers what would be saved without rows an edit is about to replace. Apply it before merging to `main` (the merge deploys the code that writes the column), then run `scripts/backfill-encrypt-fields.ts` to flag subscriptions paused earlier. The script changes nothing when the key is wrong, and lists the values it skipped because it cannot read them. Run the script again after any app rollback, since older code does not keep the column in sync.
- `016_close_past_months_in_total_saved.sql`: makes `calculate_total_saved` count the leftover of a month that has already ended (UTC) in that month's own total, to match the automatic saving the app lists on its last day. The signature is unchanged, so it can be applied before or after the deploy.

## What belongs in the repository

The repository should include:

- schema migrations
- table constraints
- indexes
- RLS policies
- trigger/function definitions required to run the app
- seed/default data that does not contain private user information

The repository must not include:

- Supabase service-role keys
- OAuth client secrets
- `.env.local`
- production database URLs
- dumps with real user data
- access tokens or refresh tokens

## Profile fields used by the app

- `id`
- `email` — application-layer encrypted (`lib/crypto/field-encryption.ts`), never plaintext at rest. Distinct from `auth.users.email`, which Supabase Auth manages and is unaffected.
- `name` — application-layer encrypted (`lib/crypto/field-encryption.ts`), never plaintext at rest.
- `created_at`
- `updated_at`
- `deleted_at`

`private.handle_new_user()` no longer writes plaintext `name`/`email` into `profiles` (see migration `010`). `lib/auth/encrypted-profile.ts` fills them in, encrypted, on the user's next authenticated request.

## Category fields used by the app

- `id`
- `user_id`
- `name`
- `icon`
- `group_type`
- `is_default`
- `monthly_limit`
- `created_at`
- `updated_at`
- `deleted_at`

## Payment method fields used by the app

- `id`
- `user_id`
- `name`
- `type`
- `credit_limit`
- `due_day`
- `closing_day`
- `created_at`
- `updated_at`
- `deleted_at`

The application has backward-compatible fallbacks for older environments that do not have all optional payment-method fields. The current committed schema includes credit-card limit and due/closing day support, but does not define an `is_default` column for payment methods.

## Transaction fields used by the app

- `id`
- `user_id`
- `amount`
- `category_id`
- `date`
- `description` — application-layer encrypted with a deterministic IV (`lib/crypto/field-encryption.ts`) so equality lookups (subscription grouping) still work; never plaintext at rest.
- `kind`
- `installment_group_id`
- `installment_number`
- `installment_total`
- `advanced_to_month`
- `advanced_at`
- `financing_plan_id`
- `principal_portion`
- `interest_portion`
- `savings_funded_amount`
- `is_subscription_paused` — mirrors the encrypted `subscription paused` note so SQL can skip those rows.
- `notes` — application-layer encrypted (`lib/crypto/field-encryption.ts`), random IV; never plaintext at rest.
- `payment_method_id`
- `created_at`
- `updated_at`
- `deleted_at`

Installments and subscriptions are modeled as multiple transaction rows. Installment rows from the same original purchase share `installment_group_id`, use 1-based `installment_number`, and store the original purchase count in `installment_total`. Installment groups are still user-owned transaction rows and must always be queried with the authenticated user's scope.

Installment prepayment uses `advanced_to_month` and `advanced_at`. The original transaction `date`, category, payment method, and installment metadata are preserved for auditability. Payment and invoice views use `advanced_to_month` as the payment context so advanced installments appear in the target month and no longer appear as future obligations.

Rows of a financed operation (interest-bearing purchase or loan) share `financing_plan_id`. Installment rows also use the plan id as `installment_group_id`. The down-payment and loan-income rows have no installment number, because check `transactions_installment_fields_consistent` forbids a group id without one. `principal_portion` and `interest_portion` split each installment. `savings_funded_amount` is the part of an expense paid from the saved total, and it is always ≤ `amount`. Deleting the plan cascades to all of its rows.

Subscription rows use `notes` values beginning with `subscription`; paused subscriptions use `subscription paused`. Since `notes` is stored encrypted, this prefix check happens in application code against the decrypted value (`lib/finance/transactions.ts`), not as a SQL `LIKE` predicate. Code that writes a paused note must also set `is_subscription_paused`.

## Monthly budget fields in the schema

- `id`
- `user_id`
- `month`
- `income`
- `needs_limit`
- `wants_limit`
- `savings_limit`
- `created_at`
- `updated_at`
- `deleted_at`

The current UI calculates 50/30/20 budget data from transactions and category limits. The `monthly_budgets` table is available in the schema for persisted monthly budget plans.

## Goal fields used by the app

- `id`
- `user_id`
- `name`
- `icon`
- `target_amount`
- `current_amount`
- `deadline`
- `color`
- `created_at`
- `updated_at`
- `deleted_at`

`lib/finance/transactions.ts` calls the `add_goal_funds` RPC when adding funds to an existing goal. If an environment does not already provide this RPC, add a migration before using the goal funding flow.

## Privacy request fields in the schema

- `id`
- `user_id`
- `request_type`
- `status`
- `details`
- `response`
- `requested_at`
- `resolved_at`
- `updated_at`

The table supports LGPD workflows for access, export, correction, deletion, consent, and support requests.

## Database functions and triggers

- `private.handle_new_user()` creates a profile, default categories, and default payment methods after Supabase Auth user creation.
- `private.touch_updated_at()` keeps `updated_at` current on updates.
- `private.validate_transaction_owner_refs()` prevents transactions from referencing categories, payment methods, or financing plans owned by another user.
- `private.normalize_transaction_update()` clamps `savings_funded_amount` to the edited amount, resets it to 0 when a row stops being an expense or moves to a savings category, and rejects amount/kind changes on financed rows.
- `on_auth_user_created` runs after inserts on `auth.users`.

Email/password signups and Google OAuth signups both insert users into `auth.users`, so both flows use the same `on_auth_user_created` onboarding trigger. Do not duplicate default profile, category, or payment-method setup in frontend code.

## Applying migrations

Preferred:

```bash
supabase db push
```

Fallback:

Apply the SQL files in `supabase/migrations` through the Supabase SQL editor.

## Security requirements

- Keep RLS enabled on exposed user-owned tables.
- Force RLS where the current migrations force it.
- Policies should restrict rows by the authenticated user's ID and should be operation-specific when possible.
- Do not grant broad public write access.
- Keep unauthenticated `anon` access revoked for user-owned finance data.
- Do not expose service-role credentials to the application frontend.
- Keep privileged helper functions out of exposed schemas.
