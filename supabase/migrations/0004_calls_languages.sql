-- More languages: Spanish, French, Chinese (Mandarin).
alter domain public.lang_code drop constraint lang_code_check;
alter domain public.lang_code add constraint lang_code_check
  check (value in ('en','hi','bn','te','mr','ta','gu','kn','ml','pa','es','fr','zh'));

-- Voice calls. The app can only change a call through the functions below,
-- so nobody can fake who answered or rewrite call history.
alter table public.calls add column answered_at timestamptz;
revoke insert, update on public.calls from authenticated;
drop policy "start calls" on public.calls;
drop policy "update own calls" on public.calls;
create index on public.calls (conversation_id, created_at desc);
create index on public.calls (caller_id, created_at desc);

-- Starts ringing. If this chat already has a live call, returns that one.
create function public.start_call(p_conversation uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare found_id uuid;
begin
  if auth.uid() is null or not public.can_send(p_conversation) then
    raise exception 'You can’t call this person.';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_conversation::text));
  -- Close calls that were left open (app closed, network lost).
  update public.calls set status = 'missed', ended_at = now()
    where conversation_id = p_conversation and status = 'ringing'
      and created_at < now() - interval '45 seconds';
  update public.calls set status = 'ended', ended_at = answered_at
    where conversation_id = p_conversation and status = 'active'
      and answered_at < now() - interval '4 hours';
  select id into found_id from public.calls
    where conversation_id = p_conversation and status in ('ringing','active') limit 1;
  if found_id is not null then return found_id; end if;
  if (select count(*) from public.calls
      where caller_id = auth.uid() and created_at > now() - interval '1 minute') >= 5 then
    raise exception 'Too many calls. Wait a minute.';
  end if;
  insert into public.calls (conversation_id, caller_id)
    values (p_conversation, auth.uid()) returning id into found_id;
  return found_id;
end;
$$;

-- Only the person being called can answer, and only while it is still ringing.
create function public.answer_call(p_call uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.calls set status = 'active', answered_at = now()
    where id = p_call and status = 'ringing' and caller_id <> auth.uid()
      and created_at > now() - interval '60 seconds'
      and public.can_send(conversation_id);
  return found;
end;
$$;

-- Hang up, cancel or decline.
create function public.end_call(p_call uuid) returns void
language sql security definer set search_path = '' as $$
  update public.calls set
    status = case when status = 'active' then 'ended'
                  when caller_id = auth.uid() then 'missed'
                  else 'declined' end,
    ended_at = now()
  where id = p_call and status in ('ringing','active') and public.is_member(conversation_id);
$$;

-- The call ringing for me right now, if any.
create function public.incoming_call() returns uuid
language sql stable set search_path = '' as $$
  select id from public.calls
  where status = 'ringing' and caller_id <> auth.uid()
    and created_at > now() - interval '45 seconds'
  order by created_at desc limit 1;
$$;

-- Call history, or one call. Runs with the caller's permissions (RLS applies).
create function public.call_list(p_call uuid default null)
returns table (call_id uuid, conversation_id uuid, name text, avatar_path text,
  outgoing boolean, status text, started_at timestamptz, seconds int)
language sql stable set search_path = '' as $$
  select k.id, c.id, p.display_name, p.avatar_path, k.caller_id = auth.uid(),
    case when k.status = 'ringing' and k.created_at < now() - interval '45 seconds'
         then 'missed' else k.status end,
    k.created_at,
    extract(epoch from k.ended_at - k.answered_at)::int
  from public.calls k
  join public.conversations c on c.id = k.conversation_id
  join public.profiles p on p.id = case when c.user_a = auth.uid() then c.user_b else c.user_a end
  where auth.uid() in (c.user_a, c.user_b) and (p_call is null or k.id = p_call)
  order by k.created_at desc limit 100;
$$;

revoke execute on function public.start_call(uuid), public.answer_call(uuid),
  public.end_call(uuid), public.incoming_call(), public.call_list(uuid) from public, anon;
grant execute on function public.start_call(uuid), public.answer_call(uuid),
  public.end_call(uuid), public.incoming_call(), public.call_list(uuid) to authenticated;
