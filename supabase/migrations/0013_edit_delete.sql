-- Mala.chat: edit a message (first hour), delete for me, delete for everyone, captions on media.

alter table public.messages
  add column edited_at timestamptz,
  add column deleted_at timestamptz;

-- A deleted message keeps its row (so the chat shows "This message was deleted") but no content.
alter table public.messages drop constraint messages_content_check;
alter table public.messages add constraint messages_content_check check (
  deleted_at is not null
  or (kind = 'text' and original_text is not null)
  or (kind = 'voice' and audio_path is not null)
  or (kind in ('image','video','file') and media_path is not null));

-- "Delete for me": hides a message from one person only.
create table public.message_hidden (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  primary key (user_id, message_id)
);
alter table public.message_hidden enable row level security;
revoke all on public.message_hidden from anon, authenticated;
grant select on public.message_hidden to authenticated;
create policy "see own hidden" on public.message_hidden for select to authenticated
  using (user_id = (select auth.uid()));

drop policy "read chat messages" on public.messages;
create policy "read chat messages" on public.messages for select to authenticated
  using (public.is_member(conversation_id)
    and not exists (select 1 from public.message_hidden h
      where h.message_id = messages.id and h.user_id = (select auth.uid())));

-- Edit your own message, in the first hour. The saved translation is dropped so it is made again.
create function public.edit_message(p_message uuid, p_text text, p_language public.lang_code)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages; clean text := btrim(coalesce(p_text, ''));
begin
  select * into m from public.messages where id = p_message;
  if not found or m.sender_id <> auth.uid() or m.deleted_at is not null
     or not public.can_send(m.conversation_id) then
    raise exception 'Not allowed';
  end if;
  if m.kind = 'voice' then raise exception 'Voice notes cannot be edited'; end if;
  if m.created_at < now() - interval '1 hour' then
    raise exception 'You can only edit a message in the first hour.';
  end if;
  if char_length(clean) > 4000 then raise exception 'That message is too long.'; end if;
  if m.kind = 'text' and clean = '' then raise exception 'A message cannot be empty.'; end if;
  update public.messages
     set original_text = case when m.kind = 'text' then clean else nullif(clean, '') end,
         original_language = p_language,
         edited_at = now()
   where id = p_message;
  delete from public.message_translations where message_id = p_message;
end;
$$;

-- Delete for me (hides it) or for everyone (erases it, sender only).
-- Returns the stored files to remove, which the app then deletes from storage.
create function public.delete_message(p_message uuid, p_everyone boolean)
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
  if m.sender_id <> auth.uid() then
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

revoke execute on function public.edit_message(uuid, text, public.lang_code),
  public.delete_message(uuid, boolean) from public, anon;
grant execute on function public.edit_message(uuid, text, public.lang_code),
  public.delete_message(uuid, boolean) to authenticated;

-- The person who uploaded a file may remove it (used after "delete for everyone").
create policy "delete own chat files" on storage.objects for delete to authenticated
  using (bucket_id in ('chat-media', 'voice') and owner_id = (select auth.uid()::text));

-- Badges and the chat list ignore deleted and hidden messages.
create or replace function public.unread_counts()
returns table (messages int, missed_calls int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int
       from public.conversations c
       join public.messages m on m.conversation_id = c.id and m.sender_id <> auth.uid()
       left join public.chat_seen s on s.user_id = auth.uid() and s.conversation_id = c.id
      where auth.uid() in (c.user_a, c.user_b)
        and m.deleted_at is null
        and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid())
        and m.created_at > coalesce(s.seen_at, '-infinity')),
    (select count(*)::int
       from public.calls k
       join public.conversations c on c.id = k.conversation_id
       left join public.calls_seen s on s.user_id = auth.uid()
      where auth.uid() in (c.user_a, c.user_b)
        and k.caller_id <> auth.uid()
        and (k.status = 'missed' or (k.status = 'ringing' and k.created_at < now() - interval '45 seconds'))
        and k.created_at > coalesce(s.seen_at, '-infinity'));
$$;

create or replace function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int)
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
         (select count(*)::int from public.messages u
           where u.conversation_id = c.id and u.sender_id <> me.id and u.deleted_at is null
             and not exists (select 1 from public.message_hidden h where h.message_id = u.id and h.user_id = me.id)
             and u.created_at > coalesce(
               (select s.seen_at from public.chat_seen s where s.user_id = me.id and s.conversation_id = c.id),
               '-infinity'))
  from public.conversations c
  join public.profiles me on me.id = auth.uid()
  join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
  left join lateral (
    select x.id, x.kind, x.sender_id, x.original_text, x.created_at, x.deleted_at from public.messages x
    where x.conversation_id = c.id
      and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = me.id)
    order by x.created_at desc limit 1
  ) m on true
  left join public.message_translations t
    on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
  where me.id in (c.user_a, c.user_b)
  order by 5 desc;
$$;
