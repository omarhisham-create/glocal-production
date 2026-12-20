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
