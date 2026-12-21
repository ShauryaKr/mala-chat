-- Profile page: say whether this person has asked to follow me, so I can Confirm or Delete right there.
drop function if exists public.person_relation(uuid);
create function public.person_relation(p_user uuid)
returns table (followers int, following int, i_follow boolean, follows_me boolean,
               chat_status text, requested_by_me boolean, direct_ok boolean,
               requested boolean, is_private boolean, can_message boolean, asked_me boolean)
language sql stable security definer set search_path = '' as $$
  with rel as (
    select
      exists (select 1 from public.follows where follower_id = auth.uid() and followed_id = p_user) as i_follow,
      exists (select 1 from public.follows where follower_id = p_user and followed_id = auth.uid()) as follows_me,
      (select c.status from public.conversations c
         where c.user_a = least(auth.uid(), p_user) and c.user_b = greatest(auth.uid(), p_user)) as chat_status,
      coalesce((select c.requested_by = auth.uid() from public.conversations c
         where c.user_a = least(auth.uid(), p_user) and c.user_b = greatest(auth.uid(), p_user)), false) as by_me,
      exists (select 1 from public.phone_found f where f.finder_id = auth.uid() and f.found_id = p_user) as found,
      coalesce((select pp.who_can_message from public.profile_private pp where pp.user_id = p_user), 'everyone') as who
  )
  select
    (select count(*)::int from public.follows where followed_id = p_user),
    (select count(*)::int from public.follows where follower_id = p_user),
    rel.i_follow, rel.follows_me, rel.chat_status, rel.by_me,
    (rel.found or (rel.i_follow and rel.follows_me)),
    exists (select 1 from public.follow_requests where requester_id = auth.uid() and target_id = p_user),
    coalesce((select pp.private_account from public.profile_private pp where pp.user_id = p_user), false),
    (rel.found or (rel.i_follow and rel.follows_me) or rel.chat_status is not null
      or rel.who = 'everyone' or (rel.who = 'following' and rel.follows_me)),
    exists (select 1 from public.follow_requests where requester_id = p_user and target_id = auth.uid())
  from rel
  where public.can_view_person(p_user);
$$;
revoke execute on function public.person_relation(uuid) from public, anon;
grant execute on function public.person_relation(uuid) to authenticated;
