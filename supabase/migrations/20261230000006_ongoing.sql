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
