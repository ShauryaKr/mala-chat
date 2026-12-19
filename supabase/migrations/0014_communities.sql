-- User-created communities.
--
-- A community is a second kind of conversation, with a member list instead of two people.
-- Because it lives in the same tables, messages, photos, voice notes, edit, delete and
-- translation all work in a community without any extra code.

-- Conversations: one-to-one chats ('direct') and communities ('community') -----------------

alter table public.conversations
  alter column user_a drop not null,
  alter column user_b drop not null,
  add column kind        text not null default 'direct' check (kind in ('direct', 'community')),
  add column name        text check (char_length(name) between 2 and 50),
  add column description text check (char_length(description) <= 300),
  add column avatar_path text,
  add column created_by  uuid references public.profiles(id) on delete set null;

alter table public.conversations add constraint conversations_kind_shape check (
  (kind = 'direct' and user_a is not null and user_b is not null)
  or (kind = 'community' and name is not null and user_a is null and user_b is null)
);

-- Names are unique, ignoring capital letters.
create unique index conversations_community_name on public.conversations (lower(name))
  where kind = 'community';

create table public.community_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  role            text not null default 'member' check (role in ('owner', 'member')),
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index on public.community_members (user_id);

-- People the creator removed. They cannot join again.
create table public.community_bans (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- Reports about a message. Only the server (and the admin) can read them.
create table public.message_reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid references public.profiles(id) on delete set null,
  message_id      uuid not null,
  conversation_id uuid not null,
  sender_id       uuid,
  kind            text,
  snapshot        text,                -- the words at the time, in case the message is deleted later
  reason          text not null check (reason in ('spam', 'abuse', 'sexual', 'violence', 'other')),
  note            text check (char_length(note) <= 500),
  created_at      timestamptz not null default now(),
  unique (reporter_id, message_id)
);

alter table public.community_members enable row level security;
alter table public.community_bans    enable row level security;
alter table public.message_reports   enable row level security;
revoke all on public.community_members, public.community_bans, public.message_reports from anon, authenticated;
grant select on public.community_members to authenticated;
grant all on public.community_members, public.community_bans, public.message_reports to service_role;

-- Who is in a chat or community --------------------------------------------------------

create or replace function public.is_member(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
    where c.id = conv and (
      auth.uid() in (c.user_a, c.user_b)
      or exists (select 1 from public.community_members m
                 where m.conversation_id = c.id and m.user_id = auth.uid())));
$$;

create or replace function public.can_send(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
    where c.id = conv and (
      (c.kind = 'direct' and auth.uid() in (c.user_a, c.user_b)
        and not public.is_blocked(c.user_a, c.user_b))
      or (c.kind = 'community'
        and exists (select 1 from public.community_members m
                    where m.conversation_id = c.id and m.user_id = auth.uid()))));
$$;

-- True when you and `other` are in at least one community together.
create function public.shares_community(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_members a
    join public.community_members b on b.conversation_id = a.conversation_id
    where a.user_id = auth.uid() and b.user_id = other);
$$;
create function public.shares_community_text(other text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_members a
    join public.community_members b on b.conversation_id = a.conversation_id
    where a.user_id = auth.uid() and b.user_id::text = other);
$$;
revoke execute on function public.shares_community(uuid), public.shares_community_text(text)
  from public, anon;
grant execute on function public.shares_community(uuid), public.shares_community_text(text)
  to authenticated;

create policy "see own communities" on public.community_members for select to authenticated
  using (public.is_member(conversation_id));

drop policy "see own chats" on public.conversations;
create policy "see own chats" on public.conversations for select to authenticated
  using (public.is_member(id));

-- Members can see each other's name, photo and language.
drop policy "see self and chat partners" on public.profiles;
create policy "see self and chat partners" on public.profiles for select to authenticated
  using (id = auth.uid()
    or exists (select 1 from public.conversations c
      where (c.user_a = auth.uid() and c.user_b = profiles.id)
         or (c.user_b = auth.uid() and c.user_a = profiles.id))
    or public.shares_community(id));

drop policy "see own and chat partner photos" on storage.objects;
create policy "see own and chat partner photos" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.conversations c
      where auth.uid() in (c.user_a, c.user_b)
        and (storage.foldername(name))[1] in (c.user_a::text, c.user_b::text))
    or public.shares_community_text((storage.foldername(name))[1])));

-- Community photos: any signed-in person can see them, since communities can be browsed.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-avatars', 'community-avatars', false, 2097152, '{image/jpeg,image/png,image/webp}');
create policy "upload community photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'community-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete own community photo" on storage.objects for delete to authenticated
  using (bucket_id = 'community-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "see community photos" on storage.objects for select to authenticated
  using (bucket_id = 'community-avatars');

-- The creator can remove files other people uploaded to their community.
create policy "community owner removes files" on storage.objects for delete to authenticated
  using (bucket_id in ('chat-media', 'voice') and exists (select 1 from public.community_members m
    where m.user_id = (select auth.uid()) and m.role = 'owner'
      and m.conversation_id::text = (storage.foldername(name))[1]));

-- Calls are for two people only.
create function public.direct_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select kind from public.conversations where id = new.conversation_id) <> 'direct' then
    raise exception 'Calls are for one-to-one chats.';
  end if;
  return new;
end;
$$;
revoke execute on function public.direct_only() from public, anon, authenticated;
create trigger calls_direct_only before insert on public.calls
  for each row execute function public.direct_only();

-- When a member leaves: pass the community to the longest-standing member if the creator left,
-- and remove the community when nobody is left.
create function public.community_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.conversations where id = old.conversation_id) then
    return null;      -- the whole community is being deleted
  end if;
  if old.role = 'owner' then
    update public.community_members set role = 'owner'
     where (conversation_id, user_id) = (
       select conversation_id, user_id from public.community_members
        where conversation_id = old.conversation_id order by joined_at limit 1);
  end if;
  delete from public.conversations c
   where c.id = old.conversation_id and c.kind = 'community'
     and not exists (select 1 from public.community_members m where m.conversation_id = c.id);
  return null;
end;
$$;
revoke execute on function public.community_member_left() from public, anon, authenticated;
create trigger community_member_left after delete on public.community_members
  for each row execute function public.community_member_left();

-- Actions -------------------------------------------------------------------------------

create function public.create_community(p_name text, p_description text, p_avatar_path text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  n text := btrim(coalesce(p_name, ''));
  d text := btrim(coalesce(p_description, ''));
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if char_length(n) not between 2 and 50 then raise exception 'The name must be 2 to 50 characters.'; end if;
  if char_length(d) > 300 then raise exception 'The description can be up to 300 characters.'; end if;
  if p_avatar_path is not null and p_avatar_path not like auth.uid()::text || '/%' then
    raise exception 'That photo is not valid.';
  end if;
  if (select count(*) from public.conversations
       where kind = 'community' and created_by = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'You can create up to 3 communities a day.';
  end if;
  if (select count(*) from public.community_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 communities.';
  end if;
  insert into public.conversations (kind, name, description, avatar_path, created_by)
    values ('community', n, nullif(d, ''), p_avatar_path, auth.uid())
    returning id into v;
  insert into public.community_members (conversation_id, user_id, role) values (v, auth.uid(), 'owner');
  return v;
exception when unique_violation then
  raise exception 'A community with that name already exists.';
end;
$$;

-- Browse and search. Communities you are in come first, then the most recently active.
create function public.list_communities(p_query text default null)
returns table (conversation_id uuid, name text, description text, avatar_path text,
               members int, joined boolean, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.description, c.avatar_path,
         (select count(*)::int from public.community_members m where m.conversation_id = c.id),
         exists (select 1 from public.community_members m
                 where m.conversation_id = c.id and m.user_id = auth.uid()),
         coalesce((select max(x.created_at) from public.messages x where x.conversation_id = c.id), c.created_at)
  from public.conversations c
  where c.kind = 'community' and auth.uid() is not null
    and (btrim(coalesce(p_query, '')) = ''
         or c.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or c.description ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  order by 6 desc, 7 desc
  limit 100;
$$;

create function public.join_community(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.conversations where id = p_conversation and kind = 'community') then
    raise exception 'That community does not exist.';
  end if;
  if exists (select 1 from public.community_bans where conversation_id = p_conversation and user_id = auth.uid()) then
    raise exception 'You were removed from this community.';
  end if;
  if (select count(*) from public.community_members where conversation_id = p_conversation) >= 1000 then
    raise exception 'This community is full.';
  end if;
  if (select count(*) from public.community_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 communities.';
  end if;
  insert into public.community_members (conversation_id, user_id) values (p_conversation, auth.uid())
    on conflict do nothing;
end;
$$;

create function public.leave_community(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.community_members where conversation_id = p_conversation and user_id = auth.uid();
$$;

-- The creator removes a member, who cannot join again.
create function public.remove_member(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.community_members
                 where conversation_id = p_conversation and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the creator can remove members.';
  end if;
  if p_user = auth.uid() then raise exception 'Use Leave to leave your own community.'; end if;
  delete from public.community_members where conversation_id = p_conversation and user_id = p_user;
  insert into public.community_bans (conversation_id, user_id) values (p_conversation, p_user)
    on conflict do nothing;
end;
$$;

-- The creator deletes the community. The app removes its stored files first.
create function public.delete_community(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.community_members
                 where conversation_id = p_conversation and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the creator can delete the community.';
  end if;
  delete from public.conversations where id = p_conversation and kind = 'community';
end;
$$;

create function public.community_members_list(p_conversation uuid)
returns table (user_id uuid, display_name text, avatar_path text, language text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.display_name, p.avatar_path, p.language::text, m.role
  from public.community_members m
  join public.profiles p on p.id = m.user_id
  where m.conversation_id = p_conversation and public.is_member(p_conversation)
  order by (m.role = 'owner') desc, p.display_name
  limit 1000;
$$;

-- Report a message from someone else, in a chat or a community.
create function public.report_message(p_message uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or not public.is_member(m.conversation_id) or m.sender_id = auth.uid() then
    raise exception 'You cannot report this message.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'abuse', 'sexual', 'violence', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if (select count(*) from public.message_reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.message_reports
    (reporter_id, message_id, conversation_id, sender_id, kind, snapshot, reason, note)
  values
    (auth.uid(), m.id, m.conversation_id, m.sender_id, m.kind, m.original_text, p_reason,
     nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  on conflict (reporter_id, message_id) do nothing;
end;
$$;

-- Delete for everyone: the sender, or the creator of a community, can erase a message.
-- Returns the stored files to remove, which the app then deletes from storage.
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
  if m.sender_id <> auth.uid() and not exists (
       select 1 from public.community_members cm
        where cm.conversation_id = m.conversation_id and cm.user_id = auth.uid() and cm.role = 'owner') then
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

revoke execute on function
  public.create_community(text, text, text), public.list_communities(text),
  public.join_community(uuid), public.leave_community(uuid), public.remove_member(uuid, uuid),
  public.delete_community(uuid), public.community_members_list(uuid),
  public.report_message(uuid, text, text)
  from public, anon;
grant execute on function
  public.create_community(text, text, text), public.list_communities(text),
  public.join_community(uuid), public.leave_community(uuid), public.remove_member(uuid, uuid),
  public.delete_community(uuid), public.community_members_list(uuid),
  public.report_message(uuid, text, text)
  to authenticated;
