-- Glocal Production: full database setup. Paste all of this into Supabase > SQL Editor and click Run.
-- Generated from supabase/migrations by scripts/build-setup-sql.sh. Do not edit by hand.

-- ===== supabase/migrations/20261214000001_schema.sql =====
-- Glocal Production: schema, permissions (row-level security) and helpers.

-- ---------- Types ----------
create type public.app_role as enum ('admin', 'editor', 'viewer');
create type public.brand as enum ('glocal', 'glocal_sports', 'glocal_plus', 'general');
create type public.show_format as enum ('short', 'long');
create type public.show_status as enum ('idea', 'in_development', 'in_production', 'on_air', 'paused');
create type public.task_status as enum ('todo', 'in_progress', 'done');

-- ---------- Tables ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role public.app_role not null default 'viewer',
  language text not null default 'en' check (language in ('en', 'ar')),
  created_at timestamptz not null default now()
);

create table public.shows (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  brand public.brand not null,
  format public.show_format not null,
  status public.show_status not null default 'idea',
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  brand public.brand not null,
  show_id uuid references public.shows (id) on delete set null,
  status public.task_status not null default 'todo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_show_id_idx on public.tasks (show_id);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  text text not null check (length(btrim(text)) > 0),
  done boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index checklist_items_task_id_idx on public.checklist_items (task_id, position);

-- ---------- Timestamps (system only) ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.created_at := old.created_at; -- created_at can never be edited
  return new;
end $$;

create trigger shows_updated_at before update on public.shows
  for each row execute function public.set_updated_at();
create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

-- Ticking/adding checklist items counts as an update to the task.
create or replace function public.touch_task_from_checklist()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.tasks set updated_at = now()
   where id = coalesce(new.task_id, old.task_id);
  return null;
end $$;
create trigger checklist_touch_task after insert or update or delete on public.checklist_items
  for each row execute function public.touch_task_from_checklist();

-- ---------- Role helpers ----------
create or replace function public.my_role()
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin', 'editor') from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false)
$$;

-- ---------- New user -> profile ----------
-- The very first account becomes Admin. Everyone after that gets the role the
-- Admin chose when inviting them (stored by the server in app_metadata,
-- which users cannot edit), or Viewer if none was set.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.app_role;
begin
  perform pg_advisory_xact_lock(424242);
  if not exists (select 1 from public.profiles where role = 'admin') then
    r := 'admin';
  else
    r := coalesce(nullif(new.raw_app_meta_data ->> 'role', '')::public.app_role, 'viewer');
  end if;
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''), r);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep profile email in sync if it changes.
create or replace function public.handle_user_email_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function public.handle_user_email_change();

-- Only Admins may change roles, and the last Admin can never be demoted.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.id <> old.id or new.email <> old.email or new.created_at <> old.created_at then
    if auth.uid() is not null then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
  end if;
  if new.role <> old.role then
    if auth.uid() is not null and not public.is_admin() then
      raise exception 'Only admins can change roles' using errcode = '42501';
    end if;
    if old.role = 'admin' and not exists (
      select 1 from public.profiles where role = 'admin' and id <> old.id
    ) then
      raise exception 'There must be at least one admin' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ---------- Row-level security ----------
alter table public.profiles enable row level security;
alter table public.shows enable row level security;
alter table public.tasks enable row level security;
alter table public.checklist_items enable row level security;

-- Explicit table privileges (don't rely on the project's default grants).
grant usage on schema public to authenticated, service_role;
grant select on public.profiles, public.shows, public.tasks, public.checklist_items to authenticated;
grant delete on public.shows, public.tasks, public.checklist_items to authenticated;
grant all on public.profiles, public.shows, public.tasks, public.checklist_items to service_role;

-- Nobody who is logged out can see anything.
revoke all on public.profiles, public.shows, public.tasks, public.checklist_items from anon;

-- Profiles: every team member can see the team; you can edit your own
-- name/language; Admins can edit anyone (role changes checked by trigger above).
-- Creating and deleting profiles only happens through the server.
revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name, language, role) on public.profiles to authenticated;

create policy "team can read profiles" on public.profiles
  for select to authenticated using (public.my_role() is not null);
create policy "update own profile or admin" on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Shows / tasks / checklist: everyone on the team reads; Admin + Editor write.
create policy "team can read shows" on public.shows
  for select to authenticated using (public.my_role() is not null);
create policy "editors insert shows" on public.shows
  for insert to authenticated with check (public.can_edit());
create policy "editors update shows" on public.shows
  for update to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "editors delete shows" on public.shows
  for delete to authenticated using (public.can_edit());

create policy "team can read tasks" on public.tasks
  for select to authenticated using (public.my_role() is not null);
create policy "editors insert tasks" on public.tasks
  for insert to authenticated with check (public.can_edit());
create policy "editors update tasks" on public.tasks
  for update to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "editors delete tasks" on public.tasks
  for delete to authenticated using (public.can_edit());

create policy "team can read checklist" on public.checklist_items
  for select to authenticated using (public.my_role() is not null);
create policy "editors insert checklist" on public.checklist_items
  for insert to authenticated with check (public.can_edit());
create policy "editors update checklist" on public.checklist_items
  for update to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "editors delete checklist" on public.checklist_items
  for delete to authenticated using (public.can_edit());

-- Timestamps are system-only: clients can't write them.
revoke insert, update on public.tasks, public.shows, public.checklist_items from authenticated;
grant insert (title, brand, show_id, status) on public.tasks to authenticated;
grant update (title, brand, show_id, status) on public.tasks to authenticated;
grant insert (name, brand, format, status, description) on public.shows to authenticated;
grant update (name, brand, format, status, description) on public.shows to authenticated;
grant insert (task_id, text, done, position) on public.checklist_items to authenticated;
grant update (text, done, position) on public.checklist_items to authenticated;

-- Helper functions are callable by logged-in users only.
revoke execute on function public.my_role(), public.can_edit(), public.is_admin() from public, anon;
grant execute on function public.my_role(), public.can_edit(), public.is_admin() to authenticated;

-- ---------- Live updates ----------
alter publication supabase_realtime add table public.shows, public.tasks, public.checklist_items, public.profiles;

-- ===== supabase/migrations/20261214000002_seed.sql =====
-- Starting data for The Glocal. Runs once, when the database is first set up.
-- Show statuses/formats that weren't specified are set to sensible defaults and
-- can be changed in the app.
do $$
declare
  s_minis uuid; s_osama uuid; s_business uuid;
  s_ieqaf uuid; s_hessa uuid;
  t uuid;
begin
  if exists (select 1 from public.shows) or exists (select 1 from public.tasks) then
    return; -- already has data, don't seed again
  end if;

  insert into public.shows (name, brand, format, status) values ('Minis', 'glocal', 'short', 'in_production') returning id into s_minis;
  insert into public.shows (name, brand, format, status, description) values ('Osama Munir', 'glocal', 'long', 'in_development', 'Ramadan show') returning id into s_osama;
  insert into public.shows (name, brand, format, status, description) values ('Business Class', 'glocal', 'short', 'in_development', 'LinkedIn') returning id into s_business;
  insert into public.shows (name, brand, format, status) values ('Big long-format show', 'glocal', 'long', 'idea');
  insert into public.shows (name, brand, format, status) values ('Long-format podcast', 'glocal_sports', 'long', 'in_development');
  insert into public.shows (name, brand, format, status) values ('إيقاف مؤقت', 'glocal_sports', 'short', 'in_development') returning id into s_ieqaf;
  insert into public.shows (name, brand, format, status) values ('حصة ألعاب', 'glocal_sports', 'short', 'in_development') returning id into s_hessa;

  -- Tasks are inserted with increasing timestamps so the board shows them in this order.
  insert into public.tasks (title, brand, show_id, created_at) values ('Hire Content Producer & Reel Creator', 'general', null, now() - interval '7 min') returning id into t;
  insert into public.checklist_items (task_id, text, position) values (t, 'Content Producer', 0), (t, 'Reel Creator', 1);

  insert into public.tasks (title, brand, show_id, created_at) values ('Scout studios for long-format shows', 'general', null, now() - interval '6 min');
  insert into public.tasks (title, brand, show_id, created_at) values ('In-house setup for إيقاف مؤقت', 'glocal_sports', s_ieqaf, now() - interval '5 min');
  insert into public.tasks (title, brand, show_id, created_at) values ('Scout shooting places for حصة ألعاب', 'glocal_sports', s_hessa, now() - interval '4 min');

  insert into public.tasks (title, brand, show_id, created_at) values ('Upgrade Minis', 'glocal', s_minis, now() - interval '3 min') returning id into t;
  insert into public.checklist_items (task_id, text, position) values (t, 'Ideas', 0), (t, 'Casting sheet', 1), (t, 'Shoot December Minis', 2);

  insert into public.tasks (title, brand, show_id, created_at) values ('Osama Munir Ramadan show presentation', 'glocal', s_osama, now() - interval '2 min');

  insert into public.tasks (title, brand, show_id, created_at) values ('Write 8 Business Class episodes', 'glocal', s_business, now() - interval '1 min') returning id into t;
  insert into public.checklist_items (task_id, text, position) values (t, 'Episodes 1–4 (January)', 0), (t, 'Episodes 5–8 (Ramadan)', 1);
end $$;

-- ===== supabase/migrations/20261220000001_planner.sql =====
-- Glocal Production: creative planner.
-- Adds production stages (pre-production, production, post-production, published),
-- priority, due dates, notes, links and the people on each task.
-- Safe to run on a project that already has tasks: existing tasks are moved into the new shape.

-- ---------- Types ----------
create type public.production_stage as enum ('pre', 'production', 'post', 'published');
create type public.task_priority as enum ('now', 'soon', 'later');
create type public.task_kind as enum ('production', 'simple');

-- ---------- Tasks: new details ----------
alter table public.tasks
  add column kind public.task_kind not null default 'production',
  add column stage public.production_stage not null default 'pre',
  add column priority public.task_priority not null default 'soon',
  add column due_date date,
  add column pre_due date,
  add column production_due date,
  add column post_due date,
  add column notes text not null default '' check (length(notes) <= 20000);
create index tasks_due_date_idx on public.tasks (due_date);

-- Steps belong to a stage on production tasks (null on simple tasks).
alter table public.checklist_items add column stage public.production_stage;

-- Existing tasks: general jobs (hiring, scouting studios) stay simple checklists;
-- everything else becomes a production task at the stage matching its old status.
update public.tasks set kind = 'simple' where brand = 'general';
update public.tasks
   set stage = case status when 'done' then 'published'::public.production_stage
                           when 'in_progress' then 'production'::public.production_stage
                           else 'pre'::public.production_stage end
 where kind = 'production';
update public.checklist_items c set stage = 'pre'
  from public.tasks t
 where t.id = c.task_id and t.kind = 'production' and c.stage is null;

-- ---------- Links and references ----------
create table public.task_links (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  url text not null check (url ~* '^https?://' and length(url) <= 2000),
  title text check (title is null or length(title) <= 300),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index task_links_task_id_idx on public.task_links (task_id, position);

-- ---------- Who's on it ----------
create table public.task_assignees (
  task_id uuid not null references public.tasks (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, profile_id)
);
create index task_assignees_profile_idx on public.task_assignees (profile_id);

-- Changing links or people counts as an update to the task.
create trigger task_links_touch_task after insert or update or delete on public.task_links
  for each row execute function public.touch_task_from_checklist();
create trigger task_assignees_touch_task after insert or update or delete on public.task_assignees
  for each row execute function public.touch_task_from_checklist();

-- ---------- Permissions ----------
alter table public.task_links enable row level security;
alter table public.task_assignees enable row level security;

grant select, delete on public.task_links, public.task_assignees to authenticated;
grant all on public.task_links, public.task_assignees to service_role;
revoke all on public.task_links, public.task_assignees from anon;
revoke insert, update on public.task_links, public.task_assignees from authenticated;
grant insert (task_id, url, title, position) on public.task_links to authenticated;
grant update (url, title, position) on public.task_links to authenticated;
grant insert (task_id, profile_id) on public.task_assignees to authenticated;

create policy "team can read links" on public.task_links
  for select to authenticated using (public.my_role() is not null);
create policy "editors insert links" on public.task_links
  for insert to authenticated with check (public.can_edit());
create policy "editors update links" on public.task_links
  for update to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "editors delete links" on public.task_links
  for delete to authenticated using (public.can_edit());

create policy "team can read assignees" on public.task_assignees
  for select to authenticated using (public.my_role() is not null);
create policy "editors insert assignees" on public.task_assignees
  for insert to authenticated with check (public.can_edit());
create policy "editors delete assignees" on public.task_assignees
  for delete to authenticated using (public.can_edit());

-- New task and step columns are writable by Admins and Editors (row policies above still apply).
grant insert (kind, stage, priority, due_date, pre_due, production_due, post_due, notes) on public.tasks to authenticated;
grant update (kind, stage, priority, due_date, pre_due, production_due, post_due, notes) on public.tasks to authenticated;
grant insert (stage) on public.checklist_items to authenticated;
grant update (stage) on public.checklist_items to authenticated;

-- ---------- Live updates ----------
alter publication supabase_realtime add table public.task_links, public.task_assignees;

-- ===== supabase/migrations/20261220000002_crew.sql =====
-- Glocal Production: people without an account (crew, hosts, freelancers), and a person per step.
-- They can be put on tasks ("Who's on it") but can't sign in.

create table public.crew (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index crew_name_unique on public.crew (lower(btrim(name)));

create table public.task_crew (
  task_id uuid not null references public.tasks (id) on delete cascade,
  crew_id uuid not null references public.crew (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, crew_id)
);
create index task_crew_crew_idx on public.task_crew (crew_id);

create trigger task_crew_touch_task after insert or update or delete on public.task_crew
  for each row execute function public.touch_task_from_checklist();

alter table public.crew enable row level security;
alter table public.task_crew enable row level security;

grant select, delete on public.crew, public.task_crew to authenticated;
grant all on public.crew, public.task_crew to service_role;
revoke all on public.crew, public.task_crew from anon;
revoke insert, update on public.crew, public.task_crew from authenticated;
grant insert (name) on public.crew to authenticated;
grant update (name) on public.crew to authenticated;
grant insert (task_id, crew_id) on public.task_crew to authenticated;

create policy "team can read crew" on public.crew
  for select to authenticated using (public.my_role() is not null);
create policy "editors add crew" on public.crew
  for insert to authenticated with check (public.can_edit());
create policy "editors rename crew" on public.crew
  for update to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "editors remove crew" on public.crew
  for delete to authenticated using (public.can_edit());

create policy "team can read task crew" on public.task_crew
  for select to authenticated using (public.my_role() is not null);
create policy "editors put crew on tasks" on public.task_crew
  for insert to authenticated with check (public.can_edit());
create policy "editors take crew off tasks" on public.task_crew
  for delete to authenticated using (public.can_edit());

alter publication supabase_realtime add table public.crew, public.task_crew;

-- ---------- Each step can have its own person (team member or crew) ----------
alter table public.checklist_items
  add column assignee_profile_id uuid references public.profiles (id) on delete set null,
  add column assignee_crew_id uuid references public.crew (id) on delete set null,
  add constraint checklist_items_one_assignee check (num_nonnulls(assignee_profile_id, assignee_crew_id) <= 1);
grant insert (assignee_profile_id, assignee_crew_id) on public.checklist_items to authenticated;
grant update (assignee_profile_id, assignee_crew_id) on public.checklist_items to authenticated;

-- ===== supabase/migrations/20261220000003_step_dates.sql =====
-- Glocal Production: an optional date on each step.
alter table public.checklist_items add column due_date date;
grant insert (due_date) on public.checklist_items to authenticated;
grant update (due_date) on public.checklist_items to authenticated;

-- ===== supabase/migrations/20261220000004_templates.sql =====
-- Glocal Production: step templates.
-- A template is a reusable list of steps per stage. Each step can say how many days
-- before the task's due date it should be done; those step dates follow the due date.

create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  format public.show_format, -- suggested for shows of this format
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.template_steps (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.task_templates (id) on delete cascade,
  stage public.production_stage not null check (stage <> 'published'),
  text text not null check (length(btrim(text)) between 1 and 500),
  days_before_due integer check (days_before_due between 0 and 365),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index template_steps_template_idx on public.template_steps (template_id, position);

-- Steps made from a template remember their offset, so their date follows the due date.
alter table public.checklist_items
  add column days_before_due integer check (days_before_due between 0 and 365);
grant insert (days_before_due) on public.checklist_items to authenticated;
grant update (days_before_due) on public.checklist_items to authenticated;

create or replace function public.shift_step_dates()
returns trigger language plpgsql set search_path = public as $$
begin
  update public.checklist_items
     set due_date = case when new.due_date is null then null else new.due_date - days_before_due end
   where task_id = new.id and days_before_due is not null;
  return null;
end $$;
create trigger tasks_shift_step_dates after update of due_date on public.tasks
  for each row when (old.due_date is distinct from new.due_date)
  execute function public.shift_step_dates();

-- Everyone on the team can use templates; only Admins change them.
alter table public.task_templates enable row level security;
alter table public.template_steps enable row level security;
grant select, insert, update, delete on public.task_templates, public.template_steps to authenticated;
grant all on public.task_templates, public.template_steps to service_role;
revoke all on public.task_templates, public.template_steps from anon;

create policy "team can read templates" on public.task_templates
  for select to authenticated using (public.my_role() is not null);
create policy "admins add templates" on public.task_templates
  for insert to authenticated with check (public.is_admin());
create policy "admins change templates" on public.task_templates
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins remove templates" on public.task_templates
  for delete to authenticated using (public.is_admin());

create policy "team can read template steps" on public.template_steps
  for select to authenticated using (public.my_role() is not null);
create policy "admins add template steps" on public.template_steps
  for insert to authenticated with check (public.is_admin());
create policy "admins change template steps" on public.template_steps
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins remove template steps" on public.template_steps
  for delete to authenticated using (public.is_admin());

alter publication supabase_realtime add table public.task_templates, public.template_steps;

-- Starting templates (edit them on the Templates page).
with t as (
  insert into public.task_templates (name, format, position) values ('Long episode', 'long', 0) returning id
)
insert into public.template_steps (template_id, stage, text, days_before_due, position)
select t.id, s.stage::public.production_stage, s.text, s.days, s.pos from t, (values
  ('pre', 'Idea & outline', 12, 0),
  ('pre', 'Script', 10, 1),
  ('pre', 'Book guest / host', 9, 2),
  ('pre', 'Book studio or location', 8, 3),
  ('pre', 'Shooting list', 7, 4),
  ('production', 'Shoot', 6, 5),
  ('post', 'Rough cut', 4, 6),
  ('post', 'Final edit, colour & sound', 2, 7),
  ('post', 'Arabic subtitles', 1, 8),
  ('post', 'Thumbnail & title', 1, 9),
  ('post', 'Final check', 0, 10)
) as s(stage, text, days, pos);

with t as (
  insert into public.task_templates (name, format, position) values ('Short / Reel', 'short', 1) returning id
)
insert into public.template_steps (template_id, stage, text, days_before_due, position)
select t.id, s.stage::public.production_stage, s.text, s.days, s.pos from t, (values
  ('pre', 'Hook & script', 5, 0),
  ('pre', 'Shot list', 4, 1),
  ('production', 'Shoot', 3, 2),
  ('post', 'Edit', 2, 3),
  ('post', 'Subtitles', 1, 4),
  ('post', 'Cover', 1, 5),
  ('post', 'Caption & hashtags', 0, 6)
) as s(stage, text, days, pos);

-- ===== supabase/migrations/20261228000001_task_images.sql =====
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
