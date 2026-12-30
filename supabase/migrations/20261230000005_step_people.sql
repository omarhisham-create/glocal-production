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
