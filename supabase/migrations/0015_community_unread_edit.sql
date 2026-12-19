-- Unread badges for communities, and editing a community.

-- Opening a community counts as reading it, using the same table as one-to-one chats.
create or replace function public.mark_chat_seen(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.chat_seen (user_id, conversation_id, seen_at)
  select auth.uid(), c.id, now() from public.conversations c
  where c.id = p_conversation and public.is_member(c.id)
  on conflict (user_id, conversation_id) do update set seen_at = excluded.seen_at;
$$;

-- Unread messages across all your communities, for the badge on the Communities tab.
-- Only messages after you joined count, and the number stops at 100.
create function public.community_unread_total() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select 1
    from public.community_members cm
    join public.messages m on m.conversation_id = cm.conversation_id and m.sender_id <> cm.user_id
    left join public.chat_seen s on s.user_id = cm.user_id and s.conversation_id = cm.conversation_id
    where cm.user_id = auth.uid()
      and m.deleted_at is null
      and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = cm.user_id)
      and m.created_at > greatest(coalesce(s.seen_at, '-infinity'), cm.joined_at)
    limit 100
  ) unread;
$$;

-- The community list now also says how many unread messages each community has.
drop function public.list_communities(text);
create function public.list_communities(p_query text default null)
returns table (conversation_id uuid, name text, description text, avatar_path text,
               members int, joined boolean, last_at timestamptz, unread int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.description, c.avatar_path,
         (select count(*)::int from public.community_members m where m.conversation_id = c.id),
         exists (select 1 from public.community_members m
                 where m.conversation_id = c.id and m.user_id = auth.uid()),
         coalesce((select max(x.created_at) from public.messages x where x.conversation_id = c.id), c.created_at),
         coalesce((
           select count(*)::int from (
             select 1
             from public.community_members cm
             join public.messages x on x.conversation_id = cm.conversation_id and x.sender_id <> cm.user_id
             left join public.chat_seen s on s.user_id = cm.user_id and s.conversation_id = cm.conversation_id
             where cm.conversation_id = c.id and cm.user_id = auth.uid()
               and x.deleted_at is null
               and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = cm.user_id)
               and x.created_at > greatest(coalesce(s.seen_at, '-infinity'), cm.joined_at)
             limit 100
           ) u), 0)
  from public.conversations c
  where c.kind = 'community' and auth.uid() is not null
    and (btrim(coalesce(p_query, '')) = ''
         or c.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or c.description ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  order by 6 desc, 7 desc
  limit 100;
$$;

-- The creator changes the name, description or photo. A null photo keeps the current one.
create function public.edit_community(p_conversation uuid, p_name text, p_description text, p_avatar_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(coalesce(p_name, ''));
  d text := btrim(coalesce(p_description, ''));
begin
  if not exists (select 1 from public.community_members
                 where conversation_id = p_conversation and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the creator can edit the community.';
  end if;
  if char_length(n) not between 2 and 50 then raise exception 'The name must be 2 to 50 characters.'; end if;
  if char_length(d) > 300 then raise exception 'The description can be up to 300 characters.'; end if;
  if p_avatar_path is not null and p_avatar_path not like auth.uid()::text || '/%' then
    raise exception 'That photo is not valid.';
  end if;
  update public.conversations
     set name = n, description = nullif(d, ''), avatar_path = coalesce(p_avatar_path, avatar_path)
   where id = p_conversation and kind = 'community';
exception when unique_violation then
  raise exception 'A community with that name already exists.';
end;
$$;

revoke execute on function public.community_unread_total(), public.list_communities(text),
  public.edit_community(uuid, text, text, text) from public, anon;
grant execute on function public.community_unread_total(), public.list_communities(text),
  public.edit_community(uuid, text, text, text) to authenticated;
