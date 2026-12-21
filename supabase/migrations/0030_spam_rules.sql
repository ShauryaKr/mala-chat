-- Message requests: "You may know" vs "Spam".
-- A stranger is someone for whom none of these are true: they follow me, I follow them,
-- I have a pending follow request to them, we share a community.
-- A request goes to Spam only if the sender is a stranger AND at least one of these is true:
--   * a message from them has a web link or a phone number,
--   * they started chats with more than 10 different people in the last 24 hours,
--   * 100 or more people have blocked them.
-- Everyone else lands in "You may know". The column is still called "known": known = not spam.
create or replace function public.message_requests()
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
