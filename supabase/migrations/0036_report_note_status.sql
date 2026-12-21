-- Reports: "Something else" needs a written note, and every report gets a status the reporter can see.
-- Status values: received (default), reviewed, action_taken. You change them in the Supabase table editor for now.

alter table public.person_reports  add column status text not null default 'received' check (status in ('received', 'reviewed', 'action_taken'));
alter table public.message_reports add column status text not null default 'received' check (status in ('received', 'reviewed', 'action_taken'));

create or replace function public.report_message(p_message uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or not public.is_member(m.conversation_id) or m.sender_id = auth.uid() then
    raise exception 'You cannot report this message.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if p_reason = 'other' and char_length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Please write what the problem is.';
  end if;
  if (select count(*) from public.message_reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.message_reports
    (reporter_id, message_id, conversation_id, sender_id, kind, snapshot, reason, note)
  values
    (auth.uid(), m.id, m.conversation_id, m.sender_id, m.kind, m.original_text, p_reason,
     nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (reporter_id, message_id) do nothing;
end;
$$;

create or replace function public.report_person(p_user uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user = auth.uid() or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'You cannot report this person.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if p_reason = 'other' and char_length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Please write what the problem is.';
  end if;
  if (select count(*) from public.person_reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.person_reports (reporter_id, reported_id, reason, note)
  values (auth.uid(), p_user, p_reason, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (reporter_id, reported_id) do update
    set reason = excluded.reason, note = excluded.note, created_at = now(), status = 'received';
end;
$$;

-- My own reports, newest first. Shows only my reports: what I reported, why, and the status. Nothing about the other person's account.
create or replace function public.my_reports()
returns table (report_id uuid, what text, name text, reason text, note text, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, 'person', coalesce(p.display_name, 'Deleted account'), r.reason, r.note, r.status, r.created_at
    from public.person_reports r left join public.profiles p on p.id = r.reported_id
   where r.reporter_id = auth.uid()
  union all
  select r.id, 'message', coalesce(p.display_name, 'Deleted account'), r.reason, r.note, r.status, r.created_at
    from public.message_reports r left join public.profiles p on p.id = r.sender_id
   where r.reporter_id = auth.uid()
  order by created_at desc
  limit 100;
$$;

revoke execute on function public.report_message(uuid, text, text), public.report_person(uuid, text, text), public.my_reports() from public, anon;
grant execute on function public.report_message(uuid, text, text), public.report_person(uuid, text, text), public.my_reports() to authenticated;
