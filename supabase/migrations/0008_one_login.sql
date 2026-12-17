-- One active login per phone number.
-- After signing in, the app asks which OTHER logins this number has, and the person
-- must end each of them before they can continue (or cancel the new login).
-- Both functions only ever look at the signed-in user's own logins.

create or replace function public.other_logins()
returns table (id uuid, user_agent text, created_at timestamptz, last_active timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.user_agent,
    s.created_at,
    coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) as last_active
  from auth.sessions s
  where s.user_id = (select auth.uid())
    -- not the login that is asking
    and s.id is distinct from nullif(auth.jwt() ->> 'session_id', '')::uuid
    -- still able to sign in again (not expired, not already signed out)
    and (s.not_after is null or s.not_after > now())
    and exists (
      select 1 from auth.refresh_tokens r
      where r.session_id = s.id and not r.revoked
    )
  order by 4 desc;
$$;

create or replace function public.end_login(p_session uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  -- Never end the login that is asking; that is what signing out is for.
  if p_session is not distinct from nullif(auth.jwt() ->> 'session_id', '')::uuid then
    return false;
  end if;
  delete from auth.sessions
  where id = p_session and user_id = (select auth.uid());
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.other_logins() from public, anon;
revoke all on function public.end_login(uuid) from public, anon;
grant execute on function public.other_logins() to authenticated;
grant execute on function public.end_login(uuid) to authenticated;
