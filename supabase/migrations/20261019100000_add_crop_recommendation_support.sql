alter table public.farms
  add column if not exists soil_report_path text;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'soil-reports',
  'soil-reports',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Farmers can upload their own soil reports"
  on storage.objects;

create policy "Farmers can upload their own soil reports"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'soil-reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Farmers can read their own soil reports"
  on storage.objects;

create policy "Farmers can read their own soil reports"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'soil-reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
