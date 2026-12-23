-- Issue #81: the month's leftover rolled into the saved total has to be the
-- balance the app shows. That balance skips paused subscriptions and buckets
-- credit card purchases by invoice month.

-- The paused marker lives in the encrypted notes, which SQL cannot read.
alter table public.transactions
  add column if not exists is_subscription_paused boolean not null default false;

-- Closed months roll their final balance (positive or negative) into the saved
-- total; the selected month only counts its savings and, if any, its deficit.
-- A deficit takes at most what is saved: the total floors at zero every month
-- and the uncovered part is not carried forward.
--
-- p_excluded_ids answers "what would be saved without these rows", for an edit
-- that is about to replace them. The old signature is dropped because PostgREST
-- cannot choose between two overloads that both accept the month alone.
drop function if exists public.calculate_total_saved(date);

create or replace function public.calculate_total_saved(
  p_selected_month date,
  p_excluded_ids uuid[] default '{}'
)
returns numeric
language sql
stable
set search_path = public
as $$
  with month_bounds as (
    select
      date_trunc('month', p_selected_month)::date as selected_month_start,
      (date_trunc('month', p_selected_month)::date + interval '1 month')::date as next_month_start
  ),
  entries as (
    select
      -- Same rule as getFinancialMonth in lib/finance/transactions.ts.
      case
        when pm.type = 'credit'
          and extract(day from t.date) > coalesce(pm.closing_day, pm.due_day)
          then (date_trunc('month', t.date) + interval '1 month')::date
        else date_trunc('month', t.date)::date
      end as month,
      t.amount,
      t.kind,
      t.savings_funded_amount,
      (t.kind = 'saving' or coalesce(c.group_type = 'savings', false)) as is_saving
    from public.transactions t
    left join public.categories c
      on c.id = t.category_id
      and c.user_id = t.user_id
    left join public.payment_methods pm
      on pm.id = t.payment_method_id
      and pm.user_id = t.user_id
    cross join month_bounds b
    where t.user_id = (select auth.uid())
      and t.date < b.next_month_start
      and not t.is_subscription_paused
      and t.id <> all (coalesce(p_excluded_ids, '{}'))
  ),
  monthly as (
    select
      e.month,
      coalesce(sum(e.amount) filter (where e.kind = 'income'), 0)
        - coalesce(
          sum(e.amount) filter (where e.kind = 'expense' and not e.is_saving),
          0
        )
        + sum(e.savings_funded_amount) as balance_before_savings,
      coalesce(sum(e.amount) filter (where e.is_saving), 0) as savings,
      sum(e.savings_funded_amount) as savings_funded
    from entries e
    cross join month_bounds b
    where e.month <= b.selected_month_start
    group by e.month
  ),
  running as (
    select
      m.month,
      sum(
        case
          when m.month < b.selected_month_start then m.balance_before_savings
          else least(m.balance_before_savings, m.savings)
        end - m.savings_funded
      ) over (order by m.month) as total
    from monthly m
    cross join month_bounds b
  )
  -- Running sum floored at zero: lift it by its lowest point below zero.
  select coalesce(
    (select r.total from running r order by r.month desc limit 1)
      - least((select min(r.total) from running r), 0),
    0
  )::numeric;
$$;

revoke all on function public.calculate_total_saved(date, uuid[]) from public;
grant execute on function public.calculate_total_saved(date, uuid[]) to authenticated;
