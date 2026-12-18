-- Badges on the tab bar: unread messages on Chats, missed calls on Calls.
-- The database remembers when each person last looked at each chat and at the call list,
-- so the numbers are the same on every device.

create table public.chat_seen (
  user_id         uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  seen_at         timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
create table public.calls_seen (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  seen_at timestamptz not null default now()
);
-- Nobody reads these directly; only the functions below, for the signed-in person.
alter table public.chat_seen  enable row level security;
alter table public.calls_seen enable row level security;
revoke all on public.chat_seen, public.calls_seen from public, anon, authenticated;

-- Everything that exists today counts as already seen, so the first numbers start at zero.
insert into public.chat_seen (user_id, conversation_id)
  select c.user_a, c.id from public.conversations c
  union all
  select c.user_b, c.id from public.conversations c;
insert into public.calls_seen (user_id) select id from public.profiles;

create function public.mark_chat_seen(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.chat_seen (user_id, conversation_id, seen_at)
  select auth.uid(), c.id, now() from public.conversations c
  where c.id = p_conversation and auth.uid() in (c.user_a, c.user_b)
  on conflict (user_id, conversation_id) do update set seen_at = excluded.seen_at;
$$;

create function public.mark_calls_seen() returns void
language sql security definer set search_path = '' as $$
  insert into public.calls_seen (user_id, seen_at) select auth.uid(), now()
  where auth.uid() is not null
  on conflict (user_id) do update set seen_at = excluded.seen_at;
$$;

-- Totals for the two badges.
create function public.unread_counts()
returns table (messages int, missed_calls int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int
       from public.conversations c
       join public.messages m on m.conversation_id = c.id and m.sender_id <> auth.uid()
       left join public.chat_seen s on s.user_id = auth.uid() and s.conversation_id = c.id
      where auth.uid() in (c.user_a, c.user_b)
        and m.created_at > coalesce(s.seen_at, '-infinity')),
    (select count(*)::int
       from public.calls k
       join public.conversations c on c.id = k.conversation_id
       left join public.calls_seen s on s.user_id = auth.uid()
      where auth.uid() in (c.user_a, c.user_b)
        and k.caller_id <> auth.uid()
        -- the same rule the call list uses for "missed"
        and (k.status = 'missed' or (k.status = 'ringing' and k.created_at < now() - interval '45 seconds'))
        and k.created_at > coalesce(s.seen_at, '-infinity'));
$$;

-- The chat list now also says how many unread messages each chat has.
drop function public.chat_list();
create function public.chat_list()
returns table (conversation_id uuid, name text, avatar_path text, last_message text, last_at timestamptz, unread int)
language sql stable set search_path = '' as $$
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

revoke execute on function public.mark_chat_seen(uuid), public.mark_calls_seen(),
  public.unread_counts(), public.chat_list() from public, anon;
grant execute on function public.mark_chat_seen(uuid), public.mark_calls_seen(),
  public.unread_counts(), public.chat_list() to authenticated;
