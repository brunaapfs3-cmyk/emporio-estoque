-- EMPORIO - etapa 4: anexos XML/PDF de notas de compra
-- Execute uma vez no Supabase SQL Editor após as etapas 1, 2 e 3.
alter table public.emporio_purchases add column if not exists invoice_pdf_path text;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('emporio-notas','emporio-notas',false,15728640,array['application/pdf','application/xml','text/xml'])
on conflict (id) do update set public=false,file_size_limit=15728640,allowed_mime_types=array['application/pdf','application/xml','text/xml'];
drop policy if exists "emporio members read invoice pdfs" on storage.objects;
create policy "emporio members read invoice pdfs" on storage.objects for select to authenticated using (bucket_id='emporio-notas' and public.emporio_is_member());
drop policy if exists "emporio members upload invoice pdfs" on storage.objects;
create policy "emporio members upload invoice pdfs" on storage.objects for insert to authenticated with check (bucket_id='emporio-notas' and public.emporio_is_member());
drop policy if exists "emporio members update invoice pdfs" on storage.objects;
create policy "emporio members update invoice pdfs" on storage.objects for update to authenticated using (bucket_id='emporio-notas' and public.emporio_is_member()) with check (bucket_id='emporio-notas' and public.emporio_is_member());
