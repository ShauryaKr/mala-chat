-- Lets the app ask "is my login still valid?". When this number signs in somewhere else and
-- ends this login (see 0008), the app on this device finds out within seconds instead of
-- after the next hourly refresh. Answers about the asking login only.

create or replace function public.session_alive()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    -- Old tokens without a session id can't be checked, so don't sign anyone out.
    when nullif(auth.jwt() ->> 'session_id', '') is null then true
    else exists (
      select 1 from auth.sessions s
      where s.id = (auth.jwt() ->> 'session_id')::uuid
        and s.user_id = (select auth.uid())
        and (s.not_after is null or s.not_after > now())
    )
  end;
$$;

revoke all on function public.session_alive() from public, anon;
grant execute on function public.session_alive() to authenticated;
