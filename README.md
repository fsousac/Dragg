# PocketIQ

Track spending, plan upcoming payments, and see how much of this month’s income is going toward savings.

**Next.js 16 · React 19 · TypeScript · Supabase · PostgreSQL · Recharts**

## A monthly review in PocketIQ

1. Record income and purchases, including installments and subscriptions.
2. Compare spending across needs, wants, and savings against the 50/30/20 budget.
3. Check upcoming card payments, fund a savings goal, and review monthly trends.

## What changed in this edition

PocketIQ is Samarth Singh’s adaptation of [Dragg](https://github.com/fsousac/Dragg) by Felipe de Sousa. The finance workflows above, authentication, database schema, and row-level security come from the original project.

This edition introduces the PocketIQ identity across the landing page, dashboard, and social previews. It also makes the public URL configurable for self-hosting and updates the setup instructions for this repository.

## Run locally

Use Node.js 24 and Corepack. The [package manifest](package.json) pins the pnpm version.

```sh
git clone https://github.com/sxmarthhh/PocketIQ.git
cd PocketIQ
corepack enable
pnpm install
```

Copy `.env.example` to `.env.local`. In PowerShell, run `Copy-Item .env.example .env.local`.

1. Use a fresh Supabase project. Run the [SQL migrations](supabase/migrations) in filename order in the Supabase SQL Editor.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the project settings.
3. Generate a private key with the command below. Save its output as `FIELD_ENCRYPTION_KEY` in `.env.local`. Keep this key stable and private. Never commit the file.
4. Enable email sign-in and configure Google OAuth if needed. Allow `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/update-password` in Supabase Auth.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Run `pnpm dev` and open [localhost:3000](http://localhost:3000).

For deployment, set `SITE_URL` to the public HTTPS origin before building and update the Auth redirect URLs. On Vercel, the production domain is used when available.

## Development

| Command | Purpose |
| --- | --- |
| `pnpm lint` | Check code quality |
| `pnpm test` | Run the Vitest suite |
| `pnpm build` | Create a production build |
| `pnpm e2e` | Run [end-to-end tests](docs/e2e.md) |

[Architecture](docs/architecture.md) · [Authentication](docs/auth.md) · [Database](docs/database.md) · [Security notes](docs/security.md)

## License

[MIT](LICENSE) · Original work copyright (c) 2026 Felipe de Sousa.
