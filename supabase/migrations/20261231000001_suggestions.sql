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
