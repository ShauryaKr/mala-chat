-- Mala.chat v1: profiles, one-to-one chat, voice notes, calls, block and report.
-- Phone numbers stay in auth.users and are never exposed to other users.

create domain public.lang_code as text
  check (value in ('en','hi','bn','te','mr','ta','gu','kn','ml','pa'));

create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 50),
  language     public.lang_code not null default 'en',
  created_at   timestamptz not null default now()
);

create table public.conversations (
  id         uuid primary key default gen_random_uuid(),
  user_a     uuid not null references public.profiles(id) on delete cascade,
  user_b     uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table public.messages (
  id                uuid primary key default gen_random_uuid(),
  conversation_id   uuid not null references public.conversations(id) on delete cascade,
  sender_id         uuid not null references public.profiles(id) on delete cascade,
  kind              text not null default 'text' check (kind in ('text','voice')),
  original_text     text check (char_length(original_text) <= 4000),
  original_language public.lang_code not null,
  audio_path        text,
  created_at        timestamptz not null default now(),
  check ((kind = 'text' and original_text is not null)
      or (kind = 'voice' and audio_path is not null))
);
create index on public.messages (conversation_id, created_at desc);

-- One saved translation per message and language, written only by the server.
create table public.message_translations (
  message_id uuid not null references public.messages(id) on delete cascade,
  language   public.lang_code not null,
  body       text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, language)
);

create table public.calls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  caller_id       uuid not null references public.profiles(id) on delete cascade,
  status          text not null default 'ringing'
                  check (status in ('ringing','active','ended','missed','declined')),
  created_at      timestamptz not null default now(),
  ended_at        timestamptz
);

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_id uuid not null references public.profiles(id) on delete cascade,
  reason      text not null check (char_length(reason) between 1 and 1000),
  created_at  timestamptz not null default now()
);

create table public.phone_lookups (
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.phone_lookups (user_id, created_at);

-- Helpers ---------------------------------------------------------------

create function public.is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

create function public.is_member(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations
    where id = conv and auth.uid() in (user_a, user_b));
$$;

create function public.can_send(conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
    where c.id = conv and auth.uid() in (c.user_a, c.user_b)
      and not public.is_blocked(c.user_a, c.user_b));
$$;

-- Find someone by exact phone number, at most 20 searches an hour.
create function public.find_user_by_phone(p_phone text)
returns table (id uuid, display_name text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from public.phone_lookups l
      where l.user_id = auth.uid() and l.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many searches. Try again later.';
  end if;
  insert into public.phone_lookups (user_id) values (auth.uid());
  return query
    select p.id, p.display_name
    from auth.users u join public.profiles p on p.id = u.id
    where u.phone = regexp_replace(p_phone, '\D', '', 'g')
      and p.id <> auth.uid()
      and not public.is_blocked(auth.uid(), p.id);
end;
$$;

create function public.start_conversation(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare conv uuid;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'Not allowed'; end if;
  if public.is_blocked(auth.uid(), other) then raise exception 'Not allowed'; end if;
  insert into public.conversations (user_a, user_b)
  values (least(auth.uid(), other), greatest(auth.uid(), other))
  on conflict (user_a, user_b) do nothing;
  select c.id into conv from public.conversations c
  where c.user_a = least(auth.uid(), other) and c.user_b = greatest(auth.uid(), other);
  return conv;
end;
$$;

-- Permissions -----------------------------------------------------------

revoke all on public.profiles, public.conversations, public.messages,
  public.message_translations, public.calls, public.blocks, public.reports,
  public.phone_lookups from anon, authenticated;

grant select on public.profiles, public.conversations, public.messages,
  public.message_translations, public.calls, public.blocks to authenticated;
grant insert (id, display_name, language) on public.profiles to authenticated;
grant update (display_name, language) on public.profiles to authenticated;
grant insert (conversation_id, sender_id, kind, original_text, original_language, audio_path)
  on public.messages to authenticated;
grant insert (conversation_id, caller_id) on public.calls to authenticated;
grant update (status, ended_at) on public.calls to authenticated;
grant insert, delete on public.blocks to authenticated;
grant insert (reporter_id, reported_id, reason) on public.reports to authenticated;
grant all on public.profiles, public.conversations, public.messages,
  public.message_translations, public.calls, public.blocks, public.reports,
  public.phone_lookups to service_role;

revoke execute on function public.is_blocked(uuid,uuid), public.is_member(uuid),
  public.can_send(uuid), public.find_user_by_phone(text),
  public.start_conversation(uuid) from public, anon, authenticated;
grant execute on function public.is_member(uuid), public.can_send(uuid),
  public.find_user_by_phone(text), public.start_conversation(uuid) to authenticated;

alter table public.profiles             enable row level security;
alter table public.conversations        enable row level security;
alter table public.messages             enable row level security;
alter table public.message_translations enable row level security;
alter table public.calls                enable row level security;
alter table public.blocks               enable row level security;
alter table public.reports              enable row level security;
alter table public.phone_lookups        enable row level security;

create policy "see self and chat partners" on public.profiles for select to authenticated
  using (id = auth.uid() or exists (select 1 from public.conversations c
    where (c.user_a = auth.uid() and c.user_b = profiles.id)
       or (c.user_b = auth.uid() and c.user_a = profiles.id)));
create policy "create own profile" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "see own chats" on public.conversations for select to authenticated
  using (auth.uid() in (user_a, user_b));

create policy "read chat messages" on public.messages for select to authenticated
  using (public.is_member(conversation_id));
create policy "send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_send(conversation_id)
    and (audio_path is null or audio_path like conversation_id::text || '/%'));

create policy "read translations" on public.message_translations for select to authenticated
  using (exists (select 1 from public.messages m
    where m.id = message_id and public.is_member(m.conversation_id)));

create policy "see own calls" on public.calls for select to authenticated
  using (public.is_member(conversation_id));
create policy "start calls" on public.calls for insert to authenticated
  with check (caller_id = auth.uid() and public.can_send(conversation_id));
create policy "update own calls" on public.calls for update to authenticated
  using (public.is_member(conversation_id)) with check (public.is_member(conversation_id));

create policy "see own blocks" on public.blocks for select to authenticated
  using (blocker_id = auth.uid());
create policy "block" on public.blocks for insert to authenticated
  with check (blocker_id = auth.uid());
create policy "unblock" on public.blocks for delete to authenticated
  using (blocker_id = auth.uid());

create policy "report" on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());

-- Voice notes: private bucket, files stored as <conversation id>/<file name>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('voice', 'voice', false, 8388608);

create policy "upload voice notes" on storage.objects for insert to authenticated
  with check (bucket_id = 'voice' and exists (select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and public.can_send(c.id)));
create policy "play voice notes" on storage.objects for select to authenticated
  using (bucket_id = 'voice' and exists (select 1 from public.conversations c
    where c.id::text = (storage.foldername(name))[1] and public.is_member(c.id)));

-- Live updates.
alter publication supabase_realtime
  add table public.messages, public.message_translations, public.calls;