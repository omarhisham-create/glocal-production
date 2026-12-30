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
