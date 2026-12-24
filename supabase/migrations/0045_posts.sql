-- Posts: up to 10 photos and videos with an optional caption. One video on its own is a reel.
--
-- The files are in Cloudflare R2 (a private bucket). This database only keeps where they are. Nothing here is readable
-- directly: the app goes through the functions below, and the "posts" Edge Function turns a path into a link that
-- works for a short time, only for someone who may see the post.

create table public.posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('post', 'reel')),
  caption    text check (char_length(caption) between 1 and 2200),
  created_at timestamptz not null default now(),
  edited_at  timestamptz
);
create index on public.posts (author_id, created_at desc, id desc);

create table public.post_media (
  post_id  uuid not null references public.posts(id) on delete cascade,
  position smallint not null check (position between 0 and 9),
  kind     text not null check (kind in ('image', 'video')),
  path     text not null unique,
  -- A small picture for the grid (for a video, one of its frames).
  thumb    text not null unique,
  width    int not null check (width between 1 and 20000),
  height   int not null check (height between 1 and 20000),
  seconds  numeric(6, 2) check (seconds > 0),
  primary key (post_id, position),
  check ((kind = 'video') = (seconds is not null))
);

-- Files someone was allowed to upload but that aren't in a post yet. After a day they are thrown away.
create table public.post_uploads (
  path       text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  type       text not null,
  created_at timestamptz not null default now()
);
create index on public.post_uploads (user_id, created_at);

-- Files that no longer belong to anything, waiting to be erased from R2.
create table public.post_trash (
  path       text primary key,
  created_at timestamptz not null default now()
);

create table public.post_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  -- Not a link to the post, so the report stays when the post is deleted.
  post_id     uuid not null,
  author_id   uuid references public.profiles(id) on delete set null,
  caption     text,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other')),
  note        text,
  status      text not null default 'received' check (status in ('received', 'reviewed', 'action_taken')),
  created_at  timestamptz not null default now(),
  unique (reporter_id, post_id)
);

alter table public.posts        enable row level security;
alter table public.post_media   enable row level security;
alter table public.post_uploads enable row level security;
alter table public.post_trash   enable row level security;
alter table public.post_reports enable row level security;
revoke all on public.posts, public.post_media, public.post_uploads, public.post_trash, public.post_reports from anon, authenticated;
grant all on public.posts, public.post_media, public.post_uploads, public.post_trash, public.post_reports to service_role;

-- However a post goes away (deleted, or its account deleted), its files are put in the trash.
create function public.trash_post_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.post_trash (path) values (old.path), (old.thumb) on conflict do nothing;
  return null;
end;
$$;
create trigger trash_post_files after delete on public.post_media
  for each row execute function public.trash_post_files();
revoke execute on function public.trash_post_files() from public, anon, authenticated;

-- Who may see whose posts: your own; people you follow; and public accounts you may open. Never across a block.
create function public.can_see_posts(p_author uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and (p_author = auth.uid()
      or (not public.is_blocked(auth.uid(), p_author)
        and (exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followed_id = p_author)
          or (not coalesce((select pp.private_account from public.profile_private pp where pp.user_id = p_author), false)
              and public.can_view_person(p_author)))));
$$;

-- One row per post, with its pictures and videos in order.
create function public.post_rows(p_ids uuid[])
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, caption text,
               created_at timestamptz, edited_at timestamptz, media jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.author_id, a.display_name, a.username,
         case when public.photo_visible(a.id::text) then a.avatar_path end,
         p.kind, p.caption, p.created_at, p.edited_at,
         (select jsonb_agg(jsonb_build_object('kind', m.kind, 'path', m.path, 'thumb', m.thumb,
                   'width', m.width, 'height', m.height, 'seconds', m.seconds) order by m.position)
            from public.post_media m where m.post_id = p.id)
  from public.posts p join public.profiles a on a.id = p.author_id
  where p.id = any (p_ids) and public.can_see_posts(p.author_id)
  order by p.created_at desc, p.id desc;
$$;

-- A person's posts, newest first, a page at a time. `p_before` is the last post already shown.
create function public.posts_of(p_user uuid, p_before uuid default null, p_limit int default 30)
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, caption text,
               created_at timestamptz, edited_at timestamptz, media jsonb)
language sql stable security definer set search_path = '' as $$
  select * from public.post_rows(array(
    select p.id from public.posts p
    where p.author_id = p_user and public.can_see_posts(p_user)
      and (p_before is null
        or (p.created_at, p.id) < (select b.created_at, b.id from public.posts b where b.id = p_before and b.author_id = p_user))
    order by p.created_at desc, p.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 60)));
$$;

-- The number on a profile. A private account's number shows, like its followers do.
create function public.post_count(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when public.can_view_person(p_user) then (select count(*)::int from public.posts where author_id = p_user) else 0 end;
$$;

create function public.edit_post(p_post uuid, p_caption text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
begin
  if char_length(v_caption) > 2200 then raise exception 'A caption can have up to 2,200 characters.'; end if;
  update public.posts set caption = v_caption, edited_at = now()
  where id = p_post and author_id = auth.uid() and caption is distinct from v_caption;
  if not found and not exists (select 1 from public.posts where id = p_post and author_id = auth.uid()) then
    raise exception 'This post isn’t available.';
  end if;
end;
$$;

-- Returns the files to erase. They are also in the trash, in case erasing them fails now.
create function public.delete_post(p_post uuid) returns setof text
language plpgsql security definer set search_path = '' as $$
declare v_files text[];
begin
  if not exists (select 1 from public.posts where id = p_post and author_id = auth.uid()) then
    raise exception 'This post isn’t available.';
  end if;
  select array_agg(f.file) into v_files
  from public.post_media m cross join lateral (values (m.path), (m.thumb)) as f(file)
  where m.post_id = p_post;
  delete from public.posts where id = p_post and author_id = auth.uid();
  return query select unnest(v_files);
end;
$$;

create function public.report_post(p_post uuid, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_post public.posts;
begin
  select * into v_post from public.posts where id = p_post;
  if not found or v_post.author_id = auth.uid() or not public.can_see_posts(v_post.author_id) then
    raise exception 'You cannot report this post.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if p_reason = 'other' and char_length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Please write what the problem is.';
  end if;
  if (select count(*) from public.post_reports
       where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.post_reports (reporter_id, post_id, author_id, caption, reason, note)
  values (auth.uid(), v_post.id, v_post.author_id, v_post.caption, p_reason, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (reporter_id, post_id) do nothing;
end;
$$;

-- Post reports join the other two kinds in Settings > My reports.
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
  union all
  select r.id, 'post', coalesce(p.display_name, 'Deleted account'), r.reason, r.note, r.status, r.created_at
    from public.post_reports r left join public.profiles p on p.id = r.author_id
   where r.reporter_id = auth.uid()
  order by created_at desc
  limit 100;
$$;

-- For the Edge Function only ------------------------------------------------------------------------------------------

-- Notes the files someone is about to upload. At most 300 waiting at once (15 full posts), so nobody can fill the storage.
create function public.note_post_uploads(p_user uuid, p_files jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('post_uploads:' || p_user::text, 0));
  if (select count(*) from public.post_uploads where user_id = p_user) + jsonb_array_length(p_files) > 300 then
    raise exception 'Too many unfinished uploads. Try again tomorrow.';
  end if;
  insert into public.post_uploads (path, user_id, type)
  select f->>'path', p_user, f->>'type' from jsonb_array_elements(p_files) f;
end;
$$;

-- Makes the post. Every file must be one this person uploaded and hasn't used yet. At most 50 posts a day.
create function public.publish_post(p_author uuid, p_caption text, p_media jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_count int := jsonb_array_length(p_media);
  v_files text[];
  v_used  int;
begin
  if v_count is null or v_count not between 1 and 10 then raise exception 'A post has 1 to 10 photos and videos.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('publish_post:' || p_author::text, 0));
  -- Asked twice because the first answer got lost on the way: the same post, not a second one.
  select p.id into v_id from public.post_media m join public.posts p on p.id = m.post_id
  where m.path = p_media->0->>'path' and p.author_id = p_author;
  if found then return v_id; end if;
  if (select count(*) from public.posts where author_id = p_author and created_at > now() - interval '1 day') >= 50 then
    raise exception 'You have shared a lot today. Try again tomorrow.';
  end if;

  select array_agg(x.file) into v_files
  from jsonb_array_elements(p_media) m cross join lateral (values (m->>'path'), (m->>'thumb')) as x(file);
  delete from public.post_uploads where user_id = p_author and path = any (v_files);
  get diagnostics v_used = row_count;
  if v_used <> v_count * 2 then raise exception 'A photo or video is missing. Try again.'; end if;

  insert into public.posts (author_id, kind, caption)
  values (p_author,
          case when v_count = 1 and p_media->0->>'kind' = 'video' then 'reel' else 'post' end,
          nullif(btrim(coalesce(p_caption, '')), ''))
  returning id into v_id;
  insert into public.post_media (post_id, position, kind, path, thumb, width, height, seconds)
  select v_id, m.n - 1, m.item->>'kind', m.item->>'path', m.item->>'thumb',
         (m.item->>'width')::int, (m.item->>'height')::int, (m.item->>'seconds')::numeric
  from jsonb_array_elements(p_media) with ordinality as m(item, n);
  return v_id;
end;
$$;

-- Moves uploads older than a day into the trash, and returns some of the trash to erase.
create function public.post_files_to_erase(p_limit int default 50) returns setof text
language plpgsql security definer set search_path = '' as $$
begin
  with old as (delete from public.post_uploads where created_at < now() - interval '1 day' returning path)
  insert into public.post_trash (path) select path from old on conflict do nothing;
  return query select t.path from public.post_trash t order by t.created_at limit p_limit;
end;
$$;

revoke execute on function public.can_see_posts(uuid), public.post_rows(uuid[]), public.posts_of(uuid, uuid, int),
  public.post_count(uuid), public.edit_post(uuid, text), public.delete_post(uuid), public.report_post(uuid, text, text),
  public.my_reports(), public.note_post_uploads(uuid, jsonb), public.publish_post(uuid, text, jsonb),
  public.post_files_to_erase(int) from public, anon, authenticated;
grant execute on function public.post_rows(uuid[]), public.posts_of(uuid, uuid, int), public.post_count(uuid),
  public.edit_post(uuid, text), public.delete_post(uuid), public.report_post(uuid, text, text), public.my_reports() to authenticated;
grant execute on function public.note_post_uploads(uuid, jsonb), public.publish_post(uuid, text, jsonb),
  public.post_files_to_erase(int) to service_role;
