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

-- ===== supabase/migrations/20261230000001_v2.sql =====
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

-- ===== supabase/migrations/20261230000002_files.sql =====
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

-- ===== supabase/migrations/20261230000003_request_undo.sql =====
-- Undo right after "Yes" or "Not now" on a request (within 30 minutes).
-- Undoing a yes removes the video it made, so it's only allowed while nothing on it is ticked.
create or replace function public.undo_request(req uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.video_requests;
begin
  if not public.can_edit() then
    raise exception 'Only Omar or Shahenda can do this' using errcode = '42501';
  end if;
  select * into r from public.video_requests where id = req for update;
  if r.id is null or r.status = 'waiting' or r.decided_at is null or r.decided_at < now() - interval '30 minutes' then
    raise exception 'Too late to undo that' using errcode = '22023';
  end if;
  if r.status = 'accepted' and r.task_id is not null then
    if exists (select 1 from public.checklist_items where task_id = r.task_id and done) then
      raise exception 'Someone already ticked a step on it: change the video instead' using errcode = '22023';
    end if;
    delete from public.tasks where id = r.task_id;
  end if;
  update public.video_requests set status = 'waiting', task_id = null, back_on = null,
    decided_by = null, decided_at = null where id = req;
end $$;
revoke execute on function public.undo_request(uuid) from anon, public;
grant execute on function public.undo_request(uuid) to authenticated;

-- ===== supabase/migrations/20261230000004_simpler_stages.sql =====
-- Glocal Production 2.0: simpler stages (Omar, 2026-12-30).
-- Pre-production keeps its steps, photos and files. Shooting (the "production" stage) and
-- Post-production have no steps: just who is on it and a due date (tasks.production_due / post_due).
-- "Published" is no longer a stage you work in; it only marks a video as done.

create table public.stage_people (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  stage public.production_stage not null check (stage in ('production', 'post')),
  profile_id uuid references public.profiles (id) on delete cascade,
  crew_id uuid references public.crew (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(profile_id, crew_id) = 1)
);
create unique index stage_people_one on public.stage_people (task_id, stage, coalesce(profile_id, crew_id));
create index stage_people_profile_idx on public.stage_people (profile_id) where profile_id is not null;

create trigger stage_people_touch_task after insert or update or delete on public.stage_people
  for each row execute function public.touch_task_from_checklist();

alter table public.stage_people enable row level security;
revoke all on public.stage_people from anon, authenticated;
grant select, delete on public.stage_people to authenticated;
grant insert (task_id, stage, profile_id, crew_id) on public.stage_people to authenticated;
grant all on public.stage_people to service_role;

create policy "team can see stage people" on public.stage_people
  for select to authenticated using (public.can_see_task(task_id));
create policy "editors add stage people" on public.stage_people
  for insert to authenticated with check (public.can_edit());
create policy "editors remove stage people" on public.stage_people
  for delete to authenticated using (public.can_edit());

alter publication supabase_realtime add table public.stage_people;

-- ---------- Move what's there ----------
-- People on Shooting / Post steps become the people on that stage.
insert into public.stage_people (task_id, stage, profile_id, crew_id)
select distinct task_id, stage, assignee_profile_id, assignee_crew_id
from public.checklist_items
where stage in ('production', 'post') and num_nonnulls(assignee_profile_id, assignee_crew_id) = 1
on conflict do nothing;

-- The stage's due date: keep it if set, otherwise the last step date in that stage.
update public.tasks t set production_due = coalesce(t.production_due,
  (select max(i.due_date) from public.checklist_items i where i.task_id = t.id and i.stage = 'production'));
update public.tasks t set post_due = coalesce(t.post_due,
  (select max(i.due_date) from public.checklist_items i where i.task_id = t.id and i.stage in ('post', 'published')));

-- Photos and files now only belong to Pre-production: keep any that were elsewhere, under Pre-production.
update public.task_images set stage = 'pre', item_id = null where stage in ('production', 'post', 'published');
update public.task_files set stage = 'pre', item_id = null where stage in ('production', 'post', 'published');

-- Steps only exist in Pre-production now.
delete from public.checklist_items where stage in ('production', 'post', 'published');
delete from public.template_steps where stage in ('production', 'post', 'published');

-- ===== supabase/migrations/20261230000005_step_people.sql =====
-- More than one person on a Pre-production step (Omar, 2026-12-30).
-- The old single assignee columns stay for now but the app uses step_people.
create table public.step_people (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  item_id uuid not null references public.checklist_items (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  crew_id uuid references public.crew (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(profile_id, crew_id) = 1)
);
create unique index step_people_one on public.step_people (item_id, coalesce(profile_id, crew_id));
create index step_people_profile_idx on public.step_people (profile_id) where profile_id is not null;

-- The step must belong to the task named.
create or replace function public.step_people_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.checklist_items where id = new.item_id and task_id = new.task_id) then
    raise exception 'That step is not on that video' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger step_people_check before insert or update on public.step_people
  for each row execute function public.step_people_check();
create trigger step_people_touch_task after insert or update or delete on public.step_people
  for each row execute function public.touch_task_from_checklist();

alter table public.step_people enable row level security;
revoke all on public.step_people from anon, authenticated;
grant select, delete on public.step_people to authenticated;
grant insert (task_id, item_id, profile_id, crew_id) on public.step_people to authenticated;
grant all on public.step_people to service_role;

create policy "team can see step people" on public.step_people
  for select to authenticated using (public.can_see_task(task_id));
create policy "editors add step people" on public.step_people
  for insert to authenticated with check (public.can_edit());
create policy "editors remove step people" on public.step_people
  for delete to authenticated using (public.can_edit());

alter publication supabase_realtime add table public.step_people;

-- Whoever is on a step now stays on it.
insert into public.step_people (task_id, item_id, profile_id, crew_id)
select task_id, id, assignee_profile_id, assignee_crew_id from public.checklist_items
where num_nonnulls(assignee_profile_id, assignee_crew_id) = 1
on conflict do nothing;

-- ===== supabase/migrations/20261230000006_ongoing.sql =====
-- Ongoing programs (Omar, 2026-12-30): a program can be ongoing (episodes) or one-time.
-- An ongoing program is set up once (scouting, locations, set-ups) and then gets
-- episodes that start at Shooting. The setup lives on one hidden task per program.
alter table public.shows add column ongoing boolean not null default false;
grant insert (ongoing) on public.shows to authenticated;
grant update (ongoing) on public.shows to authenticated;

alter table public.tasks add column is_setup boolean not null default false;
grant insert (is_setup) on public.tasks to authenticated;
create unique index tasks_one_setup_per_show on public.tasks (show_id) where is_setup;

update public.shows set ongoing = true
where brand = 'glocal_sports' or name in ('Minis', 'Business Class');

-- ===== supabase/migrations/20261230000007_limited_series.sql =====
-- Limited series (Omar, 2026-12-30): set up once, a known number of episodes, then it ends
-- (e.g. Osama Munir in Ramadan). Works like an ongoing program (setup + episodes).
alter table public.shows add column limited boolean not null default false;
alter table public.shows add column planned_episodes integer check (planned_episodes between 1 and 200);
grant insert (limited, planned_episodes) on public.shows to authenticated;
grant update (limited, planned_episodes) on public.shows to authenticated;

update public.shows set ongoing = true, limited = true where name = 'Osama Munir';

-- ===== supabase/migrations/20261231000001_suggestions.sql =====
-- Level 3 (Omar, 2026-12-31): Galal and Hossieny suggest; Omar or Shahenda accept or say no thanks.
-- A suggestion is a new step, the people on a step, a step's date, or a written note.
create type public.suggestion_kind as enum ('note', 'add_step', 'step_people', 'step_date');
create type public.suggestion_status as enum ('waiting', 'accepted', 'declined');

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  kind public.suggestion_kind not null,
  task_id uuid references public.tasks (id) on delete cascade,
  show_id uuid references public.shows (id) on delete cascade,
  item_id uuid references public.checklist_items (id) on delete cascade,
  body text check (body is null or length(body) between 1 and 2000),
  profile_ids uuid[] not null default '{}',
  crew_ids uuid[] not null default '{}',
  due_date date,
  by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status public.suggestion_status not null default 'waiting',
  reply text check (reply is null or length(reply) <= 500),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (task_id is not null or show_id is not null),
  check (kind <> 'note' or body is not null),
  check (kind <> 'add_step' or (task_id is not null and body is not null)),
  check (kind not in ('step_people', 'step_date') or item_id is not null)
);
create index suggestions_waiting_idx on public.suggestions (created_at) where status = 'waiting';

-- Fill task_id from the step, and check the step/task/show line up.
create or replace function public.suggestions_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.item_id is not null then
    select task_id into new.task_id from public.checklist_items where id = new.item_id;
  end if;
  if new.task_id is not null then
    select show_id into new.show_id from public.tasks where id = new.task_id;
  end if;
  return new;
end $$;
create trigger suggestions_check before insert on public.suggestions
  for each row execute function public.suggestions_check();

alter table public.suggestions enable row level security;
revoke all on public.suggestions from anon, authenticated;
grant select on public.suggestions to authenticated;
grant insert (kind, task_id, show_id, item_id, body, profile_ids, crew_ids, due_date) on public.suggestions to authenticated;
grant all on public.suggestions to service_role;

-- Omar and Shahenda see all; Galal and Hossieny see their own.
create policy "editors and authors see suggestions" on public.suggestions
  for select to authenticated using (public.can_edit() or by = auth.uid());
create policy "managers suggest" on public.suggestions
  for insert to authenticated with check (
    by = auth.uid() and public.my_access() in ('approve', 'suggest')
    and (task_id is null or public.can_see_task(task_id))
  );

alter publication supabase_realtime add table public.suggestions;

-- Accept (apply it) or say no thanks. Only Omar or Shahenda.
create or replace function public.decide_suggestion(sid uuid, accept boolean, reply text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.suggestions;
  new_item uuid;
  pos integer;
begin
  if not public.can_edit() then
    raise exception 'Only Omar or Shahenda can decide' using errcode = '42501';
  end if;
  select * into s from public.suggestions where id = sid and status = 'waiting' for update;
  if not found then raise exception 'That suggestion is not waiting' using errcode = '22023'; end if;

  if accept then
    if s.kind = 'add_step' then
      select coalesce(max(position), -1) + 1 into pos from public.checklist_items where task_id = s.task_id;
      insert into public.checklist_items (task_id, text, position, stage, due_date)
      values (s.task_id, left(s.body, 500), pos, 'pre', s.due_date) returning id into new_item;
      insert into public.step_people (task_id, item_id, profile_id)
        select s.task_id, new_item, p from unnest(s.profile_ids) p on conflict do nothing;
      insert into public.step_people (task_id, item_id, crew_id)
        select s.task_id, new_item, c from unnest(s.crew_ids) c on conflict do nothing;
    elsif s.kind = 'step_people' then
      delete from public.step_people where item_id = s.item_id;
      insert into public.step_people (task_id, item_id, profile_id)
        select s.task_id, s.item_id, p from unnest(s.profile_ids) p on conflict do nothing;
      insert into public.step_people (task_id, item_id, crew_id)
        select s.task_id, s.item_id, c from unnest(s.crew_ids) c on conflict do nothing;
    elsif s.kind = 'step_date' then
      update public.checklist_items set due_date = s.due_date where id = s.item_id;
    end if;
  end if;

  update public.suggestions set status = case when accept then 'accepted' else 'declined' end::public.suggestion_status,
    reply = left(nullif(btrim(decide_suggestion.reply), ''), 500), decided_by = auth.uid(), decided_at = now()
  where id = sid;
end $$;
revoke execute on function public.decide_suggestion(uuid, boolean, text) from anon, public;
grant execute on function public.decide_suggestion(uuid, boolean, text) to authenticated;
