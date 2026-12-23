-- Message ticks (sent / delivered / read), online status and last active, and the two privacy settings that control them.
--
--  * Ticks: one grey = sent, two grey = delivered (the other person's app received it), two blue = read.
--    In a group, delivered and read count only when everyone who shares their receipts has got or read it.
--  * Online: someone using the app shows Online. After they leave, their last-active time is shown for as long as their setting allows.
--  * Both settings work both ways: you only see what you share. The lower of the two people's choices decides.
--  * Strangers (message requests), blocked people and communities never show ticks or online status.

alter table public.profile_private
  add column read_receipts   text not null default 'read'  check (read_receipts in ('sent', 'delivered', 'read')),
  add column last_seen_mode  text not null default 'exact' check (last_seen_mode in ('exact', 'online', 'nobody'));

-- One row per person: whether the app is open now, when it was last used, and when it last received messages.
create table public.user_presence (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  online       boolean not null default false,
  last_active  timestamptz not null default now(),
  delivered_at timestamptz not null default now()
);
alter table public.user_presence enable row level security;
revoke all on public.user_presence from anon, authenticated;
grant all on public.user_presence to service_role;

-- 0 = only sent, 1 = sent and delivered, 2 = blue ticks too.
create function public.receipt_level(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select case p.read_receipts when 'read' then 2 when 'delivered' then 1 else 0 end
                     from public.profile_private p where p.user_id = p_user), 2);
$$;

-- 0 = nobody, 1 = only when online, 2 = exact time.
create function public.seen_level(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select case p.last_seen_mode when 'exact' then 2 when 'online' then 1 else 0 end
                     from public.profile_private p where p.user_id = p_user), 2);
$$;

-- The app calls this every half minute while it is open, and once when it goes to the background.
-- Being open also means messages have been received, so it counts as delivery.
create function public.presence_ping(p_online boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.user_presence (user_id, online, last_active, delivered_at)
  select auth.uid(), p_online, now(), now() where auth.uid() is not null
  on conflict (user_id) do update
    set online = excluded.online, last_active = excluded.last_active, delivered_at = excluded.delivered_at;
$$;

-- What I may see about someone's presence: 'online', 'time' (with the last active time) or 'hidden'.
create function public.person_presence(p_user uuid)
returns table (shown text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  level int;
  pr public.user_presence;
begin
  if me is null or p_user = me or public.is_blocked(me, p_user)
     or not exists (select 1 from public.conversations c
                     where c.kind = 'direct' and c.status = 'active'
                       and ((c.user_a = me and c.user_b = p_user) or (c.user_a = p_user and c.user_b = me))) then
    return query select 'hidden'::text, null::timestamptz;
    return;
  end if;
  level := least(public.seen_level(p_user), public.seen_level(me));
  select * into pr from public.user_presence u where u.user_id = p_user;
  if level = 0 or pr.user_id is null then
    return query select 'hidden'::text, null::timestamptz;
  elsif pr.online and pr.last_active > now() - interval '70 seconds' then
    return query select 'online'::text, null::timestamptz;
  elsif level = 2 then
    return query select 'time'::text, pr.last_active;
  else
    return query select 'hidden'::text, null::timestamptz;
  end if;
end;
$$;

-- Which of my messages in this chat the others have received and read: everything sent up to these times.
-- Someone is counted only if both of us share that kind of receipt. Nothing is shown in requests, communities or blocked chats.
create function public.chat_receipts(p_conversation uuid)
returns table (show_delivered boolean, show_read boolean, delivered_upto timestamptz, read_upto timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mine int;
  c public.conversations;
begin
  select * into c from public.conversations x where x.id = p_conversation;
  if me is null or c.id is null or not public.is_member(p_conversation) or c.kind = 'community'
     or (c.kind = 'direct' and c.status <> 'active') then
    return query select false, false, null::timestamptz, null::timestamptz;
    return;
  end if;
  mine := public.receipt_level(me);
  if c.kind = 'direct' then
    return query
      select count(*) filter (where t.lvl >= 1) > 0,
             count(*) filter (where t.lvl >= 2) > 0,
             min(t.got) filter (where t.lvl >= 1),
             min(t.seen) filter (where t.lvl >= 2)
      from (
        select least(public.receipt_level(o.id), mine) as lvl,
               greatest(coalesce(pr.delivered_at, 'epoch'::timestamptz), coalesce(s.seen_at, 'epoch'::timestamptz)) as got,
               coalesce(s.seen_at, 'epoch'::timestamptz) as seen
        from (select case when c.user_a = me then c.user_b else c.user_a end as id) o
        left join public.user_presence pr on pr.user_id = o.id
        left join public.chat_seen s on s.user_id = o.id and s.conversation_id = p_conversation
        where not public.is_blocked(me, o.id)
      ) t;
  else
    -- Someone who joined later has not missed anything: joining counts as having got and read what came before.
    return query
      select count(*) filter (where t.lvl >= 1) > 0,
             count(*) filter (where t.lvl >= 2) > 0,
             min(t.got) filter (where t.lvl >= 1),
             min(t.seen) filter (where t.lvl >= 2)
      from (
        select least(public.receipt_level(g.user_id), mine) as lvl,
               greatest(coalesce(pr.delivered_at, 'epoch'::timestamptz), coalesce(s.seen_at, 'epoch'::timestamptz), g.joined_at) as got,
               greatest(coalesce(s.seen_at, 'epoch'::timestamptz), g.joined_at) as seen
        from public.group_members g
        left join public.user_presence pr on pr.user_id = g.user_id
        left join public.chat_seen s on s.user_id = g.user_id and s.conversation_id = p_conversation
        where g.conversation_id = p_conversation and g.user_id <> me
          and not public.is_blocked(me, g.user_id)
      ) t;
  end if;
end;
$$;

revoke execute on function public.receipt_level(uuid), public.seen_level(uuid) from public, anon, authenticated;
revoke execute on function public.presence_ping(boolean), public.person_presence(uuid), public.chat_receipts(uuid) from public, anon;
grant execute on function public.presence_ping(boolean), public.person_presence(uuid), public.chat_receipts(uuid) to authenticated;
