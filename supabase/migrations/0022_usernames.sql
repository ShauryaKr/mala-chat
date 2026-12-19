-- Usernames: unique, used to find people (never shown in neighbourhood communities).
-- 1 to 25 characters: letters, numbers, dot and underscore, with at least one letter.
-- Stored in lower case. Can be changed once every 30 days.

alter table public.profiles
  add column username text,
  add column username_changed_at timestamptz;

alter table public.profiles add constraint profiles_username_shape
  check (username is null or (username = lower(username) and username ~ '^[a-z0-9._]{1,25}$' and username ~ '[a-z]'));
create unique index profiles_username_key on public.profiles (username);

create function public.username_reserved(u text) returns boolean
language sql immutable set search_path = '' as $$
  select u = any (array['admin','administrator','mala','malachat','mala.chat','support','help','official','team','staff',
    'root','system','moderator','security','info','contact','anonymous','user','null','undefined','api','www']);
$$;

-- Checks every new or changed username, whoever sends it.
create function public.check_username() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.username is null then return new; end if;
  if tg_op = 'UPDATE' and new.username is not distinct from old.username then return new; end if;
  if public.username_reserved(new.username) then
    raise exception 'That username isn’t available.' using errcode = '23505';
  end if;
  if tg_op = 'UPDATE' and old.username is not null
     and old.username_changed_at is not null and old.username_changed_at > now() - interval '30 days' then
    raise exception 'You can change your username once every 30 days.' using errcode = 'P0001';
  end if;
  -- Choosing the first username at signup doesn't start the 30 days; changing it later does.
  if tg_op = 'UPDATE' and old.username is not null then new.username_changed_at := now(); end if;
  return new;
end;
$$;
create trigger profiles_check_username before insert or update of username on public.profiles
  for each row execute function public.check_username();

grant insert (username), update (username) on public.profiles to authenticated;

-- "Is this free?" while typing (the signed-in person's own username counts as free).
create function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and lower(p_username) ~ '^[a-z0-9._]{1,25}$' and lower(p_username) ~ '[a-z]'
    and not public.username_reserved(lower(p_username))
    and not exists (select 1 from public.profiles p where p.username = lower(p_username) and p.id <> auth.uid());
$$;
revoke execute on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;

-- Let people find me by my phone number (on by default). A username always works.
alter table public.profile_private add column find_by_number boolean not null default true;

-- One search for New chat: by username, or by exact phone number. 20 searches an hour, like before.
create function public.find_person(p_kind text, p_query text)
returns table (id uuid, display_name text, username text, language text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from public.phone_lookups l
      where l.user_id = auth.uid() and l.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many searches. Try again later.';
  end if;
  insert into public.phone_lookups (user_id) values (auth.uid());
  if p_kind = 'username' then
    return query
      select p.id, p.display_name, p.username, p.language::text
      from public.profiles p
      where p.username = lower(regexp_replace(btrim(p_query), '^@', ''))
        and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id);
  else
    return query
      select p.id, p.display_name, p.username, p.language::text
      from auth.users u
      join public.profiles p on p.id = u.id
      left join public.profile_private pp on pp.user_id = p.id
      where u.phone = regexp_replace(p_query, '\D', '', 'g')
        and coalesce(pp.find_by_number, true)
        and p.id <> auth.uid() and not public.is_blocked(auth.uid(), p.id);
  end if;
end;
$$;
revoke execute on function public.find_person(text, text) from public, anon;
grant execute on function public.find_person(text, text) to authenticated;

-- Another person's profile now carries their username too.
drop function public.person_profile(uuid);
create function public.person_profile(p_user uuid)
returns table (id uuid, display_name text, username text, language text, bio text, avatar_path text, conversation_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, p.language::text, p.bio,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         (select c.id from public.conversations c
            where c.user_a = least(auth.uid(), p.id) and c.user_b = greatest(auth.uid(), p.id))
  from public.profiles p
  where p.id = p_user
    and (p.id = auth.uid()
      or exists (select 1 from public.conversations c
           where (c.user_a = auth.uid() and c.user_b = p.id) or (c.user_b = auth.uid() and c.user_a = p.id))
      or public.shares_community(p.id));
$$;
revoke execute on function public.person_profile(uuid) from public, anon;
grant execute on function public.person_profile(uuid) to authenticated;
