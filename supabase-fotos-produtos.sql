-- Fotos dos produtos e permissões seguras do armazenamento do Empório
alter table public.emporio_products add column if not exists image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('emporio-produtos', 'emporio-produtos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=5242880,
allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Emporio produtos public read" on storage.objects;
create policy "Emporio produtos public read" on storage.objects for select using (bucket_id='emporio-produtos');
drop policy if exists "Emporio membros upload produtos" on storage.objects;
create policy "Emporio membros upload produtos" on storage.objects for insert to authenticated
with check (bucket_id='emporio-produtos' and public.emporio_is_member());
drop policy if exists "Emporio membros update produtos" on storage.objects;
create policy "Emporio membros update produtos" on storage.objects for update to authenticated
using (bucket_id='emporio-produtos' and public.emporio_is_member())
with check (bucket_id='emporio-produtos' and public.emporio_is_member());
drop policy if exists "Emporio membros delete produtos" on storage.objects;
create policy "Emporio membros delete produtos" on storage.objects for delete to authenticated
using (bucket_id='emporio-produtos' and public.emporio_is_member());
