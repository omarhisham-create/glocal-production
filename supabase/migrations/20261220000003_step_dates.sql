-- Glocal Production: an optional date on each step.
alter table public.checklist_items add column due_date date;
grant insert (due_date) on public.checklist_items to authenticated;
grant update (due_date) on public.checklist_items to authenticated;
