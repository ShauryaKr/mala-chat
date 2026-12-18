-- chat_list reads chat_seen, which people cannot read directly (0010 closed it).
-- Run as the function owner instead. Safe: every row is limited to conversations that
-- belong to auth.uid(), exactly as before.
create or replace function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int)
language sql stable security definer set search_path = '' as $$
  select c.id, p.display_name, p.avatar_path,
         coalesce(t.body, m.original_text),
         coalesce(m.created_at, c.created_at),
         (select count(*)::int from public.messages u
           where u.conversation_id = c.id and u.sender_id <> me.id
             and u.created_at > coalesce(
               (select s.seen_at from public.chat_seen s where s.user_id = me.id and s.conversation_id = c.id),
               '-infinity'))
  from public.conversations c
  join public.profiles me on me.id = auth.uid()
  join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
  left join lateral (
    select x.id, x.sender_id, x.original_text, x.created_at from public.messages x
    where x.conversation_id = c.id order by x.created_at desc limit 1
  ) m on true
  left join public.message_translations t
    on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
  where me.id in (c.user_a, c.user_b)
  order by 5 desc;
$$;

revoke execute on function public.chat_list() from public, anon;
grant execute on function public.chat_list() to authenticated;
