-- Group chats.
--
-- A group is a third kind of conversation ('group'): private, invite-only, 3 to 250 people.
-- Roles: creator > admin (up to 5 including the creator) > manager (up to 20) > member.
--   Creator  everything, including deleting the group.
--   Admin    everything except deleting the group. Cannot remove or ban another admin or the creator.
--   Manager  can add people, delete messages and put ordinary members on a 12, 24 or 48 hour ban (they can read, not write).
--            Cannot remove members.
-- Who can add me is a setting: everyone (added straight away), people I follow, or no one.
-- When the setting does not allow the person adding me, I get an invitation in Notifications instead.

-- Setting ---------------------------------------------------------------------------------------------------------

alter table public.profile_private
  add column group_add text not null default 'everyone' check (group_add in ('everyone', 'following', 'nobody'));

-- Tables ----------------------------------------------------------------------------------------------------------

alter table public.conversations drop constraint if exists conversations_kind_check;
alter table public.conversations add constraint conversations_kind_check check (kind in ('direct', 'community', 'group'));
alter table public.conversations drop constraint conversations_kind_shape;
alter table public.conversations add constraint conversations_kind_shape check (
  (kind = 'direct' and user_a is not null and user_b is not null)
  or (kind in ('community', 'group') and name is not null and user_a is null and user_b is null)
);

create table public.group_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  role            text not null default 'member' check (role in ('creator', 'admin', 'manager', 'member')),
  joined_at       timestamptz not null default now(),
  banned_until    timestamptz,
  primary key (conversation_id, user_id)
);
create index on public.group_members (user_id);
alter table public.group_members enable row level security;
revoke all on public.group_members from anon, authenticated;
grant all on public.group_members to service_role;

create table public.group_invites (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  invited_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index on public.group_invites (user_id);
alter table public.group_invites enable row level security;
revoke all on public.group_invites from anon, authenticated;
grant all on public.group_invites to service_role;

-- Who is who ------------------------------------------------------------------------------------------------------

-- creator 4, admin 3, manager 2, member 1, not in the group 0.
create function public.group_rank(conv uuid, uid uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select case m.role when 'creator' then 4 when 'admin' then 3 when 'manager' then 2 else 1 end
                     from public.group_members m where m.conversation_id = conv and m.user_id = uid), 0);
$$;

create or replace function public.is_member(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
    where c.id = conv and (
      auth.uid() in (c.user_a, c.user_b)
      or exists (select 1 from public.community_members m where m.conversation_id = c.id and m.user_id = auth.uid())
      or exists (select 1 from public.group_members g where g.conversation_id = c.id and g.user_id = auth.uid())));
$$;

-- A banned member is still a member (they can read) but cannot send.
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
                    where m.conversation_id = c.id and m.user_id = auth.uid()))
      or (c.kind = 'group'
        and exists (select 1 from public.group_members g
                    where g.conversation_id = c.id and g.user_id = auth.uid()
                      and (g.banned_until is null or g.banned_until <= now())))));
$$;

-- Group-mates can see each other's profile and photo (like members of a normal community).
create or replace function public.shares_community(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_members a
    join public.community_members b on b.conversation_id = a.conversation_id
    join public.conversations c on c.id = a.conversation_id and c.locality_id is null
    where a.user_id = auth.uid() and b.user_id = other)
  or exists (select 1 from public.group_members a
    join public.group_members b on b.conversation_id = a.conversation_id
    where a.user_id = auth.uid() and b.user_id = other);
$$;
create or replace function public.shares_community_text(other text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_members a
    join public.community_members b on b.conversation_id = a.conversation_id
    join public.conversations c on c.id = a.conversation_id and c.locality_id is null
    where a.user_id = auth.uid() and b.user_id::text = other)
  or exists (select 1 from public.group_members a
    join public.group_members b on b.conversation_id = a.conversation_id
    where a.user_id = auth.uid() and b.user_id::text = other);
$$;

-- A completely blocked person's messages are hidden in groups too (a personal block keeps them visible).
create or replace function public.message_visible(p_conversation uuid, p_sender uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not (
    exists (select 1 from public.conversations c
            where c.id = p_conversation and (c.kind = 'group' or (c.kind = 'community' and c.locality_id is null)))
    and public.completely_blocked((select auth.uid()), p_sender));
$$;

-- Staff can delete other people's messages for everyone: the community owner, and a group's creator, admins and managers.
create or replace function public.delete_message(p_message uuid, p_everyone boolean)
returns text[] language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or not public.is_member(m.conversation_id) then raise exception 'Not allowed'; end if;
  if not p_everyone then
    insert into public.message_hidden (user_id, message_id) values (auth.uid(), p_message)
      on conflict do nothing;
    return '{}';
  end if;
  if m.sender_id <> auth.uid()
     and not exists (select 1 from public.community_members cm
                      where cm.conversation_id = m.conversation_id and cm.user_id = auth.uid() and cm.role = 'owner')
     and public.group_rank(m.conversation_id, auth.uid()) < 2 then
    raise exception 'You can only delete your own messages for everyone.';
  end if;
  if m.deleted_at is not null then return '{}'; end if;
  update public.messages
     set deleted_at = now(), original_text = null, audio_path = null, media_path = null,
         media_name = null, media_type = null, media_size = null, duration_seconds = null
   where id = p_message;
  delete from public.message_translations where message_id = p_message;
  return array_remove(array[m.audio_path, m.media_path], null);
end;
$$;

-- Staff can also remove the stored files of a message they delete.
create policy "group staff removes files" on storage.objects for delete to authenticated
  using (bucket_id in ('chat-media', 'voice') and exists (select 1 from public.group_members g
    where g.user_id = (select auth.uid()) and g.role in ('creator', 'admin', 'manager')
      and g.conversation_id::text = (storage.foldername(name))[1]));

-- When someone leaves or is removed: the longest-serving admin (else manager, else member) becomes creator
-- if the creator left, and a group with nobody left is deleted.
create function public.group_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.conversations where id = old.conversation_id) then
    return null;
  end if;
  if old.role = 'creator' then
    update public.group_members set role = 'creator'
     where (conversation_id, user_id) = (
       select g.conversation_id, g.user_id from public.group_members g
        where g.conversation_id = old.conversation_id
        order by (g.role = 'admin') desc, (g.role = 'manager') desc, g.joined_at limit 1);
  end if;
  delete from public.conversations c
   where c.id = old.conversation_id and c.kind = 'group'
     and not exists (select 1 from public.group_members m where m.conversation_id = c.id);
  return null;
end;
$$;
revoke execute on function public.group_member_left() from public, anon, authenticated;
create trigger group_member_left after delete on public.group_members
  for each row execute function public.group_member_left();

-- Live updates: tell the person whose membership or invitation changed.
create function public.ping_group_person() returns trigger
language plpgsql security definer set search_path = public, realtime as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  perform public.ping_user((r ->> 'user_id')::uuid);
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function public.ping_group_person() from public, anon, authenticated;
create trigger ping_group_members after insert or update or delete on public.group_members
  for each row execute function public.ping_group_person();
create trigger ping_group_invites after insert or delete on public.group_invites
  for each row execute function public.ping_group_person();

-- Can this person be added straight away by `adder`? Otherwise they get an invitation.
create function public.can_add_to_group(p_target uuid, p_adder uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case coalesce((select pp.group_add from public.profile_private pp where pp.user_id = p_target), 'everyone')
           when 'everyone' then true
           when 'following' then exists (select 1 from public.follows f where f.follower_id = p_target and f.followed_id = p_adder)
           else false end;
$$;
revoke execute on function public.can_add_to_group(uuid, uuid), public.group_rank(uuid, uuid) from public, anon, authenticated;
grant execute on function public.group_rank(uuid, uuid) to authenticated;

-- Put people in, or invite them. Returns how many were added and how many invited.
create function public.add_people_to_group(p_conversation uuid, p_adder uuid, p_users uuid[])
returns table (added int, invited int)
language plpgsql security definer set search_path = '' as $$
declare who uuid; a int := 0; i int := 0; room int;
begin
  select 250 - (select count(*) from public.group_members where conversation_id = p_conversation)
             - (select count(*) from public.group_invites where conversation_id = p_conversation) into room;
  for who in select distinct u from unnest(p_users) as u where u is not null and u <> p_adder loop
    continue when exists (select 1 from public.group_members where conversation_id = p_conversation and user_id = who);
    continue when exists (select 1 from public.group_invites where conversation_id = p_conversation and user_id = who);
    continue when not exists (select 1 from public.profiles where id = who);
    continue when public.is_blocked(p_adder, who);
    if room <= 0 then raise exception 'A group can have up to 250 people.'; end if;
    if (select count(*) from public.group_members where user_id = who) >= 100 then continue; end if;
    if public.can_add_to_group(who, p_adder) then
      insert into public.group_members (conversation_id, user_id) values (p_conversation, who);
      a := a + 1;
    else
      insert into public.group_invites (conversation_id, user_id, invited_by) values (p_conversation, who, p_adder);
      i := i + 1;
    end if;
    room := room - 1;
  end loop;
  return query select a, i;
end;
$$;
revoke execute on function public.add_people_to_group(uuid, uuid, uuid[]) from public, anon, authenticated;

-- Actions ---------------------------------------------------------------------------------------------------------

create function public.create_group(p_name text, p_description text, p_members uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  n text := btrim(coalesce(p_name, ''));
  d text := btrim(coalesce(p_description, ''));
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if char_length(n) not between 2 and 50 then raise exception 'The name must be 2 to 50 characters.'; end if;
  if char_length(d) > 300 then raise exception 'The description can be up to 300 characters.'; end if;
  if (select count(distinct u) from unnest(coalesce(p_members, '{}')) as u where u <> auth.uid()) < 2 then
    raise exception 'Choose at least 2 other people.';
  end if;
  if (select count(*) from public.conversations
       where kind = 'group' and created_by = auth.uid() and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can create up to 5 groups a day.';
  end if;
  if (select count(*) from public.group_members where user_id = auth.uid()) >= 100 then
    raise exception 'You can be in up to 100 groups.';
  end if;
  insert into public.conversations (kind, name, description, created_by)
    values ('group', n, nullif(d, ''), auth.uid()) returning id into v;
  insert into public.group_members (conversation_id, user_id, role) values (v, auth.uid(), 'creator');
  perform public.add_people_to_group(v, auth.uid(), p_members);
  return v;
end;
$$;

-- Creator, admins and managers add people.
create function public.group_add_members(p_conversation uuid, p_users uuid[])
returns table (added int, invited int)
language plpgsql security definer set search_path = '' as $$
begin
  if public.group_rank(p_conversation, auth.uid()) < 2 then raise exception 'Only the creator, admins and managers can add people.'; end if;
  return query select * from public.add_people_to_group(p_conversation, auth.uid(), p_users);
end;
$$;

create function public.my_group_invites()
returns table (conversation_id uuid, name text, inviter_id uuid, inviter_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.conversation_id, c.name, i.invited_by, p.display_name, i.created_at
  from public.group_invites i
  join public.conversations c on c.id = i.conversation_id
  left join public.profiles p on p.id = i.invited_by
  where i.user_id = auth.uid()
  order by i.created_at desc
  limit 50;
$$;

create function public.respond_group_invite(p_conversation uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.group_invites where conversation_id = p_conversation and user_id = auth.uid()) then
    return;
  end if;
  if p_accept then
    if (select count(*) from public.group_members where conversation_id = p_conversation) >= 250 then
      delete from public.group_invites where conversation_id = p_conversation and user_id = auth.uid();
      raise exception 'This group is full.';
    end if;
    insert into public.group_members (conversation_id, user_id) values (p_conversation, auth.uid()) on conflict do nothing;
  end if;
  delete from public.group_invites where conversation_id = p_conversation and user_id = auth.uid();
end;
$$;

create function public.leave_group(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.group_members where conversation_id = p_conversation and user_id = auth.uid();
$$;

-- Creator and admins remove people of a lower rank. Managers cannot remove anyone.
create function public.remove_group_member(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user = auth.uid() then raise exception 'Use Leave group to leave.'; end if;
  if public.group_rank(p_conversation, auth.uid()) < 3
     or public.group_rank(p_conversation, auth.uid()) <= public.group_rank(p_conversation, p_user) then
    raise exception 'You cannot remove this person.';
  end if;
  delete from public.group_members where conversation_id = p_conversation and user_id = p_user;
end;
$$;

-- Creator and admins set roles: admin (4 besides the creator), manager (up to 20) or member.
create function public.set_group_role(p_conversation uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare mine int := public.group_rank(p_conversation, auth.uid()); theirs int := public.group_rank(p_conversation, p_user);
begin
  if p_role not in ('admin', 'manager', 'member') then raise exception 'Choose admin, manager or member.'; end if;
  if mine < 3 or theirs = 0 or p_user = auth.uid() or theirs = 4 then raise exception 'You cannot change this role.'; end if;
  -- Admins cannot demote other admins; only the creator can.
  if theirs >= mine then raise exception 'You cannot change this role.'; end if;
  if p_role = 'admin' and (select count(*) from public.group_members
                            where conversation_id = p_conversation and role = 'admin' and user_id <> p_user) >= 4 then
    raise exception 'A group can have up to 5 admins including the creator.';
  end if;
  if p_role = 'manager' and (select count(*) from public.group_members
                              where conversation_id = p_conversation and role = 'manager' and user_id <> p_user) >= 20 then
    raise exception 'A group can have up to 20 managers.';
  end if;
  update public.group_members set role = p_role where conversation_id = p_conversation and user_id = p_user;
end;
$$;

-- Ban for 12, 24 or 48 hours: the person can read but not write. p_hours = 0 lifts the ban.
create function public.ban_group_member(p_conversation uuid, p_user uuid, p_hours int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_hours not in (0, 12, 24, 48) then raise exception 'Choose 12, 24 or 48 hours.'; end if;
  if p_user = auth.uid() or public.group_rank(p_conversation, auth.uid()) < 2
     or public.group_rank(p_conversation, auth.uid()) <= public.group_rank(p_conversation, p_user) then
    raise exception 'You cannot ban this person.';
  end if;
  update public.group_members
     set banned_until = case when p_hours = 0 then null else now() + make_interval(hours => p_hours) end
   where conversation_id = p_conversation and user_id = p_user;
end;
$$;

create function public.group_members_list(p_conversation uuid)
returns table (user_id uuid, display_name text, avatar_path text, language text, role text, banned_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.display_name, case when public.photo_visible(p.id::text) then p.avatar_path end,
         p.language::text, m.role, case when m.banned_until > now() then m.banned_until end
  from public.group_members m
  join public.profiles p on p.id = m.user_id
  where m.conversation_id = p_conversation and public.is_member(p_conversation)
  order by case m.role when 'creator' then 0 when 'admin' then 1 when 'manager' then 2 else 3 end, p.display_name
  limit 250;
$$;

-- What the screen needs about a group in one call: name, description, my role, ban, counts.
create function public.group_info(p_conversation uuid)
returns table (name text, description text, my_role text, banned_until timestamptz, members int, invited int)
language sql stable security definer set search_path = '' as $$
  select c.name, c.description, g.role, case when g.banned_until > now() then g.banned_until end,
         (select count(*)::int from public.group_members x where x.conversation_id = c.id),
         (select count(*)::int from public.group_invites i where i.conversation_id = c.id)
  from public.conversations c
  join public.group_members g on g.conversation_id = c.id and g.user_id = auth.uid()
  where c.id = p_conversation and c.kind = 'group';
$$;

create function public.edit_group(p_conversation uuid, p_name text, p_description text) returns void
language plpgsql security definer set search_path = '' as $$
declare n text := btrim(coalesce(p_name, '')); d text := btrim(coalesce(p_description, ''));
begin
  if public.group_rank(p_conversation, auth.uid()) < 3 then raise exception 'Only the creator and admins can edit the group.'; end if;
  if char_length(n) not between 2 and 50 then raise exception 'The name must be 2 to 50 characters.'; end if;
  if char_length(d) > 300 then raise exception 'The description can be up to 300 characters.'; end if;
  update public.conversations set name = n, description = nullif(d, '') where id = p_conversation and kind = 'group';
end;
$$;

-- Only the creator deletes the group. The app removes the stored files first.
create function public.delete_group(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.group_rank(p_conversation, auth.uid()) < 4 then raise exception 'Only the creator can delete the group.'; end if;
  delete from public.conversations where id = p_conversation and kind = 'group';
end;
$$;

-- Lists ---------------------------------------------------------------------------------------------------------------

-- Pending invitations count on the Notifications bell.
create or replace function public.notification_count() returns int
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at)
  select (select count(*)::int from public.follow_requests r
            where r.target_id = auth.uid() and r.created_at > (select at from seen))
       + (select count(*)::int from public.follows f
            where f.followed_id = auth.uid() and f.created_at > (select at from seen))
       + (select count(*)::int from public.follow_accepts a
            where a.requester_id = auth.uid() and a.created_at > (select at from seen))
       + (select count(*)::int from public.group_invites i
            where i.user_id = auth.uid() and i.created_at > (select at from seen));
$$;

-- Unread messages now include groups (a muted group gives no badge; a banned member still reads).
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
        and m.created_at > coalesce(s.seen_at, '-infinity'))
    +
    (select count(*)::int
       from public.group_members gm
       join public.messages m on m.conversation_id = gm.conversation_id and m.sender_id <> gm.user_id
       left join public.chat_seen s on s.user_id = gm.user_id and s.conversation_id = gm.conversation_id
      where gm.user_id = auth.uid()
        and not exists (select 1 from public.chat_mutes mu
                         where mu.user_id = auth.uid() and mu.conversation_id = gm.conversation_id and mu.muted_until > now())
        and m.deleted_at is null
        and public.message_visible(m.conversation_id, m.sender_id)
        and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid())
        and m.created_at > greatest(coalesce(s.seen_at, '-infinity'), gm.joined_at)),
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

-- The chat list: one-to-one chats as before, plus groups (a group shows even before its first message).
drop function public.chat_list();
create function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int, muted boolean, kind text)
language sql stable security definer set search_path = '' as $$
  select * from (
    select c.id, p.display_name as name, p.avatar_path,
           case
             when m.deleted_at is not null then 'This message was deleted'
             when m.kind = 'text' then coalesce(t.body, m.original_text)
             when m.kind = 'voice' then 'Voice message'
             when m.kind = 'image' then coalesce(nullif(t.body, ''), m.original_text, 'Photo')
             when m.kind = 'video' then coalesce(nullif(t.body, ''), m.original_text, 'Video')
             when m.kind = 'file' then coalesce(nullif(t.body, ''), m.original_text, 'File')
           end as last_message,
           coalesce(m.created_at, c.created_at) as last_at,
           case when mu.muted_until > now() then 0 else
             (select count(*)::int from public.messages u
               where u.conversation_id = c.id and u.sender_id <> me.id and u.deleted_at is null
                 and not exists (select 1 from public.message_hidden h where h.message_id = u.id and h.user_id = me.id)
                 and u.created_at > coalesce(
                   (select s.seen_at from public.chat_seen s where s.user_id = me.id and s.conversation_id = c.id),
                   '-infinity')) end as unread,
           coalesce(mu.muted_until > now(), false) as muted,
           'direct'::text as kind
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

    union all

    select c.id, c.name, c.avatar_path,
           case
             when m.id is null then 'No messages yet'
             when m.deleted_at is not null then 'This message was deleted'
             else coalesce(sp.display_name || ': ', '') || case
               when m.kind = 'text' then coalesce(t.body, m.original_text)
               when m.kind = 'voice' then 'Voice message'
               when m.kind = 'image' then coalesce(nullif(t.body, ''), m.original_text, 'Photo')
               when m.kind = 'video' then coalesce(nullif(t.body, ''), m.original_text, 'Video')
               else coalesce(nullif(t.body, ''), m.original_text, 'File') end
           end,
           coalesce(m.created_at, c.created_at),
           case when mu.muted_until > now() then 0 else
             (select count(*)::int from public.messages u
               where u.conversation_id = c.id and u.sender_id <> me.id and u.deleted_at is null
                 and public.message_visible(c.id, u.sender_id)
                 and not exists (select 1 from public.message_hidden h where h.message_id = u.id and h.user_id = me.id)
                 and u.created_at > greatest(
                   coalesce((select s.seen_at from public.chat_seen s where s.user_id = me.id and s.conversation_id = c.id), '-infinity'),
                   gm.joined_at)) end,
           coalesce(mu.muted_until > now(), false),
           'group'::text
    from public.group_members gm
    join public.conversations c on c.id = gm.conversation_id and c.kind = 'group'
    join public.profiles me on me.id = gm.user_id
    left join public.chat_mutes mu on mu.user_id = me.id and mu.conversation_id = c.id
    left join lateral (
      select x.id, x.kind, x.sender_id, x.original_text, x.created_at, x.deleted_at from public.messages x
      where x.conversation_id = c.id
        and public.message_visible(c.id, x.sender_id)
        and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = me.id)
      order by x.created_at desc limit 1
    ) m on true
    left join public.profiles sp on sp.id = m.sender_id and m.sender_id <> me.id
    left join public.message_translations t
      on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
    where gm.user_id = auth.uid()
  ) q
  order by 5 desc;
$$;

-- Permissions
revoke execute on function
  public.create_group(text, text, uuid[]), public.group_add_members(uuid, uuid[]), public.my_group_invites(),
  public.respond_group_invite(uuid, boolean), public.leave_group(uuid), public.remove_group_member(uuid, uuid),
  public.set_group_role(uuid, uuid, text), public.ban_group_member(uuid, uuid, int), public.group_members_list(uuid),
  public.group_info(uuid), public.edit_group(uuid, text, text), public.delete_group(uuid), public.chat_list()
  from public, anon;
grant execute on function
  public.create_group(text, text, uuid[]), public.group_add_members(uuid, uuid[]), public.my_group_invites(),
  public.respond_group_invite(uuid, boolean), public.leave_group(uuid), public.remove_group_member(uuid, uuid),
  public.set_group_role(uuid, uuid, text), public.ban_group_member(uuid, uuid, int), public.group_members_list(uuid),
  public.group_info(uuid), public.edit_group(uuid, text, text), public.delete_group(uuid), public.chat_list()
  to authenticated;
