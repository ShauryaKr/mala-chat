-- Restrict, and the profile of someone I blocked.
--
-- Restrict: not a block. They can still message me, and I can message them, and we see each other's posts.
--   Their chat leaves my main list (it goes to a Restricted list), their messages give me no badge,
--   they can't call me, and (once stories exist) they can't see my stories or highlights. They are not told.

create table public.restrictions (
  restrictor_id uuid not null references public.profiles(id) on delete cascade,
  restricted_id uuid not null references public.profiles(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (restrictor_id, restricted_id),
  check (restrictor_id <> restricted_id)
);
alter table public.restrictions enable row level security;
revoke all on public.restrictions from anon, authenticated;
grant all on public.restrictions to service_role;

create function public.restrict_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() then raise exception 'Not allowed'; end if;
  -- Restricting someone I blocked removes the block first.
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_user;
  insert into public.restrictions (restrictor_id, restricted_id) values (auth.uid(), p_user) on conflict do nothing;
  perform public.ping_user(auth.uid());
end;
$$;

create function public.unrestrict_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not allowed'; end if;
  delete from public.restrictions where restrictor_id = auth.uid() and restricted_id = p_user;
  perform public.ping_user(auth.uid());
end;
$$;

-- What I have done to this person: the kind of block, whether I restricted them, and what a blocked profile may show.
-- After a Personal block their username and latest photo still show; after a Complete block everything is hidden.
create function public.person_safety(p_user uuid)
returns table (block_kind text, restricted boolean, username text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select b.kind,
         exists (select 1 from public.restrictions r where r.restrictor_id = auth.uid() and r.restricted_id = p_user),
         case when b.kind is not null then p.username end,
         case when b.kind = 'personal' then p.avatar_path end
  from (select 1) x
  left join public.blocks b on b.blocker_id = auth.uid() and b.blocked_id = p_user
  left join public.profiles p on p.id = p_user
  where auth.uid() is not null;
$$;

-- The photo of someone I Personal-blocked stays visible to me.
create or replace function public.photo_visible(owner text) returns boolean
language sql stable security definer set search_path = '' as $$
  select owner = auth.uid()::text
    or exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id::text = owner and b.kind = 'personal')
    or exists (select 1 from public.conversations c
        where auth.uid() in (c.user_a, c.user_b) and owner in (c.user_a::text, c.user_b::text) and c.status = 'active')
    or (coalesce((select p.photo_visibility from public.profile_private p where p.user_id::text = owner), 'everyone') = 'everyone'
        and (public.shares_community_text(owner)
          or exists (select 1 from public.conversations c
              where auth.uid() in (c.user_a, c.user_b) and c.requested_by::text = owner)
          or exists (select 1 from public.follow_requests r where r.target_id = auth.uid() and r.requester_id::text = owner)
          or exists (select 1 from public.follows f where f.followed_id = auth.uid() and f.follower_id::text = owner)));
$$;

-- Restricted chats, for the Restricted list next to Message requests. No unread numbers.
create function public.restricted_chats()
returns table (conversation_id uuid, user_id uuid, name text, avatar_path text, last_message text, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.display_name, p.avatar_path,
         case
           when m.deleted_at is not null then 'This message was deleted'
           when m.kind = 'text' then m.original_text
           when m.kind = 'voice' then 'Voice message'
           when m.kind = 'image' then coalesce(nullif(m.original_text, ''), 'Photo')
           when m.kind = 'video' then coalesce(nullif(m.original_text, ''), 'Video')
           else coalesce(nullif(m.original_text, ''), 'File')
         end,
         coalesce(m.created_at, c.created_at)
  from public.conversations c
  join public.profiles p on p.id = case when c.user_a = auth.uid() then c.user_b else c.user_a end
  join public.restrictions rs on rs.restrictor_id = auth.uid() and rs.restricted_id = p.id
  left join lateral (
    select x.kind, x.original_text, x.created_at, x.deleted_at from public.messages x
    where x.conversation_id = c.id
      and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = auth.uid())
    order by x.created_at desc limit 1
  ) m on true
  where c.kind = 'direct' and auth.uid() in (c.user_a, c.user_b)
    and (c.status = 'active' or c.requested_by = auth.uid())
    and not public.is_blocked(c.user_a, c.user_b)
    and m.created_at is not null
  order by 6 desc;
$$;

-- Lists: restricted chats leave the main list and give no badge.
create or replace function public.unread_counts()
returns table (messages int, missed_calls int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int
       from public.conversations c
       join public.messages m on m.conversation_id = c.id and m.sender_id <> auth.uid()
       left join public.chat_seen s on s.user_id = auth.uid() and s.conversation_id = c.id
      where auth.uid() in (c.user_a, c.user_b)
        and (c.status = 'active' or c.requested_by = auth.uid())
        and not public.is_blocked(c.user_a, c.user_b)
        and not exists (select 1 from public.chat_mutes mu
                         where mu.user_id = auth.uid() and mu.conversation_id = c.id and mu.muted_until > now())
        and not exists (select 1 from public.restrictions rs where rs.restrictor_id = auth.uid() and rs.restricted_id = m.sender_id)
        and m.deleted_at is null
        and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid())
        and m.created_at > coalesce(s.seen_at, '-infinity')),
    (select count(*)::int
       from public.calls k
       join public.conversations c on c.id = k.conversation_id
       left join public.calls_seen s on s.user_id = auth.uid()
      where auth.uid() in (c.user_a, c.user_b)
        and k.caller_id <> auth.uid()
        and not exists (select 1 from public.restrictions rs where rs.restrictor_id = auth.uid() and rs.restricted_id = k.caller_id)
        and (k.status = 'missed' or (k.status = 'ringing' and k.created_at < now() - interval '45 seconds'))
        and k.created_at > coalesce(s.seen_at, '-infinity'));
$$;


create or replace function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int, muted boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, p.display_name, p.avatar_path,
         case
           when m.deleted_at is not null then 'This message was deleted'
           when m.kind = 'text' then coalesce(t.body, m.original_text)
           when m.kind = 'voice' then 'Voice message'
           when m.kind = 'image' then coalesce(nullif(t.body, ''), m.original_text, 'Photo')
           when m.kind = 'video' then coalesce(nullif(t.body, ''), m.original_text, 'Video')
           when m.kind = 'file' then coalesce(nullif(t.body, ''), m.original_text, 'File')
         end,
         coalesce(m.created_at, c.created_at),
         case when mu.muted_until > now() then 0 else
           (select count(*)::int from public.messages u
             where u.conversation_id = c.id and u.sender_id <> me.id and u.deleted_at is null
               and not exists (select 1 from public.message_hidden h where h.message_id = u.id and h.user_id = me.id)
               and u.created_at > coalesce(
                 (select s.seen_at from public.chat_seen s where s.user_id = me.id and s.conversation_id = c.id),
                 '-infinity')) end,
         coalesce(mu.muted_until > now(), false)
  from public.conversations c
  join public.profiles me on me.id = auth.uid()
  join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
  left join public.chat_mutes mu on mu.user_id = me.id and mu.conversation_id = c.id
  left join lateral (
    select x.id, x.kind, x.sender_id, x.original_text, x.created_at, x.deleted_at from public.messages x
    where x.conversation_id = c.id
      and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = me.id)
    order by x.created_at desc limit 1
  ) m on true
  left join public.message_translations t
    on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
  where me.id in (c.user_a, c.user_b)
    and c.kind = 'direct'
    and (c.status = 'active' or c.requested_by = me.id)
    and not public.is_blocked(c.user_a, c.user_b)
    and m.id is not null
    and not exists (select 1 from public.restrictions rs where rs.restrictor_id = me.id and rs.restricted_id = p.id)
  order by 5 desc;
$$;

-- A restricted person can't call me. Their call is recorded as missed and never rings, and they aren't told.
create or replace function public.start_call(p_conversation uuid, p_consent boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare found_id uuid; other uuid;
begin
  if auth.uid() is null or not public.can_send(p_conversation) then
    raise exception 'You can’t call this person.';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_conversation::text));
  select case when c.user_a = auth.uid() then c.user_b else c.user_a end into other
    from public.conversations c where c.id = p_conversation;
  if other is not null and exists (select 1 from public.restrictions r where r.restrictor_id = other and r.restricted_id = auth.uid()) then
    insert into public.calls (conversation_id, caller_id, caller_consent, status, ended_at)
      values (p_conversation, auth.uid(), false, 'missed', now()) returning id into found_id;
    return found_id;
  end if;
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

-- Permissions
revoke execute on function
  public.restrict_user(uuid), public.unrestrict_user(uuid), public.person_safety(uuid), public.restricted_chats(),
  public.unread_counts(), public.chat_list(), public.photo_visible(text), public.start_call(uuid, boolean)
  from public, anon;
grant execute on function
  public.restrict_user(uuid), public.unrestrict_user(uuid), public.person_safety(uuid), public.restricted_chats(),
  public.unread_counts(), public.chat_list(), public.photo_visible(text), public.start_call(uuid, boolean)
  to authenticated;
