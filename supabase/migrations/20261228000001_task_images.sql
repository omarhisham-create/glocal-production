-- Glocal Production: pictures on tasks, per stage (pre-production, production, post, published).
-- Files live in the private "task-images" storage bucket under <task id>/<file id>.<ext>.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-images', 'task-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create table public.task_images (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  stage public.production_stage, -- null on tasks without stages
  path text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|gif)$'),
  name text check (name is null or length(name) <= 200),
  width integer,
  height integer,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (split_part(path, '/', 1) = task_id::text)
);
create index task_images_task_idx on public.task_images (task_id, created_at);

create trigger task_images_touch_task after insert or update or delete on public.task_images
  for each row execute function public.touch_task_from_checklist();

alter table public.task_images enable row level security;
grant select, delete on public.task_images to authenticated;
grant insert (task_id, stage, path, name, width, height) on public.task_images to authenticated;
grant all on public.task_images to service_role;
revoke all on public.task_images from anon;

create policy "team can see pictures" on public.task_images
  for select to authenticated using (public.my_role() is not null);
create policy "editors add pictures" on public.task_images
  for insert to authenticated with check (public.can_edit());
create policy "editors remove pictures" on public.task_images
  for delete to authenticated using (public.can_edit());

-- The files themselves: same rules.
create policy "team can view task pictures" on storage.objects
  for select to authenticated using (bucket_id = 'task-images' and public.my_role() is not null);
create policy "editors upload task pictures" on storage.objects
  for insert to authenticated with check (bucket_id = 'task-images' and public.can_edit());
create policy "editors delete task pictures" on storage.objects
  for delete to authenticated using (bucket_id = 'task-images' and public.can_edit());

alter publication supabase_realtime add table public.task_images;
