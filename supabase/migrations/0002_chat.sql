-- Chat list for the signed-in user. Runs with the caller's permissions (RLS applies).
create function public.chat_list()
returns table (conversation_id uuid, name text, last_message text, last_at timestamptz)
language sql stable set search_path = '' as $$
  select c.id, p.display_name,
         coalesce(t.body, m.original_text),
         coalesce(m.created_at, c.created_at)
  from public.conversations c
  join public.profiles me on me.id = auth.uid()
  join public.profiles p on p.id = case when c.user_a = me.id then c.user_b else c.user_a end
  left join lateral (
    select x.id, x.sender_id, x.original_text, x.created_at from public.messages x
    where x.conversation_id = c.id order by x.created_at desc limit 1
  ) m on true
  left join public.message_translations t
    on t.message_id = m.id and t.language = me.language and m.sender_id <> me.id
  where me.id in (c.user_a, c.user_b)
  order by 4 desc;
$$;
revoke execute on function public.chat_list() from public, anon;
grant execute on function public.chat_list() to authenticated;

-- Limit how fast one person can send, which also limits translation cost.
create function public.limit_messages() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'You are sending too fast. Wait a minute.';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_messages() from public, anon, authenticated;
create trigger limit_messages before insert on public.messages
  for each row execute function public.limit_messages();
create index on public.messages (sender_id, created_at desc);
