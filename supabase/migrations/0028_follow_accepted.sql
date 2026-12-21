-- Notifications: "X accepted your follow request".
-- Remember when a private account accepted a request I sent.
create table public.follow_accepts (
  requester_id uuid not null references public.profiles(id) on delete cascade,
  accepter_id  uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (requester_id, accepter_id)
);
create index on public.follow_accepts (requester_id, created_at desc);
alter table public.follow_accepts enable row level security;
revoke all on public.follow_accepts from anon, authenticated;
grant all on public.follow_accepts to service_role;

create or replace function public.respond_follow_requests(p_requesters uuid[], p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  if auth.uid() is null or p_action not in ('confirm', 'delete') then raise exception 'Not allowed'; end if;
  if p_action = 'confirm' then
    for who in select r.requester_id from public.follow_requests r
               where r.target_id = auth.uid() and r.requester_id = any (p_requesters)
                 and not public.is_blocked(auth.uid(), r.requester_id) loop
      perform public.add_follow(who, auth.uid());
      insert into public.follow_accepts (requester_id, accepter_id) values (who, auth.uid())
      on conflict (requester_id, accepter_id) do update set created_at = now();
    end loop;
  end if;
  delete from public.follow_requests where target_id = auth.uid() and requester_id = any (p_requesters);
end;
$$;

-- 'request' = asked to follow me, 'follow' = started following me, 'accepted' = accepted my request (last 30 days).
drop function if exists public.my_notifications();
create function public.my_notifications()
returns table (kind text, user_id uuid, display_name text, username text, avatar_path text,
               created_at timestamptz, i_follow boolean, is_new boolean, i_requested boolean)
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at),
  items as (
    select 'request'::text as kind, r.requester_id as who, r.created_at
      from public.follow_requests r where r.target_id = auth.uid()
    union all
    select 'follow', f.follower_id, f.created_at
      from public.follows f where f.followed_id = auth.uid() and f.created_at > now() - interval '30 days'
    union all
    select 'accepted', a.accepter_id, a.created_at
      from public.follow_accepts a
     where a.requester_id = auth.uid() and a.created_at > now() - interval '30 days'
       and exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = a.accepter_id)
  )
  select i.kind, p.id, p.display_name, p.username,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         i.created_at,
         exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = p.id),
         i.created_at > (select at from seen),
         exists (select 1 from public.follow_requests q where q.requester_id = auth.uid() and q.target_id = p.id)
  from items i
  join public.profiles p on p.id = i.who
  where not public.is_blocked(auth.uid(), p.id)
  order by i.created_at desc
  limit 100;
$$;

create or replace function public.notification_count() returns int
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at)
  select (select count(*)::int from public.follow_requests r
            where r.target_id = auth.uid() and r.created_at > (select at from seen))
       + (select count(*)::int from public.follows f
            where f.followed_id = auth.uid() and f.created_at > (select at from seen))
       + (select count(*)::int from public.follow_accepts a
            where a.requester_id = auth.uid() and a.created_at > (select at from seen));
$$;

revoke execute on function public.my_notifications(), public.notification_count(), public.respond_follow_requests(uuid[], text) from public, anon;
grant execute on function public.my_notifications(), public.notification_count(), public.respond_follow_requests(uuid[], text) to authenticated;

-- Tell the accepter's requester right away.
drop trigger if exists ping_follow_accepts on public.follow_accepts;
create trigger ping_follow_accepts after insert or update on public.follow_accepts
  for each row execute function public.ping_pair('requester_id', 'accepter_id');
