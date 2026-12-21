-- Notifications: also say whether I have a pending follow request to that person,
-- so the button can show "Requested" for private accounts.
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
revoke execute on function public.my_notifications() from public, anon;
grant execute on function public.my_notifications() to authenticated;
