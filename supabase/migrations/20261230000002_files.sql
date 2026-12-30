-- Glocal Production 2.0: details and files on each step, files on each stage.
-- Files (PDF, scripts, documents, spreadsheets, slides, audio) live in the private "task-files" bucket under <task id>/<file id>.<ext>.
-- Photos keep using "task-images" (they are shrunk in the browser first); they can now belong to a step too.

-- ---------- Step details ----------
alter table public.checklist_items
  add column note text not null default '' check (length(note) <= 4000);
grant insert (note) on public.checklist_items to authenticated;
grant update (note) on public.checklist_items to authenticated;

-- decide_step's "note" argument now has the same name as the column: say which one we mean.
create or replace function public.decide_step(step uuid, decision public.approval_state, note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_access() is distinct from 'approve' then
    raise exception 'Only the approving manager can do this' using errcode = '42501';
  end if;
  if decision = 'waiting' then raise exception 'Pick yes or change' using errcode = '22023'; end if;
  update public.checklist_items set approval = decision,
    approval_note = case when decision = 'change' then left(nullif(btrim(decide_step.note), ''), 500) end,
    approved_by = auth.uid(), approved_at = now()
  where id = step and needs_approval and done and approval = 'waiting';
  if not found then raise exception 'Nothing is waiting on that step' using errcode = '22023'; end if;
end $$;

-- ---------- Photos on a step ----------
alter table public.task_images
  add column item_id uuid references public.checklist_items (id) on delete cascade;
grant insert (item_id) on public.task_images to authenticated;
create index task_images_item_idx on public.task_images (item_id) where item_id is not null;

-- ---------- Files ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-files', 'task-files', false, 26214400, array[
  'application/pdf',
  'text/plain', 'text/csv', 'application/rtf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet', 'application/vnd.oasis.opendocument.presentation',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/zip', 'application/octet-stream'
])
on conflict (id) do nothing;

create table public.task_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  item_id uuid references public.checklist_items (id) on delete cascade,
  stage public.production_stage,
  path text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{1,8}$'),
  name text not null check (length(name) between 1 and 200),
  size bigint,
  mime text,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (split_part(path, '/', 1) = task_id::text)
);
create index task_files_task_idx on public.task_files (task_id, created_at);

create trigger task_files_touch_task after insert or update or delete on public.task_files
  for each row execute function public.touch_task_from_checklist();

alter table public.task_files enable row level security;
revoke all on public.task_files from anon, authenticated;
grant select, delete on public.task_files to authenticated;
grant insert (task_id, item_id, stage, path, name, size, mime) on public.task_files to authenticated;
grant all on public.task_files to service_role;

create policy "team can see files" on public.task_files
  for select to authenticated using (public.can_see_task(task_id));
create policy "editors add files" on public.task_files
  for insert to authenticated with check (public.can_edit());
create policy "editors remove files" on public.task_files
  for delete to authenticated using (public.can_edit());

create policy "team can view task files" on storage.objects
  for select to authenticated using (
    bucket_id = 'task-files' and public.my_role() is not null
    and public.can_see_task(nullif(split_part(name, '/', 1), '')::uuid));
create policy "editors upload task files" on storage.objects
  for insert to authenticated with check (bucket_id = 'task-files' and public.can_edit());
create policy "editors delete task files" on storage.objects
  for delete to authenticated using (bucket_id = 'task-files' and public.can_edit());

alter publication supabase_realtime add table public.task_files;
