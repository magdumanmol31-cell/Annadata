create table if not exists public.farms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  farm_name text not null,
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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint farms_user_id_farm_name_key unique (user_id, farm_name)
);

insert into public.farms (
  user_id,
  farm_name,
  pincode,
  state,
  district,
  taluka,
  village,
  farm_acres,
  soil_type,
  water_sources,
  crops,
  irrigation_method,
  created_at,
  updated_at
)
select
  profile.user_id,
  'Farm 1',
  profile.pincode,
  profile.state,
  profile.district,
  profile.taluka,
  profile.village,
  profile.farm_acres,
  profile.soil_type,
  profile.water_sources,
  profile.crops,
  profile.irrigation_method,
  profile.updated_at,
  profile.updated_at
from public.farmer_profiles as profile
where not exists (
  select 1
  from public.farms as farm
  where farm.user_id = profile.user_id
);

alter table public.farms enable row level security;

drop policy if exists "Farmers can manage their own farms"
  on public.farms;

create policy "Farmers can manage their own farms"
  on public.farms
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete
  on table public.farms
  to authenticated;
