-- Follow, message requests, blocking, and live username search.
--
-- A one-to-one chat now has a status:
--   active   = a normal chat (every chat that existed before this update)
--   request  = a stranger's first messages. Hidden for the receiver until they accept.
--   declined = the receiver said no. Hidden for the receiver. The sender is not told.
-- A chat starts as 'active' when the sender found the person by their phone number, or both follow
-- each other. Otherwise it starts as a request, with at most 3 messages from the sender.
-- Deleting a chat later only hides it for one person, so the connection is kept (the chat row stays).

alter table public.conversations
  add column status       text not null default 'active' check (status in ('active', 'request', 'declined')),
  add column requested_by uuid references public.profiles(id) on delete set null;

-- Follow ----------------------------------------------------------------------------------------

create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index on public.follows (followed_id);

-- Numbers I have searched and found. Knowing someone's number lets me message them directly.
create table public.phone_found (
  finder_id  uuid not null references public.profiles(id) on delete cascade,
  found_id   uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (finder_id, found_id)
);

-- One row per username search, to stop scripts copying every username.
create table public.people_searches (
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.people_searches (user_id, created_at);

alter table public.follows         enable row level security;
alter table public.phone_found     enable row level security;
alter table public.people_searches enable row level security;
revoke all on public.follows, public.phone_found, public.people_searches from anon, authenticated;
grant all on public.follows, public.phone_found, public.people_searches to service_role;

-- "Only people who have my number can find me": hidden from username search and suggestions.
alter table public.profile_private add column number_only boolean not null default false;

-- Who may open whose profile ----------------------------------------------------------------------

create function public.can_view_person(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and (p_user = auth.uid()
      or (not public.is_blocked(auth.uid(), p_user)
        and (not coalesce((select pp.number_only from public.profile_private pp where pp.user_id = p_user), false)
          or exists (select 1 from public.phone_found f where f.finder_id = auth.uid() and f.found_id = p_user)
          or exists (select 1 from public.conversations c
               where (c.user_a = auth.uid() and c.user_b = p_user) or (c.user_b = auth.uid() and c.user_a = p_user))
          or public.shares_community(p_user))));
$$;
revoke execute on function public.can_view_person(uuid) from public, anon;
grant execute on function public.can_view_person(uuid) to authenticated;

create or replace function public.person_profile(p_user uuid)
returns table (id uuid, display_name text, username text, language text, bio text, avatar_path text, conversation_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, p.language::text, p.bio,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         (select c.id from public.conversations c
            where c.user_a = least(auth.uid(), p.id) and c.user_b = greatest(auth.uid(), p.id))
  from public.profiles p
  where p.id = p_user and public.can_view_person(p.id);
$$;

-- Follow state, counts and how I can message this person.
create function public.person_relation(p_user uuid)
returns table (followers int, following int, i_follow boolean, follows_me boolean,
               chat_status text, requested_by_me boolean, direct_ok boolean)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int from public.follows where followed_id = p_user),
    (select count(*)::int from public.follows where follower_id = p_user),
    exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p_user),
    exists (select 1 from public.follows where follower_id = p_user and followed_id = auth.uid()),
    (select c.status from public.conversations c
       where c.user_a = least(auth.uid(), p_user) and c.user_b = greatest(auth.uid(), p_user)),
    coalesce((select c.requested_by = auth.uid() from public.conversations c
       where c.user_a = least(auth.uid(), p_user) and c.user_b = greatest(auth.uid(), p_user)), false),
    (exists (select 1 from public.phone_found f where f.finder_id = auth.uid() and f.found_id = p_user)
      or (exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p_user)
          and exists (select 1 from public.follows where follower_id = p_user and followed_id = auth.uid())))
  where public.can_view_person(p_user);
$$;

create function public.my_counts() returns table (followers int, following int)
language sql stable security definer set search_path = '' as $$
  select (select count(*)::int from public.follows where followed_id = auth.uid()),
         (select count(*)::int from public.follows where follower_id = auth.uid());
$$;

create function public.follow_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() or not public.can_view_person(p_user) then
    raise exception 'Not allowed';
  end if;
  insert into public.follows (follower_id, followed_id) values (auth.uid(), p_user)
  on conflict do nothing;
  -- Following each other makes it a normal chat: any waiting request becomes active.
  if exists (select 1 from public.follows where follower_id = p_user and followed_id = auth.uid()) then
    update public.conversations set status = 'active'
    where kind = 'direct' and status <> 'active'
      and user_a = least(auth.uid(), p_user) and user_b = greatest(auth.uid(), p_user);
  end if;
end;
$$;

create function public.unfollow_user(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.follows where follower_id = auth.uid() and followed_id = p_user;
$$;

-- Starting a chat ------------------------------------------------------------------------------------

create or replace function public.start_conversation(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare conv public.conversations; direct boolean;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'Not allowed'; end if;
  if public.is_blocked(auth.uid(), other) then raise exception 'Not allowed'; end if;
  if not public.can_view_person(other) then raise exception 'Not allowed'; end if;
  direct := exists (select 1 from public.phone_found f where f.finder_id = auth.uid() and f.found_id = other)
    or (exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = other)
        and exists (select 1 from public.follows where follower_id = other and followed_id = auth.uid()));
  insert into public.conversations (user_a, user_b, status, requested_by)
  values (least(auth.uid(), other), greatest(auth.uid(), other),
          case when direct then 'active' else 'request' end, auth.uid())
  on conflict (user_a, user_b) do nothing;
  select * into conv from public.conversations c
  where c.user_a = least(auth.uid(), other) and c.user_b = greatest(auth.uid(), other);
  -- A waiting request becomes a normal chat once the sender is allowed to message directly.
  if direct and conv.status = 'request' then
    update public.conversations set status = 'active' where id = conv.id;
  end if;
  return conv.id;
end;
$$;

-- Requests I received ------------------------------------------------------------------------------------

create function public.message_requests()
returns table (conversation_id uuid, user_id uuid, display_name text, username text, language text,
               messages int, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.display_name, p.username, p.language::text,
         (select count(*)::int from public.messages m where m.conversation_id = c.id and m.deleted_at is null),
         coalesce((select max(m.created_at) from public.messages m where m.conversation_id = c.id), c.created_at)
  from public.conversations c
  join public.profiles p on p.id = c.requested_by
  where c.kind = 'direct' and c.status = 'request' and c.requested_by <> auth.uid()
    and auth.uid() in (c.user_a, c.user_b)
    and not public.is_blocked(c.user_a, c.user_b)
    and exists (select 1 from public.messages m where m.conversation_id = c.id and m.deleted_at is null)
  order by 7 desc;
$$;

-- accept | decline | block. The sender is never told.
create function public.respond_request(p_conversation uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.conversations;
begin
  select * into c from public.conversations
  where id = p_conversation and kind = 'direct' and status in ('request', 'declined')
    and auth.uid() in (user_a, user_b) and requested_by <> auth.uid();
  if not found then raise exception 'Not allowed'; end if;
  if p_action = 'accept' then
    update public.conversations set status = 'active' where id = c.id;
  elsif p_action = 'decline' then
    update public.conversations set status = 'declined' where id = c.id;
  elsif p_action = 'block' then
    update public.conversations set status = 'declined' where id = c.id;
    perform public.block_user(c.requested_by);
  else
    raise exception 'Not allowed';
  end if;
end;
$$;

-- Blocking ------------------------------------------------------------------------------------------------

create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() then raise exception 'Not allowed'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), p_user) on conflict do nothing;
  delete from public.follows
  where (follower_id = auth.uid() and followed_id = p_user) or (follower_id = p_user and followed_id = auth.uid());
end;
$$;

create function public.unblock_user(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_user;
$$;

create function public.my_blocks() returns table (user_id uuid, display_name text, username text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username
  from public.blocks b join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by p.display_name;
$$;

-- Calls and messages ---------------------------------------------------------------------------------------

-- Sending: a request allows up to 3 messages from the sender and none from the receiver.
-- Messages sent after a decline count towards the same 3, so the sender is not told.
create or replace function public.can_send(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
    where c.id = conv and (
      (c.kind = 'direct' and auth.uid() in (c.user_a, c.user_b)
        and not public.is_blocked(c.user_a, c.user_b)
        and (c.status = 'active'
          or (c.requested_by = auth.uid()
              and (select count(*) from public.messages m
                   where m.conversation_id = c.id and m.sender_id = auth.uid()) < 3)))
      or (c.kind = 'community'
        and exists (select 1 from public.community_members m
                    where m.conversation_id = c.id and m.user_id = auth.uid()))));
$$;

-- No calls until the chat is a normal chat.
create function public.calls_need_active_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.conversations c where c.id = new.conversation_id and c.status <> 'active') then
    raise exception 'You can call this person after they accept your message request.';
  end if;
  return new;
end;
$$;
revoke execute on function public.calls_need_active_chat() from public, anon, authenticated;
create trigger calls_need_active_chat before insert on public.calls
  for each row execute function public.calls_need_active_chat();

-- The chat list and badges leave out other people's requests and blocked people.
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
        and m.deleted_at is null
        and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid())
        and m.created_at > coalesce(s.seen_at, '-infinity')),
    (select count(*)::int
       from public.calls k
       join public.conversations c on c.id = k.conversation_id
       left join public.calls_seen s on s.user_id = auth.uid()
      where auth.uid() in (c.user_a, c.user_b)
        and k.caller_id <> auth.uid()
        and (k.status = 'missed' or (k.status = 'ringing' and k.created_at < now() - interval '45 seconds'))
        and k.created_at > coalesce(s.seen_at, '-infinity'));
$$;

create or replace function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int)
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
         (select count(*)::int from public.messages u
           where u.conversation_id = c.id and u.sender_id <> me.id and u.deleted_at is null
             and not exists (select 1 from public.message_hidden h where h.message_id = u.id and h.user_id = me.id)
             and u.created_at > coalesce(
               (select s.seen_at from public.chat_seen s where s.user_id = me.id and s.conversation_id = c.id),
               '-infinity'))
  from public.conversations c
  join public.profiles me on me.id = auth.uid()
  join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
  left join lateral (
    select x.id, x.kind, x.sender_id, x.original_text, x.created_at, x.deleted_at from public.messages x
    where x.conversation_id = c.id
      and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = me.id)
    order by x.created_at desc limit 1
  ) m on true
  left join public.message_translations t
    on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
  where me.id in (c.user_a, c.user_b)
    and (c.status = 'active' or c.requested_by = me.id)
    and not public.is_blocked(c.user_a, c.user_b)
  order by 5 desc;
$$;

-- Searching ---------------------------------------------------------------------------------------------------

-- New chat by phone number (exact). Anyone can be found by number. Knowing the number allows a direct chat.
-- Username search is search_people below.
create or replace function public.find_person(p_kind text, p_query text)
returns table (id uuid, display_name text, username text, language text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from public.phone_lookups l
      where l.user_id = auth.uid() and l.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many searches. Try again later.';
  end if;
  insert into public.phone_lookups (user_id) values (auth.uid());
  if p_kind = 'username' then
    return query
      select p.id, p.display_name, p.username, p.language::text
      from public.profiles p
      left join public.profile_private pp on pp.user_id = p.id
      where p.username = lower(regexp_replace(btrim(p_query), '^@', ''))
        and not coalesce(pp.number_only, false)
        and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id);
  else
    return query
      with hit as (
        select p.id, p.display_name, p.username, p.language::text as language
        from auth.users u
        join public.profiles p on p.id = u.id
        where u.phone = regexp_replace(p_query, '\D', '', 'g')
          and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id)
      ), saved as (
        insert into public.phone_found (finder_id, found_id)
        select auth.uid(), hit.id from hit
        on conflict do nothing
      )
      select hit.id, hit.display_name, hit.username, hit.language from hit;
  end if;
end;
$$;

-- Live username search: names that start with what was typed, up to 8, at most 200 searches an hour.
create function public.search_people(p_query text)
returns table (id uuid, display_name text, username text, language text, avatar_path text)
language plpgsql security definer set search_path = '' as $$
declare q text := lower(regexp_replace(btrim(coalesce(p_query, '')), '^@', ''));
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if q !~ '^[a-z0-9._]{1,25}$' then return; end if;
  perform pg_advisory_xact_lock(hashtext('people' || auth.uid()::text));
  delete from public.people_searches where user_id = auth.uid() and created_at < now() - interval '1 day';
  if (select count(*) from public.people_searches s
      where s.user_id = auth.uid() and s.created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many searches. Try again later.';
  end if;
  insert into public.people_searches (user_id) values (auth.uid());
  return query
    select p.id, p.display_name, p.username, p.language::text,
           case when public.photo_visible(p.id::text) then p.avatar_path end
    from public.profiles p
    left join public.profile_private pp on pp.user_id = p.id
    where p.username is not null and starts_with(p.username, q)
      and not coalesce(pp.number_only, false)
      and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id)
    order by (p.username = q) desc, p.username
    limit 8;
end;
$$;

-- Permissions -----------------------------------------------------------------------------------------------------

revoke execute on function
  public.person_relation(uuid), public.my_counts(), public.follow_user(uuid), public.unfollow_user(uuid),
  public.message_requests(), public.respond_request(uuid, text), public.block_user(uuid),
  public.unblock_user(uuid), public.my_blocks(), public.search_people(text)
  from public, anon;
grant execute on function
  public.person_relation(uuid), public.my_counts(), public.follow_user(uuid), public.unfollow_user(uuid),
  public.message_requests(), public.respond_request(uuid, text), public.block_user(uuid),
  public.unblock_user(uuid), public.my_blocks(), public.search_people(text)
  to authenticated;
