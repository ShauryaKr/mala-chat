-- Private accounts and follow requests, "who can message me", notifications, and message-request tabs.

alter table public.profile_private
  add column private_account  boolean not null default false,
  add column who_can_message  text not null default 'everyone'
    check (who_can_message in ('everyone', 'following', 'nobody'));

-- Someone asked to follow a private account and is waiting for a reply.
create table public.follow_requests (
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_id    uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (requester_id, target_id),
  check (requester_id <> target_id)
);
create index on public.follow_requests (target_id, created_at desc);

-- When I last opened Notifications (to show the dot on the bell).
create table public.notifications_seen (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now()
);

alter table public.follow_requests    enable row level security;
alter table public.notifications_seen enable row level security;
revoke all on public.follow_requests, public.notifications_seen from anon, authenticated;
grant all on public.follow_requests, public.notifications_seen to service_role;

-- Photos --------------------------------------------------------------------------------------------------
-- A stranger's pending message request no longer lets them see my photo. I see the photo of people who
-- messaged me, asked to follow me, or follow me, if they show it to everyone.

create or replace function public.photo_visible(owner text) returns boolean
language sql stable security definer set search_path = '' as $$
  select owner = auth.uid()::text
    or exists (select 1 from public.conversations c
        where auth.uid() in (c.user_a, c.user_b) and owner in (c.user_a::text, c.user_b::text) and c.status = 'active')
    or (coalesce((select p.photo_visibility from public.profile_private p where p.user_id::text = owner), 'everyone') = 'everyone'
        and (public.shares_community_text(owner)
          or exists (select 1 from public.conversations c
              where auth.uid() in (c.user_a, c.user_b) and c.requested_by::text = owner)
          or exists (select 1 from public.follow_requests r where r.target_id = auth.uid() and r.requester_id::text = owner)
          or exists (select 1 from public.follows f where f.followed_id = auth.uid() and f.follower_id::text = owner)));
$$;

-- Following ---------------------------------------------------------------------------------------------------

-- Internal: a starts following b, and a waiting message request becomes a normal chat if they now follow each other.
create function public.add_follow(a uuid, b uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.follows (follower_id, followed_id) values (a, b) on conflict do nothing;
  delete from public.follow_requests where requester_id = a and target_id = b;
  if exists (select 1 from public.follows where follower_id = b and followed_id = a) then
    update public.conversations set status = 'active'
    where kind = 'direct' and status <> 'active'
      and user_a = least(a, b) and user_b = greatest(a, b);
  end if;
end;
$$;
revoke execute on function public.add_follow(uuid, uuid) from public, anon, authenticated;

-- 'following' for a public account, 'requested' for a private one.
drop function public.follow_user(uuid);
create function public.follow_user(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() or not public.can_view_person(p_user) then
    raise exception 'Not allowed';
  end if;
  if exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p_user) then
    return 'following';
  end if;
  if coalesce((select pp.private_account from public.profile_private pp where pp.user_id = p_user), false) then
    insert into public.follow_requests (requester_id, target_id) values (auth.uid(), p_user) on conflict do nothing;
    return 'requested';
  end if;
  perform public.add_follow(auth.uid(), p_user);
  return 'following';
end;
$$;

-- Unfollow, or take back a follow request.
create or replace function public.unfollow_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows where follower_id = auth.uid() and followed_id = p_user;
  delete from public.follow_requests where requester_id = auth.uid() and target_id = p_user;
end;
$$;

-- Requests to follow me, newest first.
create function public.follow_requests_list()
returns table (user_id uuid, display_name text, username text, language text, avatar_path text, requested_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, p.language::text,
         case when public.photo_visible(p.id::text) then p.avatar_path end, r.created_at
  from public.follow_requests r
  join public.profiles p on p.id = r.requester_id
  where r.target_id = auth.uid() and not public.is_blocked(auth.uid(), p.id)
  order by r.created_at desc
  limit 500;
$$;

-- confirm | delete, for one or many people at once.
create function public.respond_follow_requests(p_requesters uuid[], p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  if auth.uid() is null or p_action not in ('confirm', 'delete') then raise exception 'Not allowed'; end if;
  if p_action = 'confirm' then
    for who in select r.requester_id from public.follow_requests r
               where r.target_id = auth.uid() and r.requester_id = any (p_requesters)
                 and not public.is_blocked(auth.uid(), r.requester_id) loop
      perform public.add_follow(who, auth.uid());
    end loop;
  end if;
  delete from public.follow_requests where target_id = auth.uid() and requester_id = any (p_requesters);
end;
$$;

-- Followers or following of a person. Private accounts show them only to the owner and approved followers.
-- People who hide behind "find me by number" and people either side has blocked are left out.
create function public.follow_list(p_user uuid, p_kind text)
returns table (user_id uuid, display_name text, username text, language text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, p.language::text,
         case when public.photo_visible(p.id::text) then p.avatar_path end
  from public.follows f
  join public.profiles p on p.id = case when p_kind = 'followers' then f.follower_id else f.followed_id end
  where p_kind in ('followers', 'following')
    and case when p_kind = 'followers' then f.followed_id = p_user else f.follower_id = p_user end
    and public.can_view_person(p_user)
    and (p_user = auth.uid()
      or not coalesce((select pp.private_account from public.profile_private pp where pp.user_id = p_user), false)
      or exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = p_user))
    and public.can_view_person(p.id)
  order by f.created_at desc
  limit 200;
$$;

-- Follow state, counts, and whether I can message this person.
drop function public.person_relation(uuid);
create function public.person_relation(p_user uuid)
returns table (followers int, following int, i_follow boolean, follows_me boolean,
               chat_status text, requested_by_me boolean, direct_ok boolean,
               requested boolean, is_private boolean, can_message boolean)
language sql stable security definer set search_path = '' as $$
  with rel as (
    select
      exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p_user) as i_follow,
      exists (select 1 from public.follows where follower_id = p_user and followed_id = auth.uid()) as follows_me,
      (select c.status from public.conversations c
         where c.user_a = least(auth.uid(), p_user) and c.user_b = greatest(auth.uid(), p_user)) as chat_status,
      coalesce((select c.requested_by = auth.uid() from public.conversations c
         where c.user_a = least(auth.uid(), p_user) and c.user_b = greatest(auth.uid(), p_user)), false) as by_me,
      exists (select 1 from public.phone_found f where f.finder_id = auth.uid() and f.found_id = p_user) as found,
      coalesce((select pp.who_can_message from public.profile_private pp where pp.user_id = p_user), 'everyone') as who
  )
  select
    (select count(*)::int from public.follows where followed_id = p_user),
    (select count(*)::int from public.follows where follower_id = p_user),
    rel.i_follow, rel.follows_me, rel.chat_status, rel.by_me,
    (rel.found or (rel.i_follow and rel.follows_me)),
    exists (select 1 from public.follow_requests where requester_id = auth.uid() and target_id = p_user),
    coalesce((select pp.private_account from public.profile_private pp where pp.user_id = p_user), false),
    (rel.found or (rel.i_follow and rel.follows_me) or rel.chat_status is not null
      or rel.who = 'everyone' or (rel.who = 'following' and rel.follows_me))
  from rel
  where public.can_view_person(p_user);
$$;

-- Starting a chat ----------------------------------------------------------------------------------------------

-- A new request is refused when the person chose "People you follow" (and doesn't follow me) or "No one".
-- Knowing their phone number, or following each other, always works.
create or replace function public.start_conversation(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare conv public.conversations; direct boolean; who text;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'Not allowed'; end if;
  if public.is_blocked(auth.uid(), other) then raise exception 'Not allowed'; end if;
  if not public.can_view_person(other) then raise exception 'Not allowed'; end if;
  direct := exists (select 1 from public.phone_found f where f.finder_id = auth.uid() and f.found_id = other)
    or (exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = other)
        and exists (select 1 from public.follows where follower_id = other and followed_id = auth.uid()));
  select * into conv from public.conversations c
  where c.user_a = least(auth.uid(), other) and c.user_b = greatest(auth.uid(), other);
  if not found then
    who := coalesce((select pp.who_can_message from public.profile_private pp where pp.user_id = other), 'everyone');
    if not direct and (who = 'nobody'
        or (who = 'following' and not exists (select 1 from public.follows where follower_id = other and followed_id = auth.uid()))) then
      raise exception 'This person isn’t accepting new messages.';
    end if;
    insert into public.conversations (user_a, user_b, status, requested_by)
    values (least(auth.uid(), other), greatest(auth.uid(), other),
            case when direct then 'active' else 'request' end, auth.uid())
    on conflict (user_a, user_b) do nothing;
    select * into conv from public.conversations c
    where c.user_a = least(auth.uid(), other) and c.user_b = greatest(auth.uid(), other);
  end if;
  if direct and conv.status = 'request' then
    update public.conversations set status = 'active' where id = conv.id;
  end if;
  return conv.id;
end;
$$;

-- Message requests ------------------------------------------------------------------------------------------------

-- Requests I received, with a one-line preview. "known" = they follow me or we share a community ("You may know").
drop function public.message_requests();
create function public.message_requests()
returns table (conversation_id uuid, user_id uuid, display_name text, username text, language text,
               avatar_path text, preview text, last_at timestamptz, known boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.display_name, p.username, p.language::text,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         (select case when m.kind = 'text' then m.original_text
                      when m.kind = 'voice' then 'Voice message'
                      when m.kind = 'image' then coalesce(nullif(m.original_text, ''), 'Photo')
                      when m.kind = 'video' then coalesce(nullif(m.original_text, ''), 'Video')
                      else 'File' end
            from public.messages m where m.conversation_id = c.id and m.deleted_at is null
            order by m.created_at desc limit 1),
         coalesce((select max(m.created_at) from public.messages m where m.conversation_id = c.id), c.created_at),
         (exists (select 1 from public.follows f where f.follower_id = p.id and f.followed_id = auth.uid())
           or public.shares_community(p.id))
  from public.conversations c
  join public.profiles p on p.id = c.requested_by
  where c.kind = 'direct' and c.status = 'request' and c.requested_by <> auth.uid()
    and auth.uid() in (c.user_a, c.user_b)
    and not public.is_blocked(c.user_a, c.user_b)
    and exists (select 1 from public.messages m where m.conversation_id = c.id and m.deleted_at is null)
  order by 8 desc;
$$;

-- accept | decline for several requests at once. Nobody is told.
create function public.respond_requests(p_conversations uuid[], p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_action not in ('accept', 'decline') then raise exception 'Not allowed'; end if;
  update public.conversations
  set status = case when p_action = 'accept' then 'active' else 'declined' end
  where id = any (p_conversations) and kind = 'direct' and status in ('request', 'declined')
    and auth.uid() in (user_a, user_b) and requested_by <> auth.uid();
end;
$$;

-- Notifications ---------------------------------------------------------------------------------------------------

-- 'request' = asked to follow me (still waiting), 'follow' = started following me (last 30 days).
create function public.my_notifications()
returns table (kind text, user_id uuid, display_name text, username text, avatar_path text,
               created_at timestamptz, i_follow boolean, is_new boolean)
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at),
  items as (
    select 'request'::text as kind, r.requester_id as who, r.created_at
      from public.follow_requests r where r.target_id = auth.uid()
    union all
    select 'follow', f.follower_id, f.created_at
      from public.follows f where f.followed_id = auth.uid() and f.created_at > now() - interval '30 days'
  )
  select i.kind, p.id, p.display_name, p.username,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         i.created_at,
         exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = p.id),
         i.created_at > (select at from seen)
  from items i
  join public.profiles p on p.id = i.who
  where not public.is_blocked(auth.uid(), p.id)
  order by i.created_at desc
  limit 100;
$$;

-- How many new things since I last opened Notifications (for the dot on the bell).
create function public.notification_count() returns int
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at)
  select (select count(*)::int from public.follow_requests r
            where r.target_id = auth.uid() and r.created_at > (select at from seen))
       + (select count(*)::int from public.follows f
            where f.followed_id = auth.uid() and f.created_at > (select at from seen));
$$;

create function public.mark_notifications_seen() returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications_seen (user_id) values (auth.uid())
  on conflict (user_id) do update set seen_at = now();
$$;

-- Permissions ------------------------------------------------------------------------------------------------------

revoke execute on function
  public.follow_user(uuid), public.follow_requests_list(), public.respond_follow_requests(uuid[], text),
  public.follow_list(uuid, text), public.person_relation(uuid), public.message_requests(),
  public.respond_requests(uuid[], text), public.my_notifications(), public.notification_count(),
  public.mark_notifications_seen()
  from public, anon;
grant execute on function
  public.follow_user(uuid), public.follow_requests_list(), public.respond_follow_requests(uuid[], text),
  public.follow_list(uuid, text), public.person_relation(uuid), public.message_requests(),
  public.respond_requests(uuid[], text), public.my_notifications(), public.notification_count(),
  public.mark_notifications_seen()
  to authenticated;
