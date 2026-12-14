alter table public.profiles add column avatar_path text;
grant insert (avatar_path), update (avatar_path) on public.profiles to authenticated;

-- Private details. Only the owner can read them; chat partners cannot.
create table public.profile_private (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  email             text check (char_length(email) <= 254 and email like '%_@_%._%'),
  auto_translate    boolean,               -- null means "not asked yet"
  terms_accepted_at timestamptz
);
revoke all on public.profile_private from anon, authenticated;
grant select, insert, update on public.profile_private to authenticated;
grant all on public.profile_private to service_role;
alter table public.profile_private enable row level security;
create policy "own private details" on public.profile_private for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Profile photos: private bucket, files stored as <user id>/<file name>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 5242880, '{image/jpeg,image/png,image/webp}');

create policy "upload own photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete own photo" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "see own and chat partner photos" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.conversations c
      where auth.uid() in (c.user_a, c.user_b)
        and (storage.foldername(name))[1] in (c.user_a::text, c.user_b::text))));

-- Daily translation count (UTC days), written only by the server.
create table public.translation_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  used    int  not null default 0,
  primary key (user_id, day)
);
revoke all on public.translation_usage from anon, authenticated;
grant all on public.translation_usage to service_role;
alter table public.translation_usage enable row level security;

-- Takes one translation from today's allowance. False if none is left.
create function public.use_translation(p_user uuid, p_limit int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date;
begin
  insert into public.translation_usage (user_id, day) values (p_user, today)
    on conflict do nothing;
  update public.translation_usage set used = used + 1
    where user_id = p_user and day = today and used < p_limit;
  return found;
end;
$$;

create function public.refund_translation(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.translation_usage set used = greatest(used - 1, 0)
  where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

revoke execute on function public.use_translation(uuid,int), public.refund_translation(uuid)
  from public, anon, authenticated;
grant execute on function public.use_translation(uuid,int), public.refund_translation(uuid)
  to service_role;

-- Chat list now includes the other person's photo.
drop function public.chat_list();
create function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz)
language sql stable set search_path = '' as $$
  select c.id, p.display_name, p.avatar_path,
         coalesce(t.body, m.original_text),
         coalesce(m.created_at, c.created_at)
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
