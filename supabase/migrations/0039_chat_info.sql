-- Chat info page: clear a chat for me only, groups in common, groups I can add someone to, and storage totals.

-- A chat that was cleared stays in the chat list (empty), because messages exist but are all hidden for me.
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
      and (m.id is not null or exists (select 1 from public.messages any_m where any_m.conversation_id = c.id))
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

-- Clear chat: hide every message for ME only. The other people keep their messages. The chat stays in the list.
create function public.clear_chat(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_conversation) then raise exception 'Not allowed'; end if;
  insert into public.message_hidden (user_id, message_id)
    select auth.uid(), m.id from public.messages m where m.conversation_id = p_conversation
  on conflict do nothing;
end;
$$;

-- Groups both of us are in, with a short list of who is in each.
create function public.mutual_groups(p_user uuid)
returns table (conversation_id uuid, name text, members int, preview text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name,
         (select count(*)::int from public.group_members x where x.conversation_id = c.id),
         (select string_agg(n.display_name, ', ') from (
            select p.display_name from public.group_members x join public.profiles p on p.id = x.user_id
            where x.conversation_id = c.id order by x.joined_at limit 4) n)
  from public.group_members a
  join public.group_members b on b.conversation_id = a.conversation_id and b.user_id = p_user
  join public.conversations c on c.id = a.conversation_id and c.kind = 'group'
  where a.user_id = auth.uid() and p_user <> auth.uid()
    and not public.is_blocked(auth.uid(), p_user)
  order by c.name
  limit 100;
$$;

-- My groups where I may add people (manager or higher) and this person is not in or invited yet.
create function public.addable_groups(p_user uuid)
returns table (conversation_id uuid, name text, members int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, (select count(*)::int from public.group_members x where x.conversation_id = c.id)
  from public.group_members a
  join public.conversations c on c.id = a.conversation_id and c.kind = 'group'
  where a.user_id = auth.uid() and public.group_rank(c.id, auth.uid()) >= 2 and p_user <> auth.uid()
    and not public.is_blocked(auth.uid(), p_user)
    and not exists (select 1 from public.group_members x where x.conversation_id = c.id and x.user_id = p_user)
    and not exists (select 1 from public.group_invites i where i.conversation_id = c.id and i.user_id = p_user)
  order by c.name
  limit 100;
$$;

-- Counts and total size of what was shared in a chat, as I can see it.
create function public.chat_storage(p_conversation uuid)
returns table (media int, files int, links int, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where m.kind in ('image', 'video'))::int,
         count(*) filter (where m.kind = 'file')::int,
         count(*) filter (where m.kind = 'text' and m.original_text ~* 'https?://')::int,
         coalesce(sum(m.media_size) filter (where m.kind in ('image', 'video', 'file')), 0)::bigint
  from public.messages m
  where m.conversation_id = p_conversation and public.is_member(p_conversation) and m.deleted_at is null
    and public.message_visible(p_conversation, m.sender_id)
    and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid());
$$;

revoke execute on function public.chat_list(), public.clear_chat(uuid), public.mutual_groups(uuid), public.addable_groups(uuid), public.chat_storage(uuid) from public, anon;
grant execute on function public.chat_list(), public.clear_chat(uuid), public.mutual_groups(uuid), public.addable_groups(uuid), public.chat_storage(uuid) to authenticated;
