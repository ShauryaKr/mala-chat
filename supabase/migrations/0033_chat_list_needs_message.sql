-- A chat shows in the list only once it has a message I can see.
-- Opening someone's profile and pressing Message no longer puts an empty chat in my list.
-- (This also covers a deleted chat: it stays out until a new message arrives.)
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
  order by 5 desc;
$$;

revoke execute on function public.chat_list() from public, anon;
grant execute on function public.chat_list() to authenticated;
