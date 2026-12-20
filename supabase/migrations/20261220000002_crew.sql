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
