-- Mala.chat: photos, videos, files and (translated) voice notes in chat.

-- Allow more kinds of message and say what each one needs.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.messages'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table public.messages drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.messages
  add column media_path text,
  add column media_name text check (char_length(media_name) <= 200),
  add column media_type text check (char_length(media_type) <= 100),
  add column media_size integer check (media_size between 0 and 26214400),
  add column duration_seconds integer check (duration_seconds between 0 and 600);

alter table public.messages
  add constraint messages_kind_check check (kind in ('text','voice','image','video','file')),
  add constraint messages_content_check check (
    (kind = 'text' and original_text is not null)
    or (kind = 'voice' and audio_path is not null)
    or (kind in ('image','video','file') and media_path is not null));

grant insert (media_path, media_name, media_type, media_size, duration_seconds)
  on public.messages to authenticated;

-- A message may only point at files stored in its own chat's folder.
drop policy "send messages" on public.messages;
create policy "send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_send(conversation_id)
    and (audio_path is null or audio_path like conversation_id::text || '/%')
    and (media_path is null or media_path like conversation_id::text || '/%'));

-- Private storage for photos, videos and files: 25 MB at most, only members of the chat.
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-media', 'chat-media', false, 26214400);

create policy "upload chat media" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and exists (select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and public.can_send(c.id)));
create policy "view chat media" on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and exists (select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and public.is_member(c.id)));

-- The chat list says what kind of message came last instead of showing nothing.
create or replace function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int)
language sql stable security definer set search_path = '' as $$
  select c.id, p.display_name, p.avatar_path,
         case m.kind
           when 'text' then coalesce(t.body, m.original_text)
           when 'voice' then 'Voice message'
           when 'image' then 'Photo'
           when 'video' then 'Video'
           when 'file' then 'File'
         end,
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
    select x.id, x.kind, x.sender_id, x.original_text, x.created_at from public.messages x
    where x.conversation_id = c.id order by x.created_at desc limit 1
  ) m on true
  left join public.message_translations t
    on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
  where me.id in (c.user_a, c.user_b)
  order by 5 desc;
$$;
