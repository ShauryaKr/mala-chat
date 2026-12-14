-- Translated calls: consent from both people, speaking turns, and the caller's
-- free minutes. All of it is decided here, so the app can't fake any of it.
alter table public.calls
  add column caller_consent     boolean not null default false,
  add column callee_consent     boolean not null default false,
  add column speaker_id         uuid,
  add column translate_on_since timestamptz,      -- null while translation is off
  add column translate_until    timestamptz,      -- when the free time runs out
  add column translated_seconds int not null default 0;

-- Numbers you can change in the Supabase Table Editor without updating the app.
create table public.app_settings (key text primary key, value int not null);
insert into public.app_settings values ('free_call_seconds_per_day', 600);
revoke all on public.app_settings from anon, authenticated;
grant all on public.app_settings to service_role;
alter table public.app_settings enable row level security;

-- Free translated seconds the caller still has today (UTC day).
create function public.call_seconds_left(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0,
    coalesce((select value from public.app_settings where key = 'free_call_seconds_per_day'), 0)
    - coalesce((select sum(translated_seconds + case when translate_on_since is null then 0
          else ceil(greatest(0, extract(epoch from least(now(), translate_until) - translate_on_since)))::int end)
        from public.calls
        where caller_id = p_user
          and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'), 0))::int;
$$;

create function public.languages_differ(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a.language <> b.language from public.conversations c
  join public.profiles a on a.id = c.user_a
  join public.profiles b on b.id = c.user_b
  where c.id = conv;
$$;

-- Turns translation on if both agreed, languages differ and time is left.
create function public.begin_translation(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.calls; secs int;
begin
  select * into k from public.calls where id = p_call for update;
  if k.status <> 'active' or k.translate_on_since is not null
     or not (k.caller_consent and k.callee_consent)
     or not public.languages_differ(k.conversation_id) then return; end if;
  secs := public.call_seconds_left(k.caller_id);
  if secs <= 0 then return; end if;
  update public.calls set translate_on_since = now(),
    translate_until = now() + make_interval(secs => secs), speaker_id = caller_id
  where id = p_call;
end;
$$;

-- Turns translation off and adds the time used to the call.
create function public.stop_translation(p_call uuid) returns void
language sql security definer set search_path = '' as $$
  update public.calls set
    translated_seconds = translated_seconds
      + ceil(greatest(0, extract(epoch from least(now(), translate_until) - translate_on_since)))::int,
    translate_on_since = null, translate_until = null
  where id = p_call and translate_on_since is not null;
$$;

drop function public.start_call(uuid), public.answer_call(uuid), public.call_list(uuid);

create function public.start_call(p_conversation uuid, p_consent boolean default false) returns uuid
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
  perform public.stop_translation(id) from public.calls
    where conversation_id = p_conversation and status = 'active'
      and answered_at < now() - interval '4 hours';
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
  insert into public.calls (conversation_id, caller_id, caller_consent)
    values (p_conversation, auth.uid(), coalesce(p_consent, false)) returning id into found_id;
  return found_id;
end;
$$;

create function public.answer_call(p_call uuid, p_consent boolean default false) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Translation needs a yes from both; one "no" clears it for both.
  update public.calls set status = 'active', answered_at = now(),
      caller_consent = caller_consent and coalesce(p_consent, false),
      callee_consent = caller_consent and coalesce(p_consent, false)
    where id = p_call and status = 'ringing' and caller_id <> auth.uid()
      and created_at > now() - interval '60 seconds'
      and public.can_send(conversation_id);
  if not found then return false; end if;
  perform public.begin_translation(p_call);
  return true;
end;
$$;

create or replace function public.end_call(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.calls
      where id = p_call and public.is_member(conversation_id)) then return; end if;
  perform public.stop_translation(p_call);
  update public.calls set
    status = case when status = 'active' then 'ended'
                  when caller_id = auth.uid() then 'missed'
                  else 'declined' end,
    ended_at = now()
  where id = p_call and status in ('ringing','active');
end;
$$;

-- "On" records my agreement and starts once the other person agrees too.
-- "Off" (also used to refuse a request) stops it and clears both agreements.
create function public.set_translation(p_call uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.calls;
begin
  select * into k from public.calls where id = p_call for update;
  if k.id is null or k.status <> 'active' or not public.is_member(k.conversation_id) then return; end if;
  if not p_on or k.translate_until <= now() then
    perform public.stop_translation(p_call);
    update public.calls set caller_consent = false, callee_consent = false where id = p_call;
  end if;
  if p_on then
    update public.calls set
      caller_consent = caller_consent or caller_id = auth.uid(),
      callee_consent = callee_consent or caller_id <> auth.uid()
    where id = p_call;
    perform public.begin_translation(p_call);
  end if;
end;
$$;

create function public.take_turn(p_call uuid) returns void
language sql security definer set search_path = '' as $$
  update public.calls set speaker_id = auth.uid()
  where id = p_call and status = 'active' and translate_on_since is not null
    and public.is_member(conversation_id);
$$;

-- Everything the call screen and the translator need to know.
create function public.call_state(p_call uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'translate', coalesce(k.status = 'active' and k.translate_until > now(), false),
    'speaker', k.speaker_id,
    'until', (extract(epoch from k.translate_until) * 1000)::bigint,
    'seconds_left', public.call_seconds_left(k.caller_id),
    'differ', a.language <> b.language,
    'i_am_caller', k.caller_id = auth.uid(),
    'i_agreed', case when k.caller_id = auth.uid() then k.caller_consent else k.callee_consent end,
    'they_agreed', case when k.caller_id = auth.uid() then k.callee_consent else k.caller_consent end,
    'languages', jsonb_build_object(a.id, a.language, b.id, b.language))
  from public.calls k
  join public.conversations c on c.id = k.conversation_id
  join public.profiles a on a.id = c.user_a
  join public.profiles b on b.id = c.user_b
  where k.id = p_call and auth.uid() in (c.user_a, c.user_b);
$$;

-- The other person in a chat, with the language they chose.
create function public.chat_peer(p_conversation uuid)
returns table (name text, language text, differ boolean, seconds_left int)
language sql stable security definer set search_path = '' as $$
  select p.display_name, p.language::text, p.language <> me.language,
         public.call_seconds_left(auth.uid())
  from public.conversations c
  join public.profiles me on me.id = auth.uid()
  join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
  where c.id = p_conversation and me.id in (c.user_a, c.user_b);
$$;

create function public.call_list(p_call uuid default null)
returns table (call_id uuid, conversation_id uuid, name text, avatar_path text, language text,
  outgoing boolean, status text, started_at timestamptz, seconds int)
language sql stable set search_path = '' as $$
  select k.id, c.id, p.display_name, p.avatar_path, p.language::text, k.caller_id = auth.uid(),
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

revoke execute on function public.call_seconds_left(uuid), public.languages_differ(uuid),
  public.begin_translation(uuid), public.stop_translation(uuid),
  public.start_call(uuid,boolean), public.answer_call(uuid,boolean), public.call_list(uuid),
  public.set_translation(uuid,boolean), public.take_turn(uuid), public.call_state(uuid),
  public.chat_peer(uuid) from public, anon, authenticated;
grant execute on function public.start_call(uuid,boolean), public.answer_call(uuid,boolean),
  public.call_list(uuid), public.set_translation(uuid,boolean), public.take_turn(uuid),
  public.call_state(uuid), public.chat_peer(uuid) to authenticated;
