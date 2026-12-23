-- Who sees which languages.
--  - Main language: only people who have an active one-to-one chat with me (not a message request), and not blocked.
--  - The other languages I understand: only if that chat exists AND we follow each other.
-- Everyone else gets nothing, here in the database, not only on the screen.

-- The main language of someone, if I may see it. Used inside the lists below.
create function public.shown_language(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.language::text
  from public.profiles p
  where p.id = p_user
    and (p.id = auth.uid()
      or (not public.is_blocked(auth.uid(), p.id)
        and exists (select 1 from public.conversations c
          where c.kind = 'direct' and c.status = 'active'
            and ((c.user_a = auth.uid() and c.user_b = p.id) or (c.user_a = p.id and c.user_b = auth.uid())))));
$$;
revoke execute on function public.shown_language(uuid) from public, anon, authenticated;

-- Main language, and the others when I may see them. No row when I may see nothing.
create function public.person_languages(p_user uuid)
returns table (main text, others text[])
language sql stable security definer set search_path = '' as $$
  select s.main,
         case when p_user = auth.uid()
                or (exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followed_id = p_user)
                and exists (select 1 from public.follows f where f.follower_id = p_user and f.followed_id = auth.uid()))
              then array_remove(coalesce((select pp.understood from public.profile_private pp where pp.user_id = p_user), '{}'), s.main)
              else '{}'::text[] end
  from (select public.shown_language(p_user) as main) s
  where s.main is not null;
$$;
revoke execute on function public.person_languages(uuid) from public, anon;
grant execute on function public.person_languages(uuid) to authenticated;

-- The app only ever reads its own row of this table directly. Everything about other people comes through functions,
-- so nobody can read a hidden language straight from the table.
drop policy "see self and chat partners" on public.profiles;
create policy "see self" on public.profiles for select to authenticated using (id = auth.uid());

-- The calls list read that table with the caller's own rights. It already returns only calls from my own chats
-- (auth.uid() in (user_a, user_b)), so it can safely run with the owner's rights instead.
alter function public.call_list(uuid) security definer;

-- The same lists as before, with the language left empty when I may not see it.

create or replace function public.person_profile(p_user uuid)
returns table (id uuid, display_name text, username text, language text, bio text, avatar_path text, conversation_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, public.shown_language(p.id), p.bio,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         (select c.id from public.conversations c
            where c.user_a = least(auth.uid(), p.id) and c.user_b = greatest(auth.uid(), p.id))
  from public.profiles p
  where p.id = p_user and public.can_view_person(p.id);
$$;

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
      select p.id, p.display_name, p.username, public.shown_language(p.id)
      from public.profiles p
      left join public.profile_private pp on pp.user_id = p.id
      where p.username = lower(regexp_replace(btrim(p_query), '^@', ''))
        and not coalesce(pp.number_only, false)
        and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id);
  else
    return query
      with hit as (
        select p.id, p.display_name, p.username, public.shown_language(p.id) as language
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

create or replace function public.search_people(p_query text, p_limit int default 8)
returns table (id uuid, display_name text, username text, language text, avatar_path text)
language plpgsql security definer set search_path = '' as $$
declare
  raw text := btrim(coalesce(p_query, ''));
  q text := lower(regexp_replace(raw, '^@', ''));
  esc text := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  cap int := least(greatest(coalesce(p_limit, 8), 1), 40);
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if char_length(q) < 1 or char_length(q) > 40 then return; end if;
  perform pg_advisory_xact_lock(hashtext('people' || auth.uid()::text));
  delete from public.people_searches where user_id = auth.uid() and created_at < now() - interval '1 day';
  if (select count(*) from public.people_searches s
      where s.user_id = auth.uid() and s.created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many searches. Try again later.';
  end if;
  insert into public.people_searches (user_id) values (auth.uid());
  return query
    select p.id, p.display_name, p.username, public.shown_language(p.id),
           case when public.photo_visible(p.id::text) then p.avatar_path end
    from public.profiles p
    left join public.profile_private pp on pp.user_id = p.id
    where p.username is not null
      and (p.username like esc || '%' escape '\'
           or lower(p.display_name) like esc || '%' escape '\'
           or lower(p.display_name) like '% ' || esc || '%' escape '\')
      and not coalesce(pp.number_only, false)
      and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id)
    order by (p.username = q) desc,
             exists (select 1 from public.follows f
                      where (f.follower_id = auth.uid() and f.followed_id = p.id)
                         or (f.followed_id = auth.uid() and f.follower_id = p.id)) desc,
             p.username
    limit cap;
end;
$$;

create or replace function public.follow_list(p_user uuid, p_kind text)
returns table (user_id uuid, display_name text, username text, language text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, public.shown_language(p.id),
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

create or replace function public.follow_requests_list()
returns table (user_id uuid, display_name text, username text, language text, avatar_path text, requested_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, public.shown_language(p.id),
         case when public.photo_visible(p.id::text) then p.avatar_path end, r.created_at
  from public.follow_requests r
  join public.profiles p on p.id = r.requester_id
  where r.target_id = auth.uid() and not public.is_blocked(auth.uid(), p.id)
  order by r.created_at desc
  limit 500;
$$;

create or replace function public.message_requests()
returns table (conversation_id uuid, user_id uuid, display_name text, username text, language text,
               avatar_path text, preview text, last_at timestamptz, known boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, p.id, p.display_name, p.username, public.shown_language(p.id),
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         (select case when m.kind = 'text' then m.original_text
                      when m.kind = 'voice' then 'Voice message'
                      when m.kind = 'image' then coalesce(nullif(m.original_text, ''), 'Photo')
                      when m.kind = 'video' then coalesce(nullif(m.original_text, ''), 'Video')
                      else 'File' end
            from public.messages m where m.conversation_id = c.id and m.deleted_at is null
            order by m.created_at desc limit 1),
         coalesce((select max(m.created_at) from public.messages m where m.conversation_id = c.id), c.created_at),
         (
           -- not a stranger
           exists (select 1 from public.follows f where f.follower_id = p.id and f.followed_id = auth.uid())
           or exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followed_id = p.id)
           or exists (select 1 from public.follow_requests q where q.requester_id = auth.uid() and q.target_id = p.id)
           or public.shares_community(p.id)
           -- or a stranger who does not look like spam
           or not (
             exists (select 1 from public.messages m
                      where m.conversation_id = c.id and m.sender_id = p.id and m.deleted_at is null
                        and m.original_text ~* '(https?://|www\.|[a-z0-9-]+\.(com|in|net|org|io|me|co|app|xyz|link|ly|gl|info|biz|shop|site|online)([/?# ]|$))|(\+?[0-9][0-9 ()-]{8,}[0-9])')
             or (select count(distinct case when c2.user_a = p.id then c2.user_b else c2.user_a end)
                   from public.conversations c2
                  where c2.kind = 'direct' and c2.requested_by = p.id
                    and c2.created_at > now() - interval '24 hours') > 10
             or (select count(*) from public.blocks b where b.blocked_id = p.id) >= 100
           )
         )
  from public.conversations c
  join public.profiles p on p.id = c.requested_by
  where c.kind = 'direct' and c.status = 'request' and c.requested_by <> auth.uid()
    and auth.uid() in (c.user_a, c.user_b)
    and not public.is_blocked(c.user_a, c.user_b)
    and exists (select 1 from public.messages m where m.conversation_id = c.id and m.deleted_at is null)
  order by 8 desc;
$$;

create or replace function public.group_members_list(p_conversation uuid)
returns table (user_id uuid, display_name text, avatar_path text, language text, role text, banned_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.display_name, case when public.photo_visible(p.id::text) then p.avatar_path end,
         public.shown_language(p.id), m.role, case when m.banned_until > now() then m.banned_until end
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  where m.conversation_id = p_conversation and public.is_member(p_conversation)
  order by case m.role when 'creator' then 0 when 'admin' then 1 when 'manager' then 2 else 3 end, p.display_name
  limit 250;
$$;

create or replace function public.community_members_list(p_conversation uuid)
returns table (user_id uuid, display_name text, avatar_path text, language text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id,
         case when c.locality_id is null then p.display_name else m.alias end,
         case when c.locality_id is null then p.avatar_path else null end,
         public.shown_language(p.id), m.role
  from public.community_members m
  join public.profiles p on p.id = m.user_id
  join public.conversations c on c.id = m.conversation_id
  where m.conversation_id = p_conversation and public.is_member(p_conversation)
  order by (m.role = 'owner') desc, 2
  limit 1000;
$$;
