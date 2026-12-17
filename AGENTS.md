# AGENTS.md

Context and rules for AI coding agents working in this repository. Humans should read [CONTRIBUTING.md](CONTRIBUTING.md); this file does not replace it, it adds what an agent needs to work safely.

## Project

Dragg is an open-source personal finance app (transactions, installments, loans/debts, budgets, goals, reports, Open Finance).

- **Stack:** Next.js (App Router, Server Actions), React, TypeScript, Tailwind CSS v4, shadcn/ui (Radix), Supabase (Postgres + Auth + RLS), Zod, Vitest + Testing Library, Playwright.
- **Runtime:** Node `>=24 <25`, pnpm (`packageManager` pinned in `package.json`; use `corepack pnpm`).
- **Language:** all code, comments, docs, commits, PRs and UI copy keys in English. Portuguese exists only as translations in `lib/i18n.tsx`.

## Layout

| Path                                                            | Purpose                                                                                         |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `app/<route>/page.tsx`                                          | Server Components; load data and pass Server Actions as props                                   |
| `app/<route>/actions.ts`                                        | `"use server"` actions: Zod-validate input, call `lib/finance/*`, `revalidatePath`              |
| `lib/finance/*`                                                 | Business logic and Supabase reads/writes (ownership checks live here)                           |
| `lib/supabase/*`                                                | SSR/browser Supabase clients; do not create new clients elsewhere                               |
| `lib/crypto`                                                    | Field encryption (`encryptField`/`decryptField`) for sensitive columns                          |
| `lib/i18n.tsx`                                                  | Translation dictionaries (`en`, `pt-BR`) and `t()`; `lib/i18n/currency.ts` for money formatting |
| `components/ui`                                                 | shadcn/ui primitives — reuse, do not fork                                                       |
| `components/dashboard`, `components/landing`, `components/auth` | Feature UI (client components)                                                                  |
| `app/globals.css`                                               | **The only active stylesheet** (design tokens, Tailwind theme)                                  |
| `supabase/migrations`                                           | Numbered SQL migrations (`NNN_description.sql`)                                                 |
| `tests/`                                                        | Vitest unit/component tests, mirroring source folders                                           |
| `e2e/`                                                          | Playwright tests against local Supabase                                                         |
| `docs/`                                                         | Architecture, database, security, ADRs (`docs/decisions`)                                       |

## Commands

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm dev            # local app
corepack pnpm lint           # eslint
corepack pnpm format:check   # prettier
corepack pnpm test           # vitest
corepack pnpm test:coverage  # what CI runs
corepack pnpm build          # what CI runs
corepack pnpm e2e            # Playwright + local Supabase (needs Docker)
```

Local Supabase: `pnpm dlx supabase@2 start` (applies migrations and `supabase/seed.sql`).

## Rules that bite

- **Server Action schemas must match their input types.** Schemas use `.strict()`; every field the client sends must be declared, or the action throws and returns HTTP 500. When adding a field to an `...Input` type in `lib/finance/*`, add it to the Zod schema in `app/<route>/actions.ts` in the same change and test the action with that field.
- Validate all Server Action input with Zod before touching Supabase. Verify user ownership for every ID received from the client.
- Never use the service-role key in client code. Never authorize with `user_metadata`.
- New tables/columns: migration in `supabase/migrations`, RLS by `user_id`, keep LGPD export/delete flows working.
- Sensitive free text (descriptions, notes) goes through `lib/crypto`.
- UI text goes through `t()` with keys added to **both** `en` and `pt-BR` dictionaries.
- Business logic stays in `lib/finance/*`, not in components.
- Prefer existing helpers, components and patterns before writing new ones. No new dependency without a clear need.

## Style sheet rules (validate on every UI task)

The design system lives in `app/globals.css`: CSS variables under `:root` and `.dark`, exposed to Tailwind through `@theme inline`. New UI must follow it.

1. **Colors only via tokens.** Use Tailwind classes backed by tokens: `bg-background`, `bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`, `text-primary`, `text-destructive`, and the finance semantics `text-income` / `bg-income-bg`, `text-expense` / `bg-expense-bg`, `savings`, `needs`, `wants`, `success`, `warning`, `error`. No hex, `rgb()`, `hsl()` or Tailwind palette colors (`text-green-500`, `bg-red-100`, …) in components. Charts and OG images are the only accepted exceptions, and they should still read token values where possible.
2. **New token? Add it in three places:** `:root`, `.dark`, and `@theme inline` (as `--color-*`). A token without a dark value is a bug.
3. **Dark mode must work.** Never hard-code light-only colors; the `dark` variant is `&:is(.dark *)`. Check both themes.
4. **Radius and shadows from the scale:** `rounded-sm|md|lg|xl` (derived from `--radius`) and the `--shadow-*` tokens. No arbitrary `rounded-[…]` or `shadow-[…]`.
5. **Typography:** `font-sans` (Satoshi) and `font-mono` from the theme. Follow existing sizes (`text-xs`, `text-sm`, `text-lg`, `text-2xl`); avoid arbitrary sizes like `text-[13px]` unless an existing sibling already uses one.
6. **Use shadcn/ui primitives** from `components/ui` (Button, Dialog, AlertDialog, DropdownMenu, …) before writing custom markup.
7. **Dialogs:** desktop dialogs are 50vw × 50vh, except the new-transaction dialog.
8. **Layout:** mobile-first; dashboard pages must leave room for the fixed `MobileNav` (bottom padding on small screens, removed at `lg:`).
9. **Accessibility:** visible focus (`ring` token), labels for inputs, `aria-label` on icon-only buttons, enough contrast in both themes.
10. **No new global CSS** for one component. Prefer Tailwind utilities; add to `app/globals.css` only for real design-system additions.

Quick self-check before handing over a UI change:

```bash
git diff --name-only | grep -E '\.(tsx|css)$' | xargs grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|(text|bg|border|ring|fill|stroke)-(red|green|blue|yellow|orange|purple|pink|gray|slate|zinc|neutral|stone|emerald|lime|amber|rose|violet|indigo|sky|cyan|teal|fuchsia)-[0-9]{2,3}|rounded-\[|shadow-\['
```

Every hit must be justified (chart/OG image) or replaced with a token.

## Task acceptance flow

A task is accepted only when every step below is done. Report each step's result in the handover; say plainly if one was skipped and why.

1. **Understand.** Read the issue and the code it touches end to end (page → action → `lib/finance` → migration). For bugs, find the root cause and every caller of the function you change.
2. **Branch.** From `develop`: `feature/<issue>-<slug>`, `fix/<issue>-<slug>`, or `chore/<slug>`. Never commit to `main` or `develop` directly.
3. **Test first.** Add or update a failing Vitest test that reproduces the bug or describes the feature. For Server Actions, test the real schema with the payload the UI sends (do not mock it away).
4. **Implement** the smallest change that passes, following the rules above.
5. **Style sheet check** (UI tasks): apply the style rules, run the self-check grep, check light + dark and mobile + desktop.
6. **i18n check:** new keys in `en` and `pt-BR`.
7. **Database check** (if schema changed): migration added, RLS policies, ownership, encryption, LGPD flows; `docs/database.md` updated.
8. **Quality gates, all green:**
   ```bash
   corepack pnpm lint
   corepack pnpm format:check
   corepack pnpm test:coverage
   corepack pnpm build
   ```
   Run `corepack pnpm e2e` when the change touches auth, Supabase queries or a critical flow.
9. **Manual verification** in the running app for user-facing changes (screenshot for the PR).
10. **Commit** with Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `style:`, `chore:`, `ci:`, …). Update `CHANGELOG.md` for user-visible changes.
11. **Pull request** to `develop` using [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md): description, linked issue, test notes, screenshots for UI, migration notes. Keep it small and focused.
12. **Done** when CI (lint, coverage, build, CodeQL, Semgrep, Trivy, dependency audit) passes and a code owner approves. Agents never merge.
