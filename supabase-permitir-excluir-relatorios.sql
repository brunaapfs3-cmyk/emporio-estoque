-- Permite que somente a administradora exclua relatórios diários e seus áudios.
-- Execute no SQL Editor do Supabase.

grant delete on table public.emporio_daily_reports to authenticated;

drop policy if exists "emporio admins delete daily reports" on public.emporio_daily_reports;
create policy "emporio admins delete daily reports"
on public.emporio_daily_reports
for delete
to authenticated
using (public.emporio_is_admin());

drop policy if exists "emporio admins delete daily report audio" on storage.objects;
create policy "emporio admins delete daily report audio"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'daily-reports'
  and public.emporio_is_admin()
);
