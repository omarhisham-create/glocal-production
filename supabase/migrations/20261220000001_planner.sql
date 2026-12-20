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
