-- Hyperlocal: one anonymous community per real neighbourhood.
--
-- A neighbourhood community is an ordinary community (same messages, photos, voice notes,
-- translation, edit, delete, Report) with three differences:
--   * it belongs to a locality from our own list, not to a person (nobody is its creator),
--   * members are shown as "User-1234", never by name or photo,
--   * you can only join it while you are physically in that neighbourhood.
--
-- The phone sends its position to the server only to ask "which neighbourhood is this?".
-- The position itself is never saved. Only the neighbourhood name is kept, to know how long
-- you have been around (for the suggestion) and when you were last there (for auto-leave).

-- Our own list of neighbourhoods ---------------------------------------------------------
--
-- Each neighbourhood has a centre. A spot belongs to the NEAREST centre (so areas never
-- overlap) as long as it is within radius_m of it. Dense areas get a smaller radius.
-- needs_check = true means the centre was taken from public postal data and should be
-- confirmed by someone who knows the area.

create table public.localities (
  id          uuid primary key default gen_random_uuid(),
  city        text not null,
  name        text not null,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  radius_m    int not null default 2500 check (radius_m between 300 and 15000),
  needs_check boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (city, name)
);
alter table public.localities enable row level security;
revoke all on public.localities from anon, authenticated;
grant all on public.localities to service_role;

insert into public.localities (city, name, lat, lng, radius_m) values
  ('Patna', 'Gardanibagh',     25.5920, 85.1215, 2500),
  ('Patna', 'Mithapur',        25.5938, 85.1390, 2500),
  ('Patna', 'Anisabad',        25.5795, 85.0930, 2500),
  ('Patna', 'Kankarbagh',      25.5938, 85.1605, 2500),
  ('Patna', 'Rajendra Nagar',  25.6067, 85.1647, 2500),
  ('Patna', 'Phulwari Sharif', 25.5775, 85.0794, 2500);

-- Conversations and members ---------------------------------------------------------------

alter table public.conversations
  add column locality_id uuid references public.localities(id) on delete restrict;
create unique index conversations_locality on public.conversations (locality_id)
  where locality_id is not null;

-- Names stay unique among normal communities only. A neighbourhood community is found by
-- its locality, and normal communities cannot take a neighbourhood's name (see below).
drop index public.conversations_community_name;
create unique index conversations_community_name on public.conversations (lower(name))
  where kind = 'community' and locality_id is null;

alter table public.community_members
  add column alias        text,
  add column last_in_area timestamptz;
create unique index community_members_alias on public.community_members (conversation_id, alias)
  where alias is not null;
create index community_members_stale on public.community_members (last_in_area)
  where last_in_area is not null;
-- Other members may see the alias but not when someone was last in the area.
revoke select on public.community_members from authenticated;
grant select (conversation_id, user_id, role, joined_at, alias) on public.community_members to authenticated;

-- How long you have been around a neighbourhood. No coordinates are kept.
create table public.locality_presence (
  user_id          uuid not null references public.profiles(id) on delete cascade,
  locality_id      uuid not null references public.localities(id) on delete cascade,
  first_seen       timestamptz not null default now(),
  last_seen        timestamptz not null default now(),
  suppressed_until timestamptz,
  primary key (user_id, locality_id)
);
alter table public.locality_presence enable row level security;
revoke all on public.locality_presence from anon, authenticated;
grant all on public.locality_presence to service_role;
create index locality_presence_old on public.locality_presence (last_seen);

-- Names and photos stay hidden inside neighbourhood communities -----------------------------
-- Sharing a normal community lets you see someone's profile. Sharing a neighbourhood
-- community must not.

create or replace function public.shares_community(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_members a
    join public.community_members b on b.conversation_id = a.conversation_id
    join public.conversations c on c.id = a.conversation_id and c.locality_id is null
    where a.user_id = auth.uid() and b.user_id = other);
$$;
create or replace function public.shares_community_text(other text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_members a
    join public.community_members b on b.conversation_id = a.conversation_id
    join public.conversations c on c.id = a.conversation_id and c.locality_id is null
    where a.user_id = auth.uid() and b.user_id::text = other);
$$;

-- A neighbourhood community stays even when it is empty, and it has no creator to promote.
create or replace function public.community_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.conversations where id = old.conversation_id) then
    return null;      -- the whole community is being deleted
  end if;
  if old.role = 'owner' then
    update public.community_members set role = 'owner'
     where (conversation_id, user_id) = (
       select conversation_id, user_id from public.community_members
        where conversation_id = old.conversation_id order by joined_at limit 1);
  end if;
  delete from public.conversations c
   where c.id = old.conversation_id and c.kind = 'community' and c.locality_id is null
     and not exists (select 1 from public.community_members m where m.conversation_id = c.id);
  return null;
end;
$$;

-- Normal communities cannot use a neighbourhood's name ---------------------------------------

create or replace function public.create_community(p_name text, p_description text, p_avatar_path text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  n text := btrim(coalesce(p_name, ''));
  d text := btrim(coalesce(p_description, ''));
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if char_length(n) not between 2 and 50 then raise exception 'The name must be 2 to 50 characters.'; end if;
  if char_length(d) > 300 then raise exception 'The description can be up to 300 characters.'; end if;
  if exists (select 1 from public.localities l
              where lower(n) in (lower(l.name), lower(l.name || ', ' || l.city))) then
    raise exception 'That name is kept for the neighbourhood community.';
  end if;
  if p_avatar_path is not null and p_avatar_path not like auth.uid()::text || '/%' then
    raise exception 'That photo is not valid.';
  end if;
  if (select count(*) from public.conversations
       where kind = 'community' and created_by = auth.uid() and created_at > now() - interval '1 day') >= 3 then
    raise exception 'You can create up to 3 communities a day.';
  end if;
  if (select count(*) from public.community_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 communities.';
  end if;
  insert into public.conversations (kind, name, description, avatar_path, created_by)
    values ('community', n, nullif(d, ''), p_avatar_path, auth.uid())
    returning id into v;
  insert into public.community_members (conversation_id, user_id, role) values (v, auth.uid(), 'owner');
  return v;
exception when unique_violation then
  raise exception 'A community with that name already exists.';
end;
$$;

create or replace function public.edit_community(p_conversation uuid, p_name text, p_description text, p_avatar_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(coalesce(p_name, ''));
  d text := btrim(coalesce(p_description, ''));
begin
  if not exists (select 1 from public.community_members
                 where conversation_id = p_conversation and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the creator can edit the community.';
  end if;
  if char_length(n) not between 2 and 50 then raise exception 'The name must be 2 to 50 characters.'; end if;
  if char_length(d) > 300 then raise exception 'The description can be up to 300 characters.'; end if;
  if exists (select 1 from public.localities l
              where lower(n) in (lower(l.name), lower(l.name || ', ' || l.city))) then
    raise exception 'That name is kept for the neighbourhood community.';
  end if;
  if p_avatar_path is not null and p_avatar_path not like auth.uid()::text || '/%' then
    raise exception 'That photo is not valid.';
  end if;
  update public.conversations
     set name = n, description = nullif(d, ''), avatar_path = coalesce(p_avatar_path, avatar_path)
   where id = p_conversation and kind = 'community' and locality_id is null;
exception when unique_violation then
  raise exception 'A community with that name already exists.';
end;
$$;

-- Neighbourhood communities are joined from Hyperlocal only, never from the normal list.
create or replace function public.join_community(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.conversations where id = p_conversation and kind = 'community') then
    raise exception 'That community does not exist.';
  end if;
  if exists (select 1 from public.conversations where id = p_conversation and locality_id is not null) then
    raise exception 'Join this one from Hyperlocal, when you are in the neighbourhood.';
  end if;
  if exists (select 1 from public.community_bans where conversation_id = p_conversation and user_id = auth.uid()) then
    raise exception 'You were removed from this community.';
  end if;
  if (select count(*) from public.community_members where conversation_id = p_conversation) >= 1000 then
    raise exception 'This community is full.';
  end if;
  if (select count(*) from public.community_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 communities.';
  end if;
  insert into public.community_members (conversation_id, user_id) values (p_conversation, auth.uid())
    on conflict do nothing;
end;
$$;

-- Leaving a neighbourhood community also stops the suggestion for a week.
create or replace function public.leave_community(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare loc uuid;
begin
  delete from public.community_members where conversation_id = p_conversation and user_id = auth.uid();
  select locality_id into loc from public.conversations where id = p_conversation;
  if loc is not null and auth.uid() is not null then
    insert into public.locality_presence (user_id, locality_id, suppressed_until)
      values (auth.uid(), loc, now() + interval '7 days')
    on conflict (user_id, locality_id) do update set suppressed_until = excluded.suppressed_until;
  end if;
end;
$$;

-- The member list shows "User-1234" and no photo for a neighbourhood community.
create or replace function public.community_members_list(p_conversation uuid)
returns table (user_id uuid, display_name text, avatar_path text, language text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id,
         case when c.locality_id is null then p.display_name else m.alias end,
         case when c.locality_id is null then p.avatar_path else null end,
         p.language::text, m.role
  from public.community_members m
  join public.profiles p on p.id = m.user_id
  join public.conversations c on c.id = m.conversation_id
  where m.conversation_id = p_conversation and public.is_member(p_conversation)
  order by (m.role = 'owner') desc, 2
  limit 1000;
$$;

-- The community list: neighbourhood communities appear only for people who joined them.
drop function public.list_communities(text);
create function public.list_communities(p_query text default null)
returns table (conversation_id uuid, name text, description text, avatar_path text,
               members int, joined boolean, last_at timestamptz, unread int, hyperlocal boolean)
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
         c.locality_id is not null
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
         false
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

-- Hyperlocal actions ----------------------------------------------------------------------

-- Auto-leave: people who have not been in the neighbourhood for 7 days are removed.
-- Runs whenever anyone checks their location; old "time around" records are cleaned up too.
create function public.hyperlocal_sweep() returns void
language sql security definer set search_path = '' as $$
  delete from public.community_members m
   using public.conversations c
   where c.id = m.conversation_id and c.locality_id is not null
     and m.last_in_area < now() - interval '7 days';
  delete from public.locality_presence
   where last_seen < now() - interval '30 days'
     and (suppressed_until is null or suppressed_until < now());
$$;

-- Which neighbourhood is this spot in? The nearest centre within its radius, or nothing.
create function public.locality_at(p_lat double precision, p_lng double precision)
returns public.localities
language sql stable security definer set search_path = '' as $$
  select l.*
  from public.localities l
  where p_lat between -90 and 90 and p_lng between -180 and 180
    and abs(l.lat - p_lat) < 0.5 and abs(l.lng - p_lng) < 0.5
    and 6371000 * 2 * asin(sqrt(
          power(sin(radians(l.lat - p_lat) / 2), 2)
          + cos(radians(p_lat)) * cos(radians(l.lat)) * power(sin(radians(l.lng - p_lng) / 2), 2)
        )) <= l.radius_m
  order by 6371000 * 2 * asin(sqrt(
          power(sin(radians(l.lat - p_lat) / 2), 2)
          + cos(radians(p_lat)) * cos(radians(l.lat)) * power(sin(radians(l.lng - p_lng) / 2), 2)
        ))
  limit 1;
$$;
revoke execute on function public.hyperlocal_sweep(), public.locality_at(double precision, double precision)
  from public, anon, authenticated;

-- "Where am I?" Returns no row when the spot is outside every neighbourhood we cover.
-- `suggest` is true after you have been seen around the neighbourhood for at least 6 hours
-- (a gap of more than 36 hours starts the count again) and have not joined or dismissed it.
create function public.hyperlocal_detect(p_lat double precision, p_lng double precision)
returns table (locality_id uuid, name text, city text, conversation_id uuid,
               members int, joined boolean, suggest boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  loc public.localities;
  conv uuid;
  is_in boolean;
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
  is_in := conv is not null and exists (select 1 from public.community_members m
            where m.conversation_id = conv and m.user_id = auth.uid());
  if is_in then
    update public.community_members set last_in_area = now()
     where conversation_id = conv and user_id = auth.uid();
  end if;

  return query select loc.id, loc.name, loc.city, conv,
    case when conv is null then 0
         else (select count(*)::int from public.community_members m where m.conversation_id = conv) end,
    is_in,
    (not is_in)
      and pres.last_seen - pres.first_seen >= interval '6 hours'
      and (pres.suppressed_until is null or pres.suppressed_until < now());
end;
$$;

-- Join the neighbourhood you are standing in. The community is created the first time.
create function public.hyperlocal_join(p_lat double precision, p_lng double precision)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  loc public.localities;
  conv uuid;
  a text;
  tries int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into loc from public.locality_at(p_lat, p_lng);
  if loc.id is null then raise exception 'You are not in a neighbourhood we cover yet.'; end if;

  insert into public.conversations (kind, name, description, locality_id)
    values ('community', loc.name || ', ' || loc.city,
            'Hyperlocal for ' || loc.name || ', ' || loc.city || '. Everyone here is anonymous.', loc.id)
    on conflict (locality_id) where locality_id is not null do nothing;
  select c.id into conv from public.conversations c where c.locality_id = loc.id;

  if exists (select 1 from public.community_members where conversation_id = conv and user_id = auth.uid()) then
    update public.community_members set last_in_area = now()
     where conversation_id = conv and user_id = auth.uid();
    return conv;
  end if;
  if exists (select 1 from public.community_bans where conversation_id = conv and user_id = auth.uid()) then
    raise exception 'You cannot join this community.';
  end if;
  if (select count(*) from public.community_members where conversation_id = conv) >= 1000 then
    raise exception 'This community is full.';
  end if;
  if (select count(*) from public.community_members m
        join public.conversations c on c.id = m.conversation_id
       where m.user_id = auth.uid() and c.locality_id is not null) >= 3 then
    raise exception 'You can be in up to 3 neighbourhood communities. Leave one first.';
  end if;
  if (select count(*) from public.community_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 communities.';
  end if;

  loop
    tries := tries + 1;
    a := 'User-' || (case when tries <= 20 then 1000 + floor(random() * 9000)::int
                          else 100000 + floor(random() * 900000)::int end);
    begin
      insert into public.community_members (conversation_id, user_id, alias, last_in_area)
        values (conv, auth.uid(), a, now());
      exit;
    exception when unique_violation then
      if exists (select 1 from public.community_members where conversation_id = conv and user_id = auth.uid()) then
        exit;     -- another request joined this person a moment ago
      end if;
      if tries > 60 then raise exception 'Try again in a moment.'; end if;
    end;
  end loop;
  return conv;
end;
$$;

-- "Not now": stop suggesting this neighbourhood for a week.
create function public.hyperlocal_dismiss(p_locality uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.locality_presence (user_id, locality_id, suppressed_until)
  select auth.uid(), l.id, now() + interval '7 days'
    from public.localities l where l.id = p_locality and auth.uid() is not null
  on conflict (user_id, locality_id) do update set suppressed_until = excluded.suppressed_until;
$$;

revoke execute on function public.hyperlocal_detect(double precision, double precision),
  public.hyperlocal_join(double precision, double precision), public.hyperlocal_dismiss(uuid),
  public.list_communities(text) from public, anon;
grant execute on function public.hyperlocal_detect(double precision, double precision),
  public.hyperlocal_join(double precision, double precision), public.hyperlocal_dismiss(uuid),
  public.list_communities(text) to authenticated;
