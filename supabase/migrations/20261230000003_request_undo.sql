-- Undo right after "Yes" or "Not now" on a request (within 30 minutes).
-- Undoing a yes removes the video it made, so it's only allowed while nothing on it is ticked.
create or replace function public.undo_request(req uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.video_requests;
begin
  if not public.can_edit() then
    raise exception 'Only Omar or Shahenda can do this' using errcode = '42501';
  end if;
  select * into r from public.video_requests where id = req for update;
  if r.id is null or r.status = 'waiting' or r.decided_at is null or r.decided_at < now() - interval '30 minutes' then
    raise exception 'Too late to undo that' using errcode = '22023';
  end if;
  if r.status = 'accepted' and r.task_id is not null then
    if exists (select 1 from public.checklist_items where task_id = r.task_id and done) then
      raise exception 'Someone already ticked a step on it: change the video instead' using errcode = '22023';
    end if;
    delete from public.tasks where id = r.task_id;
  end if;
  update public.video_requests set status = 'waiting', task_id = null, back_on = null,
    decided_by = null, decided_at = null where id = req;
end $$;
revoke execute on function public.undo_request(uuid) from anon, public;
grant execute on function public.undo_request(uuid) to authenticated;
