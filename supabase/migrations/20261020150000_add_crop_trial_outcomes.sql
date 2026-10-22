create table if not exists public.farm_crop_trials (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references public.farms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  crop_name text not null check (char_length(crop_name) between 1 and 100),
  season text not null check (season in ('Kharif', 'Rabi', 'Zaid')),
  planted_on date not null,
  harvested_on date,
  yield_amount numeric(12, 3) check (yield_amount >= 0),
  yield_unit text check (yield_unit in ('kg', 'quintal', 'tonne')),
  soil_n numeric,
  soil_p numeric,
  soil_k numeric,
  soil_ph numeric,
  soil_type text,
  water_sources text[] not null default '{}',
  irrigation_method text,
  farm_acres numeric(10, 2),
  village text,
  district text,
  state text,
  historical_temperature numeric,
  historical_humidity numeric,
  historical_rainfall numeric,
  created_at timestamptz not null default now(),
  check (harvested_on is null or harvested_on >= planted_on),
  check ((yield_amount is null) = (yield_unit is null)),
  check (yield_amount is null or harvested_on is not null)
);

create index if not exists farm_crop_trials_farm_planted_idx
  on public.farm_crop_trials (farm_id, planted_on desc);

alter table public.farm_crop_trials enable row level security;

drop policy if exists "Farmers can manage crop trials for their own farms"
  on public.farm_crop_trials;

create policy "Farmers can manage crop trials for their own farms"
  on public.farm_crop_trials
  for all
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.farms
      where farms.id = farm_crop_trials.farm_id
        and farms.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.farms
      where farms.id = farm_crop_trials.farm_id
        and farms.user_id = (select auth.uid())
    )
  );

grant select, insert, update, delete
  on table public.farm_crop_trials
  to authenticated;
