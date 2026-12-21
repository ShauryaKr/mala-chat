-- Two kinds of block, and reports for people and messages.
--
-- Personal block (the old block): they can't message, call, follow or see posts. In groups and user-created
--   communities you still see each other's messages.
-- Complete block: everything above, plus in user-created communities you stop seeing each other's messages,
--   both ways. (Hyperlocal communities are anonymous, so block rules don't apply there.)

alter table public.blocks
  add column kind text not null default 'personal' check (kind in ('personal', 'complete'));

-- Nobody is told when they are blocked or when the kind changes, so changes ping only the blocker.
drop trigger if exists ping_blocks on public.blocks;
create trigger ping_blocks after insert or update or delete on public.blocks
  for each row execute function public.ping_pair('blocker_id', 'blocked_id');

-- Block (or change the kind of an existing block).
drop function public.block_user(uuid);
create function public.block_user(p_user uuid, p_kind text default 'personal') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() then raise exception 'Not allowed'; end if;
  if p_kind not in ('personal', 'complete') then raise exception 'Not allowed'; end if;
  insert into public.blocks (blocker_id, blocked_id, kind) values (auth.uid(), p_user, p_kind)
  on conflict (blocker_id, blocked_id) do update set kind = excluded.kind;
  delete from public.follows
  where (follower_id = auth.uid() and followed_id = p_user) or (follower_id = p_user and followed_id = auth.uid());
end;
$$;

drop function public.my_blocks();
create function public.my_blocks() returns table (user_id uuid, display_name text, username text, kind text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, b.kind
  from public.blocks b join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by p.display_name;
$$;

-- True when either of the two has completely blocked the other.
create function public.completely_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
    where kind = 'complete'
      and ((blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)));
$$;

-- A message is hidden from me when it sits in a user-created community and its sender and I are completely blocked.
create function public.message_visible(p_conversation uuid, p_sender uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not (
    exists (select 1 from public.conversations c
            where c.id = p_conversation and c.kind = 'community' and c.locality_id is null)
    and public.completely_blocked((select auth.uid()), p_sender));
$$;

drop policy "read chat messages" on public.messages;
create policy "read chat messages" on public.messages for select to authenticated
  using (public.is_member(conversation_id)
    and public.message_visible(conversation_id, sender_id)
    and not exists (select 1 from public.message_hidden h
      where h.message_id = messages.id and h.user_id = (select auth.uid())));

-- Reports -------------------------------------------------------------------------------------------------------------
-- Seven reasons. The old 'abuse' stays allowed so earlier reports remain valid.
alter table public.message_reports drop constraint message_reports_reason_check;
alter table public.message_reports add constraint message_reports_reason_check
  check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other', 'abuse'));

create or replace function public.report_message(p_message uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or not public.is_member(m.conversation_id) or m.sender_id = auth.uid() then
    raise exception 'You cannot report this message.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if (select count(*) from public.message_reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.message_reports
    (reporter_id, message_id, conversation_id, sender_id, kind, snapshot, reason, note)
  values
    (auth.uid(), m.id, m.conversation_id, m.sender_id, m.kind, m.original_text, p_reason,
     nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  on conflict (reporter_id, message_id) do nothing;
end;
$$;

create table public.person_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  reported_id uuid references public.profiles(id) on delete cascade,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other')),
  note        text check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  unique (reporter_id, reported_id)
);
alter table public.person_reports enable row level security;
revoke all on public.person_reports from anon, authenticated;
grant all on public.person_reports to service_role;

create function public.report_person(p_user uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'You cannot report this person.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if (select count(*) from public.person_reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.person_reports (reporter_id, reported_id, reason, note)
  values (auth.uid(), p_user, p_reason, nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  on conflict (reporter_id, reported_id) do update set reason = excluded.reason, note = excluded.note, created_at = now();
end;
$$;

-- Permissions
revoke execute on function
  public.block_user(uuid, text), public.my_blocks(), public.completely_blocked(uuid, uuid),
  public.message_visible(uuid, uuid), public.report_message(uuid, text, text), public.report_person(uuid, text, text)
  from public, anon;
grant execute on function
  public.block_user(uuid, text), public.my_blocks(), public.report_message(uuid, text, text), public.report_person(uuid, text, text)
  to authenticated;
-- The policy runs as the signed-in user, so it needs these two too.
grant execute on function public.completely_blocked(uuid, uuid), public.message_visible(uuid, uuid) to authenticated;
