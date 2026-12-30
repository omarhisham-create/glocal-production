-- Limited series (Omar, 2026-12-30): set up once, a known number of episodes, then it ends
-- (e.g. Osama Munir in Ramadan). Works like an ongoing program (setup + episodes).
alter table public.shows add column limited boolean not null default false;
alter table public.shows add column planned_episodes integer check (planned_episodes between 1 and 200);
grant insert (limited, planned_episodes) on public.shows to authenticated;
grant update (limited, planned_episodes) on public.shows to authenticated;

update public.shows set ongoing = true, limited = true where name = 'Osama Munir';
