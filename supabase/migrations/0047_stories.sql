-- Stories that last 24 hours, Close Friends, and three new things on a post: the people in it, a place, and its shape.
--
-- As with posts, nothing here is readable directly. The files are in the same private Cloudflare R2 bucket, and the
-- "stories" Edge Function turns their paths into links that work for a short time.

-- Posts: place, shape and people -----------------------------------------------------------------------------------------
alter table public.posts
  -- Words the person typed or chose. Never coordinates.
  add column place text check (char_length(place) between 1 and 80),
  -- The shape chosen for the whole post (width / height). Empty: the shape of its first photo or video.
  add column frame numeric(5, 4) check (frame between 0.74 and 1.92);

create table public.post_tags (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index on public.post_tags (user_id, created_at desc);

-- Stories ------------------------------------------------------------------------------------------------------------------
create table public.close_friends (
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  friend_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);

create table public.stories (
  -- Chosen by the app, so sharing again after a lost connection can't make a second one.
  id         uuid primary key,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('image', 'video', 'text')),
  path       text unique,
  thumb      text unique,
  width      int check (width between 1 and 20000),
  height     int check (height between 1 and 20000),
  seconds    numeric(5, 2) check (seconds > 0),
  -- Whether the photo fills the screen or is shown whole.
  fit        text not null default 'cover' check (fit in ('cover', 'contain')),
  -- Which colour is behind it.
  background smallint not null default 0 check (background between 0 and 20),
  caption    text check (char_length(caption) between 1 and 500),
  -- [{ text, x, y, size, color, style, user? }]. Kept as words, not drawn into the photo, so they can be translated.
  texts      jsonb not null default '[]' check (jsonb_typeof(texts) = 'array' and jsonb_array_length(texts) <= 10),
  -- Everyone who may see my posts, my Close Friends, or only the chats it was sent to.
  audience   text not null default 'all' check (audience in ('all', 'close', 'sent')),
  created_at timestamptz not null default now(),
  check ((kind = 'text') = (path is null) and (path is null) = (thumb is null) and (path is null) = (width is null) and (path is null) = (height is null)),
  check ((kind = 'video') = (seconds is not null))
);
create index on public.stories (author_id, created_at);
create index on public.stories (created_at);

create table public.story_sends (
  story_id        uuid not null references public.stories(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  primary key (story_id, conversation_id)
);
create table public.story_mentions (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (story_id, user_id)
);
create index on public.story_mentions (user_id);
create table public.story_views (
  story_id   uuid not null references public.stories(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);
create table public.story_translations (
  story_id uuid not null references public.stories(id) on delete cascade,
  language text not null,
  -- The caption first, then the texts, in order.
  words    jsonb not null,
  primary key (story_id, language)
);
create table public.story_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  -- Not a link to the story, so the report stays when the story is gone.
  story_id    uuid not null,
  author_id   uuid references public.profiles(id) on delete set null,
  words       text,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other')),
  note        text,
  status      text not null default 'received' check (status in ('received', 'reviewed', 'action_taken')),
  created_at  timestamptz not null default now(),
  unique (reporter_id, story_id)
);
create index on public.story_reports (story_id);

do $$
declare t text;
begin
  foreach t in array array['post_tags', 'close_friends', 'stories', 'story_sends', 'story_mentions', 'story_views',
    'story_translations', 'story_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- However a story goes away, its files are put in the trash.
create function public.trash_story_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.path is not null then
    insert into public.post_trash (path) values (old.path), (old.thumb) on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger trash_story_files after delete on public.stories
  for each row execute function public.trash_story_files();

-- Runs before every upload: stories older than a day, uploads that were never used, then the trash. A story someone
-- reported is kept (nobody can open it) for 30 days, so the report can be looked at.
create or replace function public.post_files_to_erase(p_limit int default 50) returns setof text
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.stories s
  where s.id in (
    select o.id from public.stories o
    where o.created_at < now() - interval '24 hours'
      and not exists (select 1 from public.story_reports r where r.story_id = o.id and r.created_at > now() - interval '30 days')
    order by o.created_at limit 200);
  with old as (delete from public.post_uploads where created_at < now() - interval '1 day' returning path)
  insert into public.post_trash (path) select path from old on conflict do nothing;
  return query select t.path from public.post_trash t order by t.created_at limit p_limit;
end;
$$;

-- Who may see a story: its author; people blocked in either direction never; and then by who it was shared with.
create function public.can_see_story(p_story uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.stories s
    where s.id = p_story and s.created_at > now() - interval '24 hours'
      and (s.author_id = auth.uid()
        or (not public.is_blocked(auth.uid(), s.author_id)
          and case s.audience
                when 'all' then public.can_see_posts(s.author_id)
                when 'close' then exists (select 1 from public.close_friends c where c.owner_id = s.author_id and c.friend_id = auth.uid())
                else exists (select 1 from public.story_sends x where x.story_id = s.id and public.is_member(x.conversation_id))
              end)));
$$;

create function public.story_rows(p_ids uuid[])
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, path text, thumb text,
               width int, height int, seconds numeric, fit text, background smallint, caption text, texts jsonb,
               audience text, created_at timestamptz, seen boolean, views int, foreign_words boolean, translation jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.author_id, a.display_name, a.username,
         case when public.photo_visible(a.id::text) then a.avatar_path end,
         s.kind, s.path, s.thumb, s.width, s.height, s.seconds, s.fit, s.background, s.caption, s.texts,
         s.audience, s.created_at,
         s.author_id = auth.uid() or exists (select 1 from public.story_views v where v.story_id = s.id and v.user_id = auth.uid()),
         -- Only the author is told how many people saw it.
         case when s.author_id = auth.uid() then (select count(*)::int from public.story_views v where v.story_id = s.id and not public.is_blocked(auth.uid(), v.user_id)) end,
         public.no_shared_language(auth.uid(), s.author_id),
         (select t.words from public.story_translations t join public.profiles me on me.id = auth.uid()
           where t.story_id = s.id and t.language = me.language::text)
  from public.stories s join public.profiles a on a.id = s.author_id
  where s.id = any (p_ids) and public.can_see_story(s.id)
  order by s.created_at, s.id;
$$;

-- One person's stories, oldest first. Ones only sent to a chat are opened from that chat.
create function public.stories_of(p_user uuid)
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, path text, thumb text,
               width int, height int, seconds numeric, fit text, background smallint, caption text, texts jsonb,
               audience text, created_at timestamptz, seen boolean, views int, foreign_words boolean, translation jsonb)
language sql stable security definer set search_path = '' as $$
  select * from public.story_rows(array(
    select s.id from public.stories s
    where s.author_id = p_user and s.audience <> 'sent' and s.created_at > now() - interval '24 hours'
    order by s.created_at desc limit 100));
$$;

-- The row on Home: me and the people I follow who have a story now. New ones first. The picture is of the newest one.
create function public.story_rail()
returns table (user_id uuid, name text, username text, avatar_path text, mine boolean, fresh boolean, close boolean,
               kind text, thumb text, background smallint, words text, latest_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with mine_and_followed as (
    select auth.uid() as author
    union
    select f.followed_id from public.follows f where f.follower_id = auth.uid()
  ),
  shown as (
    select s.*, s.author_id <> auth.uid() and not exists (select 1 from public.story_views v where v.story_id = s.id and v.user_id = auth.uid()) as is_new
    from public.stories s join mine_and_followed m on m.author = s.author_id
    where s.created_at > now() - interval '24 hours' and s.audience <> 'sent' and public.can_see_story(s.id)
      and not exists (select 1 from public.restrictions r where r.restrictor_id = auth.uid() and r.restricted_id = s.author_id)
  ),
  people as (
    select distinct on (h.author_id) h.author_id, h.kind, h.thumb, h.background,
           coalesce(h.texts->0->>'text', h.caption) as words, h.created_at,
           bool_or(h.is_new) over (partition by h.author_id) as fresh,
           bool_or(h.is_new and h.audience = 'close') over (partition by h.author_id) as close
    from shown h
    order by h.author_id, h.created_at desc, h.id desc
  )
  select p.id, p.display_name, p.username, case when public.photo_visible(p.id::text) then p.avatar_path end,
         p.id = auth.uid(), w.fresh, w.close, w.kind, w.thumb, w.background, left(w.words, 60), w.created_at
  from people w join public.profiles p on p.id = w.author_id
  order by p.id = auth.uid() desc, w.fresh desc, w.created_at desc
  limit 60;
$$;

-- For the ring around a photo on a profile: none | seen | new.
create function public.story_state(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when count(*) = 0 then 'none' when bool_or(not r.seen) then 'new' else 'seen' end from public.stories_of(p_user) r;
$$;

create function public.note_story_view(p_story uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_see_story(p_story) then return; end if;
  insert into public.story_views (story_id, user_id)
  select s.id, auth.uid() from public.stories s where s.id = p_story and s.author_id <> auth.uid()
  on conflict do nothing;
end;
$$;

-- Who saw my story, latest first. Nobody else can ask.
create function public.story_viewers(p_story uuid)
returns table (user_id uuid, display_name text, username text, avatar_path text, seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, case when public.photo_visible(p.id::text) then p.avatar_path end, v.created_at
  from public.story_views v
  join public.stories s on s.id = v.story_id and s.author_id = auth.uid()
  join public.profiles p on p.id = v.user_id
  where v.story_id = p_story and not public.is_blocked(auth.uid(), p.id)
  order by v.created_at desc
  limit 500;
$$;

-- Returns the files to erase. They are also in the trash, in case erasing them fails now.
create function public.delete_story(p_story uuid) returns setof text
language plpgsql security definer set search_path = '' as $$
declare v_story public.stories;
begin
  delete from public.stories where id = p_story and author_id = auth.uid() returning * into v_story;
  if v_story.id is null then raise exception 'This story isn’t available.'; end if;
  if v_story.path is not null then return query select unnest(array[v_story.path, v_story.thumb]); end if;
end;
$$;

create function public.report_story(p_story uuid, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_story public.stories;
begin
  select * into v_story from public.stories where id = p_story;
  if not found or v_story.author_id = auth.uid() or not public.can_see_story(p_story) then
    raise exception 'You cannot report this story.';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then
    raise exception 'Choose a reason.';
  end if;
  if p_reason = 'other' and char_length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Please write what the problem is.';
  end if;
  if (select count(*) from public.story_reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.story_reports (reporter_id, story_id, author_id, words, reason, note)
  values (auth.uid(), v_story.id, v_story.author_id,
          nullif(concat_ws(E'\n', v_story.caption, (select string_agg(x->>'text', E'\n') from jsonb_array_elements(v_story.texts) x)), ''),
          p_reason, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (reporter_id, story_id) do nothing;
end;
$$;

-- Close Friends. Nobody is told they were added or removed.
create function public.close_friend_list()
returns table (user_id uuid, display_name text, username text, avatar_path text, close boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, case when public.photo_visible(p.id::text) then p.avatar_path end, c.friend_id is not null
  from (select f.followed_id as person from public.follows f where f.follower_id = auth.uid()
        union select f.follower_id from public.follows f where f.followed_id = auth.uid()
        union select x.friend_id from public.close_friends x where x.owner_id = auth.uid()) q
  join public.profiles p on p.id = q.person
  left join public.close_friends c on c.owner_id = auth.uid() and c.friend_id = p.id
  where not public.is_blocked(auth.uid(), p.id)
  order by c.friend_id is null, lower(p.display_name), p.id
  limit 1000;
$$;
create function public.set_close_friend(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not p_on then
    delete from public.close_friends where owner_id = auth.uid() and friend_id = p_user;
    return;
  end if;
  if p_user = auth.uid() or not public.can_view_person(p_user) then raise exception 'You cannot add this person.'; end if;
  insert into public.close_friends (owner_id, friend_id) values (auth.uid(), p_user) on conflict do nothing;
end;
$$;

-- For the Edge Function only -------------------------------------------------------------------------------------------------
create function public.is_in_chat(p_chat uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations c
    where c.id = p_chat and (
      p_user in (c.user_a, c.user_b)
      or exists (select 1 from public.community_members m where m.conversation_id = c.id and m.user_id = p_user)
      or exists (select 1 from public.group_members g where g.conversation_id = c.id and g.user_id = p_user)));
$$;
-- Whether p_author may name p_user in a post or story: nobody blocked, and never someone who can only be found by number,
-- unless the two already have a chat.
create function public.may_name(p_author uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_author <> p_user
    and exists (select 1 from public.profiles p where p.id = p_user)
    and not public.is_blocked(p_author, p_user)
    and (not coalesce((select x.number_only from public.profile_private x where x.user_id = p_user), false)
      or exists (select 1 from public.conversations c where c.user_a = least(p_author, p_user) and c.user_b = greatest(p_author, p_user)));
$$;

create function public.publish_story(p_author uuid, p_id uuid, p_story jsonb, p_chats uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_path     text := p_story->>'path';
  v_thumb    text := p_story->>'thumb';
  v_audience text := p_story->>'audience';
  v_used     int;
  v_person   uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('publish_story:' || p_author::text, 0));
  if exists (select 1 from public.stories where id = p_id) then
    if exists (select 1 from public.stories where id = p_id and author_id = p_author) then return p_id; end if;
    raise exception 'Something went wrong. Try again.';
  end if;
  if (select count(*) from public.stories where author_id = p_author and created_at > now() - interval '1 day') >= 100 then
    raise exception 'You have shared a lot today. Try again tomorrow.';
  end if;
  if v_audience = 'sent' then
    if coalesce(cardinality(p_chats), 0) not between 1 and 5
      or exists (select 1 from unnest(p_chats) c where not public.is_in_chat(c, p_author)) then
      raise exception 'Choose up to 5 of your chats.';
    end if;
  end if;
  if v_path is not null then
    delete from public.post_uploads where user_id = p_author and path in (v_path, v_thumb);
    get diagnostics v_used = row_count;
    if v_used <> 2 then raise exception 'The photo or video is missing. Try again.'; end if;
  end if;
  insert into public.stories (id, author_id, kind, path, thumb, width, height, seconds, fit, background, caption, texts, audience)
  values (p_id, p_author, p_story->>'kind', v_path, v_thumb, (p_story->>'width')::int, (p_story->>'height')::int, (p_story->>'seconds')::numeric,
          p_story->>'fit', (p_story->>'background')::smallint, nullif(btrim(coalesce(p_story->>'caption', '')), ''), p_story->'texts', v_audience);
  if v_audience = 'sent' then
    insert into public.story_sends (story_id, conversation_id) select distinct p_id, c from unnest(p_chats) c;
  end if;
  for v_person in
    select distinct (t->>'user')::uuid from jsonb_array_elements(p_story->'texts') t where t->>'user' is not null
  loop
    if public.may_name(p_author, v_person) then
      insert into public.story_mentions (story_id, user_id) values (p_id, v_person);
      perform public.ping_user(v_person);
    end if;
  end loop;
  return p_id;
end;
$$;

-- Posts again, now with place, shape and people. The three new parts can be left out, so the server function that is
-- running while this is applied keeps working.
drop function public.publish_post(uuid, text, jsonb);
create function public.publish_post(p_author uuid, p_caption text, p_media jsonb, p_place text default null, p_frame numeric default null, p_tags uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid;
  v_count  int := jsonb_array_length(p_media);
  v_files  text[];
  v_used   int;
  v_person uuid;
begin
  if v_count is null or v_count not between 1 and 10 then raise exception 'A post has 1 to 10 photos and videos.'; end if;
  if coalesce(cardinality(p_tags), 0) > 20 then raise exception 'You can tag up to 20 people.'; end if;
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

  insert into public.posts (author_id, kind, caption, place, frame)
  values (p_author,
          case when v_count = 1 and p_media->0->>'kind' = 'video' then 'reel' else 'post' end,
          nullif(btrim(coalesce(p_caption, '')), ''), nullif(btrim(coalesce(p_place, '')), ''), p_frame)
  returning id into v_id;
  insert into public.post_media (post_id, position, kind, path, thumb, width, height, seconds)
  select v_id, m.n - 1, m.item->>'kind', m.item->>'path', m.item->>'thumb',
         (m.item->>'width')::int, (m.item->>'height')::int, (m.item->>'seconds')::numeric
  from jsonb_array_elements(p_media) with ordinality as m(item, n);
  for v_person in select distinct t from unnest(coalesce(p_tags, '{}')) t loop
    if public.may_name(p_author, v_person) then
      insert into public.post_tags (post_id, user_id) values (v_id, v_person);
      perform public.ping_user(v_person);
    end if;
  end loop;
  return v_id;
end;
$$;

drop function public.posts_of(uuid, uuid, int);
drop function public.post_rows(uuid[]);
create function public.post_rows(p_ids uuid[])
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, caption text,
               created_at timestamptz, edited_at timestamptz, media jsonb,
               likes int, comments int, shares int, liked boolean, saved boolean, follow text, foreign_words boolean, translation text,
               place text, frame numeric, tags jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.author_id, a.display_name, a.username,
         case when public.photo_visible(a.id::text) then a.avatar_path end,
         p.kind, p.caption, p.created_at, p.edited_at,
         (select jsonb_agg(jsonb_build_object('kind', m.kind, 'path', m.path, 'thumb', m.thumb,
                   'width', m.width, 'height', m.height, 'seconds', m.seconds) order by m.position)
            from public.post_media m where m.post_id = p.id),
         p.likes_n, p.comments_n, p.shares_n,
         exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid()),
         exists (select 1 from public.post_saves s where s.post_id = p.id and s.user_id = auth.uid()),
         case when p.author_id = auth.uid() then 'me'
              when exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followed_id = p.author_id) then 'yes'
              when exists (select 1 from public.follow_requests r where r.requester_id = auth.uid() and r.target_id = p.author_id) then 'requested'
              else 'no' end,
         public.no_shared_language(auth.uid(), p.author_id),
         (select t.body from public.post_translations t join public.profiles me on me.id = auth.uid()
           where t.post_id = p.id and t.language = me.language::text),
         p.place, p.frame,
         coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.display_name, 'username', q.username) order by g.created_at, q.id)
            from public.post_tags g join public.profiles q on q.id = g.user_id
           where g.post_id = p.id and not public.is_blocked(auth.uid(), q.id)), '[]')
  from public.posts p join public.profiles a on a.id = p.author_id
  where p.id = any (p_ids) and public.can_see_posts(p.author_id)
  order by p.created_at desc, p.id desc;
$$;
create function public.posts_of(p_user uuid, p_before uuid default null, p_limit int default 30)
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, caption text,
               created_at timestamptz, edited_at timestamptz, media jsonb,
               likes int, comments int, shares int, liked boolean, saved boolean, follow text, foreign_words boolean, translation text,
               place text, frame numeric, tags jsonb)
language sql stable security definer set search_path = '' as $$
  select * from public.post_rows(array(
    select p.id from public.posts p
    where p.author_id = p_user and public.can_see_posts(p_user)
      and (p_before is null
        or (p.created_at, p.id) < (select b.created_at, b.id from public.posts b where b.id = p_before and b.author_id = p_user))
    order by p.created_at desc, p.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 60)));
$$;

-- Anyone can take their own name off someone's post.
create function public.remove_my_tag(p_post uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.post_tags where post_id = p_post and user_id = auth.uid();
$$;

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
  union all
  select r.id, 'comment', coalesce(p.display_name, 'Deleted account'), r.reason, r.note, r.status, r.created_at
    from public.post_comment_reports r left join public.profiles p on p.id = r.author_id
   where r.reporter_id = auth.uid()
  union all
  select r.id, 'story', coalesce(p.display_name, 'Deleted account'), r.reason, r.note, r.status, r.created_at
    from public.story_reports r left join public.profiles p on p.id = r.author_id
   where r.reporter_id = auth.uid()
  order by created_at desc
  limit 100;
$$;

-- Notifications: two new kinds, 'tag' (a post) and 'mention' (a story) ---------------------------------------------------------
drop function public.my_notifications();
create function public.my_notifications()
returns table (kind text, user_id uuid, display_name text, username text, avatar_path text,
               created_at timestamptz, i_follow boolean, is_new boolean, i_requested boolean,
               post_id uuid, others int, body text, story_id uuid)
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at),
  liked as (
    select l.post_id, l.user_id, l.created_at,
           row_number() over (partition by l.post_id order by l.created_at desc) as place,
           (count(*) over (partition by l.post_id))::int as people
    from public.post_likes l join public.posts p on p.id = l.post_id
    where p.author_id = auth.uid() and l.user_id <> auth.uid() and l.created_at > now() - interval '30 days'
      and not public.is_blocked(auth.uid(), l.user_id)
  ),
  items as (
    select 'request'::text as kind, r.requester_id as who, r.created_at, null::uuid as post_id, 0 as others, null::text as body, null::uuid as story_id
      from public.follow_requests r where r.target_id = auth.uid()
    union all
    select 'follow', f.follower_id, f.created_at, null, 0, null, null
      from public.follows f where f.followed_id = auth.uid() and f.created_at > now() - interval '30 days'
    union all
    select 'accepted', a.accepter_id, a.created_at, null, 0, null, null
      from public.follow_accepts a
     where a.requester_id = auth.uid() and a.created_at > now() - interval '30 days'
       and exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = a.accepter_id)
    union all
    select 'like', k.user_id, k.created_at, k.post_id, k.people - 1, null, null from liked k where k.place = 1
    union all
    select case when p.author_id = auth.uid() then 'comment' else 'reply' end, c.author_id, c.created_at, c.post_id, 0, left(c.body, 120), null
      from public.post_comments c
      join public.posts p on p.id = c.post_id
      left join public.post_comments up on up.id = c.parent_id
     where c.author_id <> auth.uid() and c.created_at > now() - interval '30 days'
       and (p.author_id = auth.uid() or (up.author_id = auth.uid() and public.can_see_posts(p.author_id)))
    union all
    -- Someone put my name on a post, or in a story I may open.
    select 'tag', p.author_id, g.created_at, p.id, 0, null, null
      from public.post_tags g join public.posts p on p.id = g.post_id
     where g.user_id = auth.uid() and g.created_at > now() - interval '30 days' and public.can_see_posts(p.author_id)
    union all
    select 'mention', s.author_id, s.created_at, null, 0, null, s.id
      from public.story_mentions n join public.stories s on s.id = n.story_id
     where n.user_id = auth.uid() and public.can_see_story(s.id)
  )
  select i.kind, p.id, p.display_name, p.username,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         i.created_at,
         exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = p.id),
         i.created_at > (select at from seen),
         exists (select 1 from public.follow_requests q where q.requester_id = auth.uid() and q.target_id = p.id),
         i.post_id, i.others, i.body, i.story_id
  from items i
  join public.profiles p on p.id = i.who
  where not public.is_blocked(auth.uid(), p.id)
  order by i.created_at desc
  limit 100;
$$;

create or replace function public.notification_count() returns int
language sql stable security definer set search_path = '' as $$
  with seen as (select coalesce((select s.seen_at from public.notifications_seen s where s.user_id = auth.uid()), '-infinity') as at)
  select (select count(*)::int from public.follow_requests r
            where r.target_id = auth.uid() and r.created_at > (select at from seen))
       + (select count(*)::int from public.follows f
            where f.followed_id = auth.uid() and f.created_at > (select at from seen))
       + (select count(*)::int from public.follow_accepts a
            where a.requester_id = auth.uid() and a.created_at > (select at from seen))
       + (select count(*)::int from public.group_invites i
            where i.user_id = auth.uid() and i.created_at > (select at from seen))
       -- However many people like one post, it is one line, so it counts as one.
       + (select count(distinct l.post_id)::int from public.post_likes l join public.posts p on p.id = l.post_id
            where p.author_id = auth.uid() and l.user_id <> auth.uid()
              and l.created_at > greatest((select at from seen), now() - interval '30 days')
              and not public.is_blocked(auth.uid(), l.user_id))
       + (select count(*)::int from public.post_comments c
            join public.posts p on p.id = c.post_id
            left join public.post_comments up on up.id = c.parent_id
            where c.author_id <> auth.uid() and c.created_at > greatest((select at from seen), now() - interval '30 days')
              and (p.author_id = auth.uid() or (up.author_id = auth.uid() and public.can_see_posts(p.author_id)))
              and not public.is_blocked(auth.uid(), c.author_id))
       + (select count(*)::int from public.post_tags g join public.posts p on p.id = g.post_id
            where g.user_id = auth.uid() and g.created_at > greatest((select at from seen), now() - interval '30 days')
              and public.can_see_posts(p.author_id))
       + (select count(*)::int from public.story_mentions n join public.stories s on s.id = n.story_id
            where n.user_id = auth.uid() and s.created_at > (select at from seen) and public.can_see_story(s.id));
$$;

-- Permissions ----------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.story_rows(uuid[]),
  public.stories_of(uuid),
  public.story_rail(),
  public.story_state(uuid),
  public.note_story_view(uuid),
  public.story_viewers(uuid),
  public.delete_story(uuid),
  public.report_story(uuid, text, text),
  public.close_friend_list(),
  public.set_close_friend(uuid, boolean),
  public.post_rows(uuid[]),
  public.posts_of(uuid, uuid, int),
  public.remove_my_tag(uuid),
  public.my_reports(),
  public.my_notifications(),
  public.notification_count(),
  public.publish_story(uuid, uuid, jsonb, uuid[]),
  public.publish_post(uuid, text, jsonb, text, numeric, uuid[]),
  public.post_files_to_erase(int),
  public.trash_story_files(),
  public.can_see_story(uuid),
  public.is_in_chat(uuid, uuid),
  public.may_name(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.story_rows(uuid[]),
  public.stories_of(uuid),
  public.story_rail(),
  public.story_state(uuid),
  public.note_story_view(uuid),
  public.story_viewers(uuid),
  public.delete_story(uuid),
  public.report_story(uuid, text, text),
  public.close_friend_list(),
  public.set_close_friend(uuid, boolean),
  public.post_rows(uuid[]),
  public.posts_of(uuid, uuid, int),
  public.remove_my_tag(uuid),
  public.my_reports(),
  public.my_notifications(),
  public.notification_count()
  to authenticated;
grant execute on function
  public.publish_story(uuid, uuid, jsonb, uuid[]),
  public.publish_post(uuid, text, jsonb, text, numeric, uuid[]),
  public.post_files_to_erase(int)
  to service_role;
