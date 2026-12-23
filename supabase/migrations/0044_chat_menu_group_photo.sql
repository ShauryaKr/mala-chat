-- The chat list's hold menu (pin, mark as read or unread, clear, delete) and group photos.
--
--  * Pin: up to 5 chats stay at the top of your own list.
--  * Mark as unread: a dot on the chat, only for you, until you open it.
--  * Mark as read from the menu: takes your number away but does NOT tell the sender. Blue ticks still need the chat to be opened.
--  * Delete chat now really leaves the list (a deleted chat used to stay, empty). It comes back with the next new message.
--  * Group photo: only the creator and admins can change it, and only people in the group can see it.

-- Read marks --------------------------------------------------------------------------------------------------------

-- seen_at   = the chat was opened (this is what blue ticks use).
-- quiet_at  = marked as read from the list (never shown to anyone else).
alter table public.chat_seen
  add column quiet_at      timestamptz,
  add column marked_unread boolean not null default false;

create or replace function public.mark_chat_seen(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.chat_seen (user_id, conversation_id, seen_at)
  select auth.uid(), c.id, now() from public.conversations c
  where c.id = p_conversation and public.is_member(c.id)
  on conflict (user_id, conversation_id) do update set seen_at = excluded.seen_at, marked_unread = false;
$$;

-- A first row made here gets a seen_at from long ago, so it can never count as having opened the chat.
create function public.mark_chat(p_conversation uuid, p_unread boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_conversation) then raise exception 'Not allowed'; end if;
  insert into public.chat_seen (user_id, conversation_id, seen_at, quiet_at, marked_unread)
  values (auth.uid(), p_conversation, 'epoch'::timestamptz, case when p_unread then null else now() end, p_unread)
  on conflict (user_id, conversation_id) do update
    set marked_unread = excluded.marked_unread,
        quiet_at = case when p_unread then public.chat_seen.quiet_at else now() end;
  perform public.ping_user(auth.uid());
end;
$$;

-- Pins --------------------------------------------------------------------------------------------------------------

create table public.chat_pins (
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  pinned_at       timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table public.chat_pins enable row level security;
revoke all on public.chat_pins from anon, authenticated;
grant all on public.chat_pins to service_role;

-- The list ----------------------------------------------------------------------------------------------------------

drop function public.chat_list();
create function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int, muted boolean, kind text, pinned boolean, marked_unread boolean)
language sql stable security definer set search_path = '' as $$
  select q.id, q.name, q.avatar_path, q.last_message, q.last_at, q.unread, q.muted, q.kind, q.pinned, q.marked_unread
  from (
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
                 and u.created_at > greatest(coalesce(s.seen_at, '-infinity'), coalesce(s.quiet_at, '-infinity'))) end as unread,
           coalesce(mu.muted_until > now(), false) as muted,
           'direct'::text as kind,
           pn.user_id is not null as pinned,
           coalesce(s.marked_unread, false) as marked_unread
    from public.conversations c
    join public.profiles me on me.id = auth.uid()
    join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
    left join public.chat_mutes mu on mu.user_id = me.id and mu.conversation_id = c.id
    left join public.chat_seen s on s.user_id = me.id and s.conversation_id = c.id
    left join public.chat_pins pn on pn.user_id = me.id and pn.conversation_id = c.id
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
      -- A cleared chat stays (empty). A deleted one is gone until something new arrives.
      and (m.id is not null or (
        exists (select 1 from public.messages any_m where any_m.conversation_id = c.id)
        and not exists (select 1 from public.chat_hidden hd where hd.user_id = me.id and hd.conversation_id = c.id)))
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
                 and u.created_at > greatest(coalesce(s.seen_at, '-infinity'), coalesce(s.quiet_at, '-infinity'), gm.joined_at)) end,
           coalesce(mu.muted_until > now(), false),
           'group'::text,
           pn.user_id is not null,
           coalesce(s.marked_unread, false)
    from public.group_members gm
    join public.conversations c on c.id = gm.conversation_id and c.kind = 'group'
    join public.profiles me on me.id = gm.user_id
    left join public.chat_mutes mu on mu.user_id = me.id and mu.conversation_id = c.id
    left join public.chat_seen s on s.user_id = me.id and s.conversation_id = c.id
    left join public.chat_pins pn on pn.user_id = me.id and pn.conversation_id = c.id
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
      and (m.id is not null
        -- Being added again after leaving brings it back too.
        or not exists (select 1 from public.chat_hidden hd where hd.user_id = me.id and hd.conversation_id = c.id and hd.hidden_at > gm.joined_at))
  ) q
  order by q.pinned desc, q.last_at desc;
$$;

-- The badge on Chats adds up exactly what the list shows. A chat marked as unread counts as one.
create or replace function public.unread_counts()
returns table (messages int, missed_calls int)
language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(greatest(l.unread, case when l.marked_unread and not l.muted then 1 else 0 end)), 0)::int
       from public.chat_list() l),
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

-- Only chats you can see in the list count towards the 5, so an old pin on a blocked chat never takes a place.
create function public.pin_chat(p_conversation uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_conversation) then raise exception 'Not allowed'; end if;
  if not p_on then
    delete from public.chat_pins where user_id = auth.uid() and conversation_id = p_conversation;
  else
    -- One at a time per person, so two quick taps can't pin a sixth.
    perform pg_advisory_xact_lock(hashtext('pin:' || auth.uid()::text));
    if not exists (select 1 from public.chat_list() l where l.conversation_id = p_conversation) then raise exception 'Not allowed'; end if;
    if (select count(*) from public.chat_list() l where l.pinned and l.conversation_id <> p_conversation) >= 5 then
      raise exception 'You can pin up to 5 chats.';
    end if;
    insert into public.chat_pins (user_id, conversation_id) values (auth.uid(), p_conversation) on conflict do nothing;
  end if;
  perform public.ping_user(auth.uid());
end;
$$;

-- Clear and delete ----------------------------------------------------------------------------------------------------

-- Clearing keeps the chat in the list, even if it had been deleted once before.
create or replace function public.clear_chat(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_conversation) then raise exception 'Not allowed'; end if;
  insert into public.message_hidden (user_id, message_id)
    select auth.uid(), m.id from public.messages m where m.conversation_id = p_conversation
  on conflict do nothing;
  delete from public.chat_hidden where user_id = auth.uid() and conversation_id = p_conversation;
  perform public.ping_user(auth.uid());
end;
$$;

-- Delete for me only. Works for groups too: you stay a member, and the group returns with the next message.
create or replace function public.delete_chat(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.conversations c
    where c.id = p_conversation and c.kind in ('direct', 'group') and public.is_member(c.id)) then
    raise exception 'Not allowed';
  end if;
  insert into public.message_hidden (user_id, message_id)
    select auth.uid(), m.id from public.messages m where m.conversation_id = p_conversation
  on conflict do nothing;
  insert into public.chat_hidden (user_id, conversation_id) values (auth.uid(), p_conversation)
  on conflict (user_id, conversation_id) do update set hidden_at = now();
  delete from public.chat_pins where user_id = auth.uid() and conversation_id = p_conversation;
  update public.chat_seen set marked_unread = false where user_id = auth.uid() and conversation_id = p_conversation;
  perform public.ping_user(auth.uid());
end;
$$;

-- Group photo -----------------------------------------------------------------------------------------------------------

-- Files are kept as <group id>/<time>. Members can see them; the creator and admins can add and remove them.
create function public.group_photo_ok(p_folder text, p_change boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m
                  where m.conversation_id::text = p_folder and m.user_id = auth.uid()
                    and (not p_change or m.role in ('creator', 'admin')));
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-avatars', 'group-avatars', false, 5242880, '{image/jpeg,image/png,image/webp}');
create policy "group photo add" on storage.objects for insert to authenticated
  with check (bucket_id = 'group-avatars' and public.group_photo_ok((storage.foldername(name))[1], true));
create policy "group photo remove" on storage.objects for delete to authenticated
  using (bucket_id = 'group-avatars' and public.group_photo_ok((storage.foldername(name))[1], true));
create policy "group photo see" on storage.objects for select to authenticated
  using (bucket_id = 'group-avatars' and public.group_photo_ok((storage.foldername(name))[1], false));

drop function public.group_info(uuid);
create function public.group_info(p_conversation uuid)
returns table (name text, description text, my_role text, banned_until timestamptz, members int, invited int, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select c.name, c.description, g.role, case when g.banned_until > now() then g.banned_until end,
         (select count(*)::int from public.group_members x where x.conversation_id = c.id),
         (select count(*)::int from public.group_invites i where i.conversation_id = c.id),
         c.avatar_path
  from public.conversations c
  join public.group_members g on g.conversation_id = c.id and g.user_id = auth.uid()
  where c.id = p_conversation and c.kind = 'group';
$$;

-- Null removes the photo. The app deletes the old file itself.
create function public.set_group_photo(p_conversation uuid, p_avatar_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.group_rank(p_conversation, auth.uid()) < 3 then raise exception 'Only the creator and admins can change the photo.'; end if;
  if p_avatar_path is not null and p_avatar_path not like p_conversation::text || '/%' then raise exception 'That photo is not valid.'; end if;
  update public.conversations set avatar_path = p_avatar_path where id = p_conversation and kind = 'group';
end;
$$;

-- Permissions -----------------------------------------------------------------------------------------------------------

revoke execute on function public.chat_list(), public.mark_chat(uuid, boolean), public.pin_chat(uuid, boolean),
  public.group_info(uuid), public.set_group_photo(uuid, text), public.group_photo_ok(text, boolean) from public, anon;
grant execute on function public.chat_list(), public.mark_chat(uuid, boolean), public.pin_chat(uuid, boolean),
  public.group_info(uuid), public.set_group_photo(uuid, text), public.group_photo_ok(text, boolean) to authenticated;
