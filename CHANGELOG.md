# Changelog

All notable changes to Dragg will be documented in this file.

The format is based on Keep a Changelog, and this project follows Semantic Versioning.

## [Unreleased]

### Added

- Closed credit card invoices can be marked as paid from Payments.
- The invoice details in Transactions has the same advance payment form as Payments, instead of a link to it.
- Invoice purchase lists show advance payments as green credits.
- The balance and savings split in advanced options takes a typed amount on either side and computes the other.

### Fixed

- Installment purchases put the rounding cent on the first installment (700 in 3 is 233.34 + 233.33 + 233.33).
- Advancing card installments puts them in the invoice that is still open, not in an invoice that already closed.
- Payments keeps unpaid credit card invoices that were due in the last three months pinned with the open and next-due invoices.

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
