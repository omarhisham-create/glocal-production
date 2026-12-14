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
