# Changelog

All notable changes to Dragg will be documented in this file.

The format is based on Keep a Changelog, and this project follows Semantic Versioning.

## [Unreleased]

### Added

- When a month ends with money left, Transactions shows it as an automatic saving on the last day of that month, so the month closes with a balance of zero. The amount follows any later change to the month's transactions, and the row disappears if nothing is left.
- The invoice details in Transactions has the same advance payment form as Payments, instead of a link to it.
- Invoice purchase lists show advance payments as green credits.
- The balance and savings split in advanced options takes a typed amount on either side and computes the other.

### Changed

- Total saved and Reports count a month's leftover in the month it came from as soon as that month ends, not in the next one.
- A credit card invoice counts as paid once its due date passes, so the "Mark as paid" button is gone. Payments lists the month's invoice as paid next to the open one, and paid invoices are left out of the amount due.
- The upcoming invoice row in Transactions no longer has its own advance payment button; open the invoice to use the advance form.
- Payments lists invoices newest due date first, and invoice details list advance payments among the purchases by date, newest first, like Transactions.

### Fixed

- A balance of zero no longer shows as a red "-$0.00" after rounding.
- `scripts/backfill-encrypt-fields.ts` no longer stops at a long code in plain text, such as a boleto barcode. It checks the key before it writes anything, and lists the values it cannot read instead of stopping at them.
- The month's closing balance rolls into Total saved with the same value shown on screen: paused subscriptions are left out, card purchases count in their invoice month, negative balances are covered from savings, and the total never drops below zero (#81).
- Editing an expense paid from savings no longer lets it move to another month with savings that a later deficit already used, and a financed transaction rejects notes that the app would read as a paused subscription.
- The Transactions and Reports cards that show the savings of one month are labelled Savings, not Total Saved, and the Reports trend has the right sign after a month that used up savings.
- An installment advanced into the open card invoice shows in that invoice again; it was missing when the invoice is due after the month on screen.
- Installment purchases put the rounding cent on the first installment (700 in 3 is 233.34 + 233.33 + 233.33).
- Advancing card installments puts them in the invoice that is still open, not in an invoice that already closed.

## [v0.1.0] - 2026-05-08

### Added

- Initial Dragg personal finance dashboard.
- Google OAuth authentication with Supabase Auth.
- Supabase Postgres schema for profiles, categories, payment methods, transactions, monthly budgets, and goals.
- Row Level Security for user-owned finance data.
- Default categories and payment methods created after user registration.
- Transaction management.
- Payment method management, including credit card closing and due-day support.
- Budget split chart.
- Expenses by category chart.
- Goals tab.
- Forecast/scheduled expense support.
- Regional currency preference for BRL, USD, and EUR.
- i18n support.
- Vitest test setup with coverage.
- Open-source contribution templates.
- Security documentation.
- CI pipeline for lint, tests with coverage, and build.

### Security

- Supabase RLS policies for user data isolation.
- SQL hardening guidance and security documentation.
- No service-role credential usage in client-rendered code.

### Notes

This is the first MVP release of Dragg.
