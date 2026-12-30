-- Glocal Production 2.0: who's who on the team, platform managers who see one
-- platform, Galal's approvals on steps, video requests, and Omar's ideas shelf.
-- Existing data stays: shows are programs, tasks are videos (a task with no
-- show is a standalone video), checklist items are steps.

-- ---------- Team: job title, what they can do, platform ----------
create type public.team_access as enum ('admin', 'edit', 'approve', 'suggest', 'head');

alter table public.profiles
  add column title text check (title is null or length(title) <= 80),
  add column access public.team_access,
  add column platform public.brand;

update public.profiles set access = case role
  when 'admin' then 'admin'::public.team_access
  when 'editor' then 'edit'::public.team_access
  else 'suggest'::public.team_access end;
alter table public.profiles alter column access set not null, alter column access set default 'suggest';

-- access decides role, so the old checks (can_edit, is_admin) keep working.
-- A platform manager must have a platform; nobody else has one.
alter table public.profiles add constraint profiles_head_platform
  check ((access = 'head') = (platform is not null) and (platform is null or platform <> 'general'));

create or replace function public.sync_role_from_access()
returns trigger language plpgsql as $$
begin
  -- Older screens change role directly: translate that into access.
  if tg_op = 'UPDATE' and new.role is distinct from old.role and new.access is not distinct from old.access then
    new.access := case new.role when 'admin' then 'admin'::public.team_access
                                when 'editor' then 'edit'::public.team_access
                                else case when old.access in ('admin', 'edit') then 'suggest'::public.team_access else old.access end end;
  end if;
  new.role := case new.access when 'admin' then 'admin'::public.app_role
                              when 'edit' then 'editor'::public.app_role
                              else 'viewer'::public.app_role end;
  if new.access <> 'head' then new.platform := null; end if;
  return new;
end $$;
create trigger profiles_a_sync_role before insert or update of access, platform, role on public.profiles
  for each row execute function public.sync_role_from_access();

-- Only an admin may change access, platform or title; the last admin stays.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.id <> old.id or new.email <> old.email or new.created_at <> old.created_at then
    if auth.uid() is not null then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
  end if;
  if new.role is distinct from old.role or new.access is distinct from old.access
     or new.platform is distinct from old.platform or new.title is distinct from old.title then
    if auth.uid() is not null and not public.is_admin() then
      raise exception 'Only admins can change who someone is' using errcode = '42501';
    end if;
    if old.role = 'admin' and new.role <> 'admin' and not exists (
      select 1 from public.profiles where role = 'admin' and id <> old.id
    ) then
      raise exception 'There must be at least one admin' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

grant update (title, access, platform) on public.profiles to authenticated;

-- New accounts: the admin's choice (access, platform, title) comes in
-- app_metadata, which users can't edit.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  a public.team_access;
  p public.brand;
begin
  perform pg_advisory_xact_lock(424242);
  if not exists (select 1 from public.profiles where role = 'admin') then
    a := 'admin';
  else
    a := coalesce(nullif(new.raw_app_meta_data ->> 'access', '')::public.team_access,
                  case new.raw_app_meta_data ->> 'role' when 'admin' then 'admin'::public.team_access
                    when 'editor' then 'edit'::public.team_access else 'suggest'::public.team_access end);
  end if;
  if a = 'head' then p := nullif(new.raw_app_meta_data ->> 'platform', '')::public.brand; end if;
  if a = 'head' and p is null then a := 'suggest'; end if;
  insert into public.profiles (id, email, full_name, access, platform, title)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''), a, p,
          nullif(new.raw_app_meta_data ->> 'title', ''));
  return new;
end $$;

-- The platform this user is limited to (null = sees everything).
create or replace function public.my_platform()
returns public.brand language sql stable security definer set search_path = public as $$
  select platform from public.profiles where id = auth.uid()
$$;
create or replace function public.my_access()
returns public.team_access language sql stable security definer set search_path = public as $$
  select access from public.profiles where id = auth.uid()
$$;
create or replace function public.can_see_brand(b public.brand)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and (platform is null or platform = b))
$$;
create or replace function public.can_see_task(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tasks k join public.profiles p on p.id = auth.uid()
                 where k.id = t and (p.platform is null or p.platform = k.brand))
$$;
revoke execute on function public.my_platform(), public.my_access(), public.can_see_brand(public.brand), public.can_see_task(uuid) from anon, public;
grant execute on function public.my_platform(), public.my_access(), public.can_see_brand(public.brand), public.can_see_task(uuid) to authenticated;

-- ---------- Platform managers see their own platform only ----------
drop policy "team can read shows" on public.shows;
create policy "team can read shows" on public.shows
  for select to authenticated using (public.can_see_brand(brand));
drop policy "team can read tasks" on public.tasks;
create policy "team can read tasks" on public.tasks
  for select to authenticated using (public.can_see_brand(brand));
drop policy "team can read checklist" on public.checklist_items;
create policy "team can read checklist" on public.checklist_items
  for select to authenticated using (public.can_see_task(task_id));
drop policy "team can read links" on public.task_links;
create policy "team can read links" on public.task_links
  for select to authenticated using (public.can_see_task(task_id));
drop policy "team can read assignees" on public.task_assignees;
create policy "team can read assignees" on public.task_assignees
  for select to authenticated using (public.can_see_task(task_id));
drop policy "team can read task crew" on public.task_crew;
create policy "team can read task crew" on public.task_crew
  for select to authenticated using (public.can_see_task(task_id));
drop policy "team can see pictures" on public.task_images;
create policy "team can see pictures" on public.task_images
  for select to authenticated using (public.can_see_task(task_id));
drop policy "team can view task pictures" on storage.objects;
create policy "team can view task pictures" on storage.objects
  for select to authenticated using (
    bucket_id = 'task-images' and public.my_role() is not null
    and (public.my_platform() is null or public.can_see_task(nullif(split_part(name, '/', 1), '')::uuid)));

-- ---------- Crew: job title, and open roles being hired ----------
alter table public.crew
  add column title text check (title is null or length(title) <= 80),
  add column hiring boolean not null default false;
grant update (title, hiring) on public.crew to authenticated;
grant insert (title, hiring) on public.crew to authenticated;

-- ---------- Galal's OK on a step ----------
create type public.approval_state as enum ('waiting', 'yes', 'change');
alter table public.checklist_items
  add column needs_approval boolean not null default false,
  add column approval public.approval_state,
  add column approval_note text check (approval_note is null or length(approval_note) <= 500),
  add column approved_by uuid references public.profiles (id) on delete set null,
  add column approved_at timestamptz;
grant insert (needs_approval) on public.checklist_items to authenticated;
grant update (needs_approval) on public.checklist_items to authenticated;

-- Ticking a step that needs an OK asks for it; unticking clears it.
create or replace function public.step_approval_flow()
returns trigger language plpgsql as $$
begin
  if not new.needs_approval then
    new.approval := null; new.approval_note := null; new.approved_by := null; new.approved_at := null;
  elsif tg_op = 'INSERT' then
    new.approval := case when new.done then 'waiting'::public.approval_state end;
  elsif new.done and not old.done then
    new.approval := 'waiting'; new.approval_note := null; new.approved_by := null; new.approved_at := null;
  elsif not new.done and old.done then
    new.approval := null; new.approved_by := null; new.approved_at := null;
  elsif new.needs_approval and not old.needs_approval and new.done then
    new.approval := 'waiting';
  end if;
  return new;
end $$;
create trigger checklist_approval_flow before insert or update on public.checklist_items
  for each row execute function public.step_approval_flow();

-- Only someone with "approve" access (Galal) says yes or asks for a change.
create or replace function public.decide_step(step uuid, decision public.approval_state, note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_access() is distinct from 'approve' then
    raise exception 'Only the approving manager can do this' using errcode = '42501';
  end if;
  if decision = 'waiting' then raise exception 'Pick yes or change' using errcode = '22023'; end if;
  update public.checklist_items set approval = decision,
    approval_note = case when decision = 'change' then left(nullif(btrim(note), ''), 500) end,
    approved_by = auth.uid(), approved_at = now()
  where id = step and needs_approval and done and approval = 'waiting';
  if not found then raise exception 'Nothing is waiting on that step' using errcode = '22023'; end if;
end $$;
revoke execute on function public.decide_step(uuid, public.approval_state, text) from anon, public;
grant execute on function public.decide_step(uuid, public.approval_state, text) to authenticated;

-- ---------- Video requests from platform managers ----------
create type public.request_status as enum ('waiting', 'accepted', 'not_now');
create table public.video_requests (
  id uuid primary key default gen_random_uuid(),
  brand public.brand not null check (brand <> 'general'),
  title text not null check (length(btrim(title)) between 1 and 200),
  format public.show_format not null,
  show_id uuid references public.shows (id) on delete set null,
  shoot_date date,
  publish_date date,
  notes text not null default '' check (length(notes) <= 2000),
  script_path text,
  questions_path text,
  requested_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status public.request_status not null default 'waiting',
  back_on date,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  task_id uuid references public.tasks (id) on delete set null,
  created_at timestamptz not null default now(),
  check (script_path is null or split_part(script_path, '/', 1) = requested_by::text),
  check (questions_path is null or split_part(questions_path, '/', 1) = requested_by::text)
);
create index video_requests_status_idx on public.video_requests (status, created_at);

alter table public.video_requests enable row level security;
revoke all on public.video_requests from anon, authenticated;
grant select on public.video_requests to authenticated;
grant insert (brand, title, format, show_id, shoot_date, publish_date, notes, script_path, questions_path)
  on public.video_requests to authenticated;
grant all on public.video_requests to service_role;

create policy "see requests for your platform" on public.video_requests
  for select to authenticated using (public.can_see_brand(brand));
create policy "ask for a video on your platform" on public.video_requests
  for insert to authenticated with check (requested_by = auth.uid() and public.can_see_brand(brand));

-- One yes from Omar or Shahenda (admin or edit) puts it in the plan.
create or replace function public.accept_request(req uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r public.video_requests;
  t uuid;
begin
  if not public.can_edit() then
    raise exception 'Only Omar or Shahenda can say yes' using errcode = '42501';
  end if;
  select * into r from public.video_requests where id = req for update;
  if r.id is null or r.status = 'accepted' then
    raise exception 'That request is gone or already in the plan' using errcode = '22023';
  end if;
  insert into public.tasks (title, brand, show_id, kind, stage, priority, due_date, production_due, notes)
  values (r.title, r.brand, r.show_id, 'production', 'pre', 'soon', r.publish_date, r.shoot_date, r.notes)
  returning id into t;
  update public.video_requests set status = 'accepted', task_id = t, decided_by = auth.uid(),
    decided_at = now(), back_on = null where id = req;
  return t;
end $$;

-- "Not now": stays waiting and comes back in a week. Nothing is rejected.
create or replace function public.not_now_request(req uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit() then
    raise exception 'Only Omar or Shahenda can do this' using errcode = '42501';
  end if;
  update public.video_requests set status = 'not_now', back_on = current_date + 7,
    decided_by = auth.uid(), decided_at = now() where id = req and status <> 'accepted';
  if not found then raise exception 'That request is gone or already in the plan' using errcode = '22023'; end if;
end $$;
revoke execute on function public.accept_request(uuid), public.not_now_request(uuid) from anon, public;
grant execute on function public.accept_request(uuid), public.not_now_request(uuid) to authenticated;

-- Script and question files: private bucket, under <requester id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('request-files', 'request-files', false, 10485760)
on conflict (id) do nothing;

create policy "upload your own request files" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'request-files' and split_part(name, '/', 1) = auth.uid()::text);
create policy "see request files" on storage.objects
  for select to authenticated using (
    bucket_id = 'request-files' and (split_part(name, '/', 1) = auth.uid()::text or public.my_platform() is null));

-- ---------- Omar's ideas shelf ----------
create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  text text not null check (length(btrim(text)) between 1 and 500),
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.ideas enable row level security;
revoke all on public.ideas from anon, authenticated;
grant select, delete on public.ideas to authenticated;
grant insert (text) on public.ideas to authenticated;
grant all on public.ideas to service_role;
create policy "admins keep ideas" on public.ideas for select to authenticated using (public.is_admin());
create policy "admins add ideas" on public.ideas for insert to authenticated with check (public.is_admin());
create policy "admins remove ideas" on public.ideas for delete to authenticated using (public.is_admin());

alter publication supabase_realtime add table public.video_requests;
