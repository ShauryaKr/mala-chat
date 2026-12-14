-- Lets the server show the free call time, and reset it while testing.
-- Only the server can run these; the app can't call them directly.
create function public.reset_call_seconds(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.calls set translated_seconds = 0
  where caller_id = p_user
    and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
$$;

revoke execute on function public.reset_call_seconds(uuid) from public, anon, authenticated;
grant execute on function public.reset_call_seconds(uuid), public.call_seconds_left(uuid) to service_role;
