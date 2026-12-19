-- Hyperlocal: you leave a neighbourhood community 15 days after joining, and rejoin from where
-- you are. (Before, you were removed after 7 days away.) Communities that people create are
-- not affected.

-- Removes people whose 15 days are up. Runs whenever anyone checks their location.
create or replace function public.hyperlocal_sweep() returns void
language sql security definer set search_path = '' as $$
  delete from public.community_members m
   using public.conversations c
   where c.id = m.conversation_id and c.locality_id is not null
     and m.joined_at < now() - interval '15 days';
  delete from public.locality_presence
   where last_seen < now() - interval '30 days'
     and (suppressed_until is null or suppressed_until < now());
$$;

-- "Where am I?" now also says when you will be removed from the community you joined.
drop function public.hyperlocal_detect(double precision, double precision);
create function public.hyperlocal_detect(p_lat double precision, p_lng double precision)
returns table (locality_id uuid, name text, city text, conversation_id uuid,
               members int, joined boolean, suggest boolean, leaves_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  loc public.localities;
  conv uuid;
  is_in boolean;
  leaves timestamptz;
  pres public.locality_presence;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform public.hyperlocal_sweep();
  select * into loc from public.locality_at(p_lat, p_lng);
  if loc.id is null then return; end if;

  insert into public.locality_presence (user_id, locality_id, first_seen, last_seen)
    values (auth.uid(), loc.id, now(), now())
  on conflict (user_id, locality_id) do update set
    first_seen = case when now() - public.locality_presence.last_seen > interval '36 hours'
                      then now() else public.locality_presence.first_seen end,
    last_seen = now();
  select * into pres from public.locality_presence p where p.user_id = auth.uid() and p.locality_id = loc.id;

  select c.id into conv from public.conversations c where c.locality_id = loc.id;
  select m.joined_at + interval '15 days' into leaves
    from public.community_members m where m.conversation_id = conv and m.user_id = auth.uid();
  is_in := leaves is not null;

  return query select loc.id, loc.name, loc.city, conv,
    case when conv is null then 0
         else (select count(*)::int from public.community_members m where m.conversation_id = conv) end,
    is_in,
    (not is_in)
      and pres.last_seen - pres.first_seen >= interval '6 hours'
      and (pres.suppressed_until is null or pres.suppressed_until < now()),
    leaves;
end;
$$;

-- The community list says when each neighbourhood community will remove you.
drop function public.list_communities(text);
create function public.list_communities(p_query text default null)
returns table (conversation_id uuid, name text, description text, avatar_path text,
               members int, joined boolean, last_at timestamptz, unread int, hyperlocal boolean,
               leaves_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.description, c.avatar_path,
         (select count(*)::int from public.community_members m where m.conversation_id = c.id),
         true,
         coalesce((select max(x.created_at) from public.messages x where x.conversation_id = c.id), c.created_at),
         coalesce((
           select count(*)::int from (
             select 1
             from public.community_members cm
             join public.messages x on x.conversation_id = cm.conversation_id and x.sender_id <> cm.user_id
             left join public.chat_seen s on s.user_id = cm.user_id and s.conversation_id = cm.conversation_id
             where cm.conversation_id = c.id and cm.user_id = auth.uid()
               and x.deleted_at is null
               and not exists (select 1 from public.message_hidden h where h.message_id = x.id and h.user_id = cm.user_id)
               and x.created_at > greatest(coalesce(s.seen_at, '-infinity'), cm.joined_at)
             limit 100
           ) u), 0),
         c.locality_id is not null,
         case when c.locality_id is not null then
           (select m.joined_at + interval '15 days' from public.community_members m
             where m.conversation_id = c.id and m.user_id = auth.uid()) end
  from public.conversations c
  where c.kind = 'community' and auth.uid() is not null
    and exists (select 1 from public.community_members me
                where me.conversation_id = c.id and me.user_id = auth.uid())
    and (btrim(coalesce(p_query, '')) = ''
         or c.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or c.description ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  union all
  select c.id, c.name, c.description, c.avatar_path,
         (select count(*)::int from public.community_members m where m.conversation_id = c.id),
         false,
         coalesce((select max(x.created_at) from public.messages x where x.conversation_id = c.id), c.created_at),
         0,
         false,
         null::timestamptz
  from public.conversations c
  where c.kind = 'community' and c.locality_id is null and auth.uid() is not null
    and not exists (select 1 from public.community_members me
                    where me.conversation_id = c.id and me.user_id = auth.uid())
    and (btrim(coalesce(p_query, '')) = ''
         or c.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or c.description ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  order by 6 desc, 7 desc
  limit 100;
$$;

revoke execute on function public.hyperlocal_detect(double precision, double precision),
  public.list_communities(text) from public, anon;
grant execute on function public.hyperlocal_detect(double precision, double precision),
  public.list_communities(text) to authenticated;
