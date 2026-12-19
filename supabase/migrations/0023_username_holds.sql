-- Reserved usernames (mala, admin, support, ...) stay blocked for everyone, except when a name is
-- held for one specific phone number. The holder types the name at signup like any other username.
-- Holds are created by the owner from the Supabase SQL editor; nobody can create one from the app.

create table public.username_holds (
  username text primary key check (username = lower(username)),
  phone    text not null check (phone ~ '^[0-9]{6,15}$')   -- digits only, with country code, no +
);
alter table public.username_holds enable row level security;
revoke all on public.username_holds from anon, authenticated;
grant all on public.username_holds to service_role;

-- True when this username is held for the signed-in person's phone number.
create function public.username_held_for_me(u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.username_holds h
    join auth.users a on a.phone = h.phone
    where h.username = lower(u) and a.id = auth.uid());
$$;
revoke execute on function public.username_held_for_me(text) from public, anon;
grant execute on function public.username_held_for_me(text) to authenticated;

-- Reserved names are refused unless held for this person. Edits made from the SQL editor
-- (the owner) skip the reserved list and the 30-day wait.
create or replace function public.check_username() returns trigger
language plpgsql set search_path = '' as $$
declare staff boolean := current_user not in ('authenticated', 'anon');
begin
  if new.username is null then return new; end if;
  if tg_op = 'UPDATE' and new.username is not distinct from old.username then return new; end if;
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

-- The live "available" check at signup also respects holds.
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and lower(p_username) ~ '^[a-z0-9._]{1,25}$' and lower(p_username) ~ '[a-z]'
    and (not public.username_reserved(lower(p_username)) or public.username_held_for_me(p_username))
    and not exists (select 1 from public.profiles p where p.username = lower(p_username) and p.id <> auth.uid());
$$;
