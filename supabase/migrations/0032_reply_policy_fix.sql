-- Fix for 0031: the send policy looked into `messages` from inside a `messages` policy ("infinite recursion").
-- The check now runs in a small function that skips row-level security.
create function public.reply_ok(p_reply uuid, p_conversation uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_reply is null or exists (
    select 1 from public.messages r where r.id = p_reply and r.conversation_id = p_conversation);
$$;
revoke all on function public.reply_ok(uuid, uuid) from public, anon;
grant execute on function public.reply_ok(uuid, uuid) to authenticated;

drop policy "send messages" on public.messages;
create policy "send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_send(conversation_id)
    and (audio_path is null or audio_path like conversation_id::text || '/%')
    and (media_path is null or media_path like conversation_id::text || '/%')
    and public.reply_ok(reply_to, conversation_id));
