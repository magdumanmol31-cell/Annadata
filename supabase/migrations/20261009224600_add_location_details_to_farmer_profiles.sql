create table if not exists public.farmer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pincode text,
  state text not null,
  district text not null,
  taluka text,
  village text not null,
  farm_acres numeric(10, 2) not null check (farm_acres > 0),
  soil_type text not null,
  water_sources text[] not null default '{}',
  crops text,
  irrigation_method text,
  updated_at timestamptz not null default now()
);

alter table public.farmer_profiles
  add column if not exists pincode text,
  add column if not exists taluka text;

alter table public.farmer_profiles enable row level security;

drop policy if exists "Farmers can manage their own profile"
  on public.farmer_profiles;

create policy "Farmers can manage their own profile"
  on public.farmer_profiles
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete
  on table public.farmer_profiles
  to authenticated;
