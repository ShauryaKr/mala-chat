-- Profile: a short bio, extra languages the person understands, today's free call minutes,
-- and a one-tap "leave all neighbourhood communities".

-- Bio: one short line that chat partners can see (like the name and photo).
alter table public.profiles add column bio text check (bio is null or char_length(bio) <= 80);
grant insert (bio), update (bio) on public.profiles to authenticated;

-- Languages the person also understands, besides their own. Private to the owner.
alter table public.profile_private
  add column understood text[] not null default '{}'
  check (cardinality(understood) <= 12 and understood <@ array['en','hi','bn','te','mr','ta','gu','kn','ml','pa','es','fr','zh']);

-- Free translated call minutes left today (the existing helper is not callable by the app).
create function public.my_call_seconds() returns table (seconds_left int, seconds_total int)
language sql stable security definer set search_path = '' as $$
  select public.call_seconds_left(auth.uid()),
         coalesce((select value from public.app_settings where key = 'free_call_seconds_per_day'), 0);
$$;
revoke execute on function public.my_call_seconds() from public, anon;
grant execute on function public.my_call_seconds() to authenticated;

-- Leave every neighbourhood community at once. User-created communities are not touched.
create function public.leave_all_neighbourhoods() returns int
language plpgsql security definer set search_path = '' as $$
declare gone int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  with removed as (
    delete from public.community_members m
    using public.conversations c
    where m.user_id = auth.uid() and c.id = m.conversation_id and c.locality_id is not null
    returning c.locality_id
  ), stop as (
    insert into public.locality_presence (user_id, locality_id, suppressed_until)
    select auth.uid(), locality_id, now() + interval '7 days' from removed
    on conflict (user_id, locality_id) do update set suppressed_until = excluded.suppressed_until
    returning 1
  )
  select count(*) into gone from removed;
  return gone;
end;
$$;
revoke execute on function public.leave_all_neighbourhoods() from public, anon;
grant execute on function public.leave_all_neighbourhoods() to authenticated;
