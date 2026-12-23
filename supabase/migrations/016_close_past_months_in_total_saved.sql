-- A month that has already ended rolls its closing balance into its own saved
-- total, not only into the next month's. The app lists that leftover as an
-- automatic saving on the month's last day (buildAutomaticSavings in
-- lib/finance/transactions.ts), so both have to agree on the month.
--
-- Only open_month_start is new: months before it are closed. While the selected
-- month is the current one or a later one, the result is the same as in 015.
-- Same signature, so the grants stay and the deploy order does not matter.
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
      (date_trunc('month', p_selected_month)::date + interval '1 month')::date as next_month_start,
      -- UTC, like getTodayValue in lib/finance/transactions.ts.
      greatest(
        date_trunc('month', p_selected_month)::date,
        date_trunc('month', now() at time zone 'utc')::date
      ) as open_month_start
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
          when m.month < b.open_month_start then m.balance_before_savings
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
