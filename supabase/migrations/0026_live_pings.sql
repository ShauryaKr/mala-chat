-- Live updates: when a follow, follow request, message request or block changes,
-- both people get a tiny "something changed" ping so their open screens reload.
-- The ping carries no data. Failures here never block the real change.

create or replace function public.ping_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, realtime
as $$
begin
  if p_user is null then return; end if;
  perform realtime.send(jsonb_build_object('t', extract(epoch from now())), 'ping', 'ping:' || p_user::text, false);
exception when others then
  null;
end;
$$;
revoke all on function public.ping_user(uuid) from public, anon, authenticated;

-- Trigger function: the two column names to ping are passed as trigger arguments.
create or replace function public.ping_pair()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  r jsonb := to_jsonb(coalesce(new, old));
begin
  perform public.ping_user((r ->> tg_argv[0])::uuid);
  perform public.ping_user((r ->> tg_argv[1])::uuid);
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function public.ping_pair() from public, anon, authenticated;

drop trigger if exists ping_follows on public.follows;
create trigger ping_follows after insert or delete on public.follows
  for each row execute function public.ping_pair('follower_id', 'followed_id');

drop trigger if exists ping_follow_requests on public.follow_requests;
create trigger ping_follow_requests after insert or delete on public.follow_requests
  for each row execute function public.ping_pair('requester_id', 'target_id');

drop trigger if exists ping_blocks on public.blocks;
create trigger ping_blocks after insert or delete on public.blocks
  for each row execute function public.ping_pair('blocker_id', 'blocked_id');

drop trigger if exists ping_conversations on public.conversations;
create trigger ping_conversations after insert or update of status on public.conversations
  for each row when (new.kind = 'direct') execute function public.ping_pair('user_a', 'user_b');
