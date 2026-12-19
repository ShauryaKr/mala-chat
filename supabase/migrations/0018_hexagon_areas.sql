-- Hyperlocal areas made of hexagons.
--
-- The world is cut into hexagons about 3 km wide (H3 size 6). Where fewer than 50,000 people live
-- in a hexagon, neighbouring hexagons are merged into one bigger area until it reaches 50,000.
-- That work is done once, offline, by scripts/hex-communities/build.py, which fills the two tables
-- below. Each area is a row in `localities`, so everything built for neighbourhood communities
-- (anonymous members, the 15-day rule, the list, Report, translation) works for it unchanged.
--
-- The phone works out its own hexagon with h3-js and sends only hexagon ids, never coordinates.

alter table public.localities
  add column area_cell  text unique,        -- H3 id of the merged area
  add column area_res   smallint,
  add column population int;

-- Which area each 3 km hexagon belongs to. Every hexagon is in exactly one area.
create table public.hex_cells (
  cell        text primary key,
  locality_id uuid not null references public.localities(id) on delete cascade
);
create index hex_cells_locality on public.hex_cells (locality_id);
alter table public.hex_cells enable row level security;
revoke all on public.hex_cells from anon, authenticated;
grant all on public.hex_cells to service_role;

create function public.hex_locality(p_cell text) returns public.localities
language sql stable security definer set search_path = '' as $$
  select l.* from public.hex_cells h
  join public.localities l on l.id = h.locality_id
  where h.cell = p_cell;
$$;
revoke execute on function public.hex_locality(text) from public, anon, authenticated;

-- "Where am I?" p_cells[1] is your own hexagon. Same answer as before: your area, how many
-- members, whether you joined (and when you leave), and whether to suggest joining.
create function public.hex_detect(p_cells text[])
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
  if p_cells is null or cardinality(p_cells) not between 1 and 19 then raise exception 'Bad location.'; end if;
  perform public.hyperlocal_sweep();
  select * into loc from public.hex_locality(p_cells[1]);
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

-- The areas around you, for the map. p_cells is your hexagon plus its neighbours.
-- Each area comes with all of its hexagons, so the phone can draw its outline.
create function public.hex_nearby(p_cells text[])
returns table (locality_id uuid, name text, city text, conversation_id uuid, members int,
               joined boolean, leaves_at timestamptz, lat double precision, lng double precision,
               population int, cells text[])
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.city, c.id,
         coalesce((select count(*)::int from public.community_members m where m.conversation_id = c.id), 0),
         exists (select 1 from public.community_members m where m.conversation_id = c.id and m.user_id = auth.uid()),
         (select m.joined_at + interval '15 days' from public.community_members m
           where m.conversation_id = c.id and m.user_id = auth.uid()),
         l.lat, l.lng, l.population,
         (select array_agg(h2.cell) from public.hex_cells h2 where h2.locality_id = l.id)
  from public.localities l
  left join public.conversations c on c.locality_id = l.id
  where auth.uid() is not null
    and p_cells is not null and cardinality(p_cells) between 1 and 19
    and l.id in (select h.locality_id from public.hex_cells h where h.cell = any (p_cells))
  limit 30;
$$;

-- Join an area from the map. You must be in it or next to it: one of your hexagons has to belong to it.
create function public.hex_join(p_cells text[], p_locality uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  loc public.localities;
  conv uuid;
  a text;
  tries int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_cells is null or cardinality(p_cells) not between 1 and 19 then raise exception 'Bad location.'; end if;
  select l.* into loc from public.localities l
   where l.id = p_locality and l.area_cell is not null
     and exists (select 1 from public.hex_cells h where h.locality_id = l.id and h.cell = any (p_cells));
  if loc.id is null then raise exception 'You need to be near this area to join it.'; end if;

  insert into public.conversations (kind, name, description, locality_id)
    values ('community', left(loc.name || ', ' || loc.city, 50),
            'Hyperlocal for ' || loc.name || ', ' || loc.city || '. Everyone here is anonymous.', loc.id)
    on conflict (locality_id) where locality_id is not null do nothing;
  select c.id into conv from public.conversations c where c.locality_id = loc.id;

  if exists (select 1 from public.community_members where conversation_id = conv and user_id = auth.uid()) then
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
        exit;
      end if;
      if tries > 60 then raise exception 'Try again in a moment.'; end if;
    end;
  end loop;
  return conv;
end;
$$;

revoke execute on function public.hex_detect(text[]), public.hex_nearby(text[]),
  public.hex_join(text[], uuid) from public, anon;
grant execute on function public.hex_detect(text[]), public.hex_nearby(text[]),
  public.hex_join(text[], uuid) to authenticated;
