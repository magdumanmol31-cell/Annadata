create table if not exists public.farm_expenses (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  category text not null check (
    category in (
      'Seeds',
      'Fertilizer',
      'Pesticides',
      'Labor',
      'Irrigation',
      'Machinery',
      'Transport',
      'Other'
    )
  ),
  expense_date date not null default current_date,
  crop text,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists farm_expenses_farm_date_idx
  on public.farm_expenses (farm_id, expense_date desc);

alter table public.farm_expenses enable row level security;

drop policy if exists "Farmers can manage expenses for their own farms"
  on public.farm_expenses;

create policy "Farmers can manage expenses for their own farms"
  on public.farm_expenses
  for all
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.farms
      where farms.id = farm_expenses.farm_id
        and farms.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.farms
      where farms.id = farm_expenses.farm_id
        and farms.user_id = (select auth.uid())
    )
  );

grant select, insert, update, delete
  on table public.farm_expenses
  to authenticated;
