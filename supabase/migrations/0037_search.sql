-- Universal Search: new username shape rule, better people search, places search, AI search allowance.

-- 1. Username shape. New or changed usernames must start with a letter or _ and must not end with a dot.
--    Existing usernames that break this keep working until their owner changes them.
create or replace function public.check_username() returns trigger
language plpgsql set search_path = '' as $$
declare staff boolean := current_user not in ('authenticated', 'anon');
begin
  if new.username is null then return new; end if;
  if tg_op = 'UPDATE' and new.username is not distinct from old.username then return new; end if;
  if not staff and (new.username !~ '^[a-z_]' or new.username ~ '\.$') then
    raise exception 'Username must start with a letter or _ and cannot end with a dot.' using errcode = 'P0001';
  end if;
  if not staff and public.username_reserved(new.username) and not public.username_held_for_me(new.username) then
    raise exception 'That username isn’t available.' using errcode = '23505';
  end if;
  if not staff and tg_op = 'UPDATE' and old.username is not null
     and old.username_changed_at is not null and old.username_changed_at > now() - interval '30 days' then
    raise exception 'You can change your username once every 30 days.' using errcode = 'P0001';
  end if;
  if not staff and tg_op = 'UPDATE' and old.username is not null then new.username_changed_at := now(); end if;
  return new;
end;
$$;

create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and lower(p_username) ~ '^[a-z0-9._]{1,25}$' and lower(p_username) ~ '[a-z]'
    and lower(p_username) ~ '^[a-z_]' and lower(p_username) !~ '\.$'
    and (not public.username_reserved(lower(p_username)) or public.username_held_for_me(p_username))
    and not exists (select 1 from public.profiles p where p.username = lower(p_username) and p.id <> auth.uid());
$$;

-- 2. People search: username starts with the text, or a word in the display name does. People I follow, or who follow me, come first.
drop function public.search_people(text);
create function public.search_people(p_query text, p_limit int default 8)
returns table (id uuid, display_name text, username text, language text, avatar_path text)
language plpgsql security definer set search_path = '' as $$
declare
  raw text := btrim(coalesce(p_query, ''));
  q text := lower(regexp_replace(raw, '^@', ''));
  esc text := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  cap int := least(greatest(coalesce(p_limit, 8), 1), 40);
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if char_length(q) < 1 or char_length(q) > 40 then return; end if;
  perform pg_advisory_xact_lock(hashtext('people' || auth.uid()::text));
  delete from public.people_searches where user_id = auth.uid() and created_at < now() - interval '1 day';
  if (select count(*) from public.people_searches s
      where s.user_id = auth.uid() and s.created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many searches. Try again later.';
  end if;
  insert into public.people_searches (user_id) values (auth.uid());
  return query
    select p.id, p.display_name, p.username, p.language::text,
           case when public.photo_visible(p.id::text) then p.avatar_path end
    from public.profiles p
    left join public.profile_private pp on pp.user_id = p.id
    where p.username is not null
      and (p.username like esc || '%' escape '\'
           or lower(p.display_name) like esc || '%' escape '\'
           or lower(p.display_name) like '% ' || esc || '%' escape '\')
      and not coalesce(pp.number_only, false)
      and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id)
    order by (p.username = q) desc,
             exists (select 1 from public.follows f
                      where (f.follower_id = auth.uid() and f.followed_id = p.id)
                         or (f.followed_id = auth.uid() and f.follower_id = p.id)) desc,
             p.username
    limit cap;
end;
$$;

-- 3. Places: neighbourhood names (Hyperlocal) that match what was typed. Names only, no member details.
create function public.search_places(p_query text)
returns table (locality_id uuid, name text, city text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.city
  from public.localities l
  where auth.uid() is not null
    and char_length(btrim(coalesce(p_query, ''))) between 2 and 40
    and (l.name ilike replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\'
         or l.city ilike replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\')
  order by l.name
  limit 5;
$$;

-- 4. AI search allowance: a separate daily count (UTC days), written only by the server.
create table public.ai_search_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  used    int  not null default 0,
  primary key (user_id, day)
);
alter table public.ai_search_usage enable row level security;
revoke all on public.ai_search_usage from anon, authenticated;
grant all on public.ai_search_usage to service_role;

create function public.use_ai_search(p_user uuid, p_limit int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date;
begin
  insert into public.ai_search_usage (user_id, day) values (p_user, today) on conflict do nothing;
  update public.ai_search_usage set used = used + 1
    where user_id = p_user and day = today and used < p_limit;
  return found;
end;
$$;

create function public.refund_ai_search(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.ai_search_usage set used = greatest(used - 1, 0)
  where user_id = p_user and day = (now() at time zone 'utc')::date;
$$;

-- Permissions
revoke execute on function public.use_ai_search(uuid, int), public.refund_ai_search(uuid) from public, anon, authenticated;
grant execute on function public.use_ai_search(uuid, int), public.refund_ai_search(uuid) to service_role;
revoke execute on function public.search_people(text, int), public.search_places(text) from public, anon;
grant execute on function public.search_people(text, int), public.search_places(text) to authenticated;
