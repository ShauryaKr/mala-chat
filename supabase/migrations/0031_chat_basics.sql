-- Chat basics: reply, reactions, forwarded label, delete chat (for me), mute chat.

-- Reply and forward -------------------------------------------------------------------------------------------------
alter table public.messages
  add column reply_to  uuid references public.messages(id) on delete set null,
  add column forwarded boolean not null default false;
grant insert (reply_to, forwarded) on public.messages to authenticated;

-- A reply may only point at a message in the same chat.
drop policy "send messages" on public.messages;
create policy "send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_send(conversation_id)
    and (audio_path is null or audio_path like conversation_id::text || '/%')
    and (media_path is null or media_path like conversation_id::text || '/%')
    and (reply_to is null or exists (
      select 1 from public.messages r where r.id = reply_to and r.conversation_id = messages.conversation_id)));

-- Reactions ---------------------------------------------------------------------------------------------------------
create table public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated;
grant all on public.message_reactions to service_role;

-- Pick a reaction. Picking the one you already have takes it away. One reaction per person per message.
create function public.react_message(p_message uuid, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare conv uuid; current_emoji text;
begin
  select m.conversation_id into conv from public.messages m where m.id = p_message and m.deleted_at is null;
  if conv is null or auth.uid() is null or not public.can_send(conv) then raise exception 'Not allowed'; end if;
  if p_emoji not in ('👍', '❤️', '😂', '😮', '😢', '🙏') then raise exception 'Not allowed'; end if;
  select r.emoji into current_emoji from public.message_reactions r where r.message_id = p_message and r.user_id = auth.uid();
  if current_emoji = p_emoji then
    delete from public.message_reactions where message_id = p_message and user_id = auth.uid();
  else
    insert into public.message_reactions (message_id, user_id, emoji) values (p_message, auth.uid(), p_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end;
$$;

-- All reactions in a chat I can see.
create function public.chat_reactions(p_conversation uuid)
returns table (message_id uuid, user_id uuid, emoji text)
language sql stable security definer set search_path = '' as $$
  select r.message_id, r.user_id, r.emoji
  from public.message_reactions r
  join public.messages m on m.id = r.message_id
  where m.conversation_id = p_conversation and public.is_member(p_conversation)
    and not exists (select 1 from public.message_hidden h where h.message_id = m.id and h.user_id = auth.uid());
$$;

-- Tell both people in a one-to-one chat that something changed (community chats refresh on their own).
create function public.ping_reaction() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); c public.conversations;
begin
  select cv.* into c from public.conversations cv
    join public.messages m on m.conversation_id = cv.id where m.id = (r ->> 'message_id')::uuid;
  if found and c.kind = 'direct' then
    perform public.ping_user(c.user_a);
    perform public.ping_user(c.user_b);
  end if;
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function public.ping_reaction() from public, anon, authenticated;
create trigger ping_message_reactions after insert or update or delete on public.message_reactions
  for each row execute function public.ping_reaction();

-- Mute and delete chat ----------------------------------------------------------------------------------------------
create table public.chat_mutes (
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  muted_until     timestamptz not null,
  primary key (user_id, conversation_id)
);
create table public.chat_hidden (
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  hidden_at       timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
alter table public.chat_mutes enable row level security;
alter table public.chat_hidden enable row level security;
revoke all on public.chat_mutes, public.chat_hidden from anon, authenticated;
grant all on public.chat_mutes, public.chat_hidden to service_role;

-- Mute for some hours; no number = always.
create function public.mute_chat(p_conversation uuid, p_hours int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_conversation) then raise exception 'Not allowed'; end if;
  insert into public.chat_mutes (user_id, conversation_id, muted_until)
  values (auth.uid(), p_conversation, case when p_hours is null then 'infinity'::timestamptz else now() + make_interval(hours => p_hours) end)
  on conflict (user_id, conversation_id) do update set muted_until = excluded.muted_until;
  perform public.ping_user(auth.uid());
end;
$$;

create function public.unmute_chat(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not allowed'; end if;
  delete from public.chat_mutes where user_id = auth.uid() and conversation_id = p_conversation;
  perform public.ping_user(auth.uid());
end;
$$;

create function public.chat_options(p_conversation uuid)
returns table (muted boolean, muted_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select coalesce(mu.muted_until > now(), false), mu.muted_until
  from (select 1) x
  left join public.chat_mutes mu on mu.user_id = auth.uid() and mu.conversation_id = p_conversation
  where public.is_member(p_conversation);
$$;

-- Delete a one-to-one chat for me only: every message so far is hidden from me and the chat leaves my list.
-- The other person keeps everything. A new message from them brings the chat back, with only the new messages.
create function public.delete_chat(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.conversations c
    where c.id = p_conversation and c.kind = 'direct' and auth.uid() in (c.user_a, c.user_b)) then
    raise exception 'Not allowed';
  end if;
  insert into public.message_hidden (user_id, message_id)
    select auth.uid(), m.id from public.messages m where m.conversation_id = p_conversation
  on conflict do nothing;
  insert into public.chat_hidden (user_id, conversation_id) values (auth.uid(), p_conversation)
  on conflict (user_id, conversation_id) do update set hidden_at = now();
  perform public.ping_user(auth.uid());
end;
$$;

-- Lists --------------------------------------------------------------------------------------------------------------
-- Muted chats show no unread number. Deleted chats stay out of the list until a new message arrives.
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

drop function public.chat_list();
create function public.chat_list()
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
    and (m.id is not null or not exists (
      select 1 from public.chat_hidden ch where ch.user_id = me.id and ch.conversation_id = c.id))
  order by 5 desc;
$$;

-- Permissions
revoke execute on function
  public.react_message(uuid, text), public.chat_reactions(uuid), public.mute_chat(uuid, int),
  public.unmute_chat(uuid), public.chat_options(uuid), public.delete_chat(uuid), public.chat_list(),
  public.unread_counts()
  from public, anon;
grant execute on function
  public.react_message(uuid, text), public.chat_reactions(uuid), public.mute_chat(uuid, int),
  public.unmute_chat(uuid), public.chat_options(uuid), public.delete_chat(uuid), public.chat_list(),
  public.unread_counts()
  to authenticated;
