-- Home with real posts: likes, comments, saves, shares, what you have already seen, and the order posts come in.
--
-- As with posts, nothing here is readable directly. The app goes through the functions below, and each of them checks
-- that the person may see the post (can_see_posts: private accounts and blocks).

alter table public.posts
  add column likes_n    int not null default 0,
  add column comments_n int not null default 0,
  add column shares_n   int not null default 0,
  add column views_n    int not null default 0;
create index on public.posts (created_at desc, id desc);

create table public.post_likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index on public.post_likes (post_id, created_at desc);
create index on public.post_likes (user_id, created_at desc);

create table public.post_saves (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index on public.post_saves (user_id, created_at desc, post_id desc);

-- One row per person, so sending the same post to ten chats counts once.
create table public.post_shares (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Who has seen what, and for how long. Used only to choose the order of posts; nobody else can see it.
create table public.post_views (
  post_id  uuid not null references public.posts(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  times    int not null default 1,
  ms       bigint not null default 0,
  first_at timestamptz not null default now(),
  last_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index on public.post_views (user_id, last_at desc);

create table public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  -- Set on a reply. Replies are one level deep: a reply to a reply belongs to the same comment.
  parent_id  uuid references public.post_comments(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index on public.post_comments (post_id, created_at desc, id desc);
create index on public.post_comments (parent_id, created_at, id);
create index on public.post_comments (author_id, created_at desc);

create table public.post_comment_likes (
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table public.post_comment_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  -- Not a link to the comment, so the report stays when the comment is deleted.
  comment_id  uuid not null,
  author_id   uuid references public.profiles(id) on delete set null,
  body        text not null,
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other')),
  note        text,
  status      text not null default 'received' check (status in ('received', 'reviewed', 'action_taken')),
  created_at  timestamptz not null default now(),
  unique (reporter_id, comment_id)
);

-- AI work is kept, so the same words are never paid for twice.
create table public.post_translations (
  post_id  uuid not null references public.posts(id) on delete cascade,
  language text not null,
  body     text not null,
  primary key (post_id, language)
);
create table public.post_comment_translations (
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  language   text not null,
  body       text not null,
  primary key (comment_id, language)
);
create table public.post_answers (
  post_id    uuid not null references public.posts(id) on delete cascade,
  what       text not null check (what in ('explain', 'check')),
  language   text not null,
  answer     jsonb not null,
  created_at timestamptz not null default now(),
  primary key (post_id, what, language)
);
create table public.post_ai_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  what    text not null check (what in ('translate', 'ask')),
  used    int not null default 0,
  primary key (user_id, day, what)
);

do $$
declare t text;
begin
  foreach t in array array['post_likes', 'post_saves', 'post_shares', 'post_views', 'post_comments', 'post_comment_likes',
    'post_comment_reports', 'post_translations', 'post_comment_translations', 'post_answers', 'post_ai_usage'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Numbers on a post -------------------------------------------------------------------------------------------------------
create function public.count_on_post() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    execute format('update public.posts set %1$I = %1$I + 1 where id = $1', tg_argv[0]) using new.post_id;
  else
    execute format('update public.posts set %1$I = greatest(%1$I - 1, 0) where id = $1', tg_argv[0]) using old.post_id;
  end if;
  return null;
end;
$$;
create trigger count_likes    after insert or delete on public.post_likes    for each row execute function public.count_on_post('likes_n');
create trigger count_comments after insert or delete on public.post_comments for each row execute function public.count_on_post('comments_n');
create trigger count_shares   after insert or delete on public.post_shares   for each row execute function public.count_on_post('shares_n');
create trigger count_views    after insert or delete on public.post_views    for each row execute function public.count_on_post('views_n');

-- A new caption needs a new translation and new answers.
create function public.forget_post_words() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.post_translations where post_id = new.id;
  delete from public.post_answers where post_id = new.id;
  return null;
end;
$$;
create trigger forget_post_words after update of caption on public.posts
  for each row when (old.caption is distinct from new.caption) execute function public.forget_post_words();

-- Languages -----------------------------------------------------------------------------------------------------------------
-- True when these two people have no language in common (main and understood ones). Only yes or no leaves the database.
create function public.no_shared_language(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a <> b and not (
    (select array_append(coalesce((select x.understood from public.profile_private x where x.user_id = a), '{}'), p.language::text) from public.profiles p where p.id = a)
    && (select array_append(coalesce((select y.understood from public.profile_private y where y.user_id = b), '{}'), q.language::text) from public.profiles q where q.id = b));
$$;

-- Posts, now with their numbers and what I did ---------------------------------------------------------------------------------
drop function public.posts_of(uuid, uuid, int);
drop function public.post_rows(uuid[]);

-- `follow` is me | yes | requested | no. `translation` is one we already have in my language.
create function public.post_rows(p_ids uuid[])
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, caption text,
               created_at timestamptz, edited_at timestamptz, media jsonb,
               likes int, comments int, shares int, liked boolean, saved boolean, follow text, foreign_words boolean, translation text)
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
           where t.post_id = p.id and t.language = me.language::text)
  from public.posts p join public.profiles a on a.id = p.author_id
  where p.id = any (p_ids) and public.can_see_posts(p.author_id)
  order by p.created_at desc, p.id desc;
$$;

create function public.posts_of(p_user uuid, p_before uuid default null, p_limit int default 30)
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, caption text,
               created_at timestamptz, edited_at timestamptz, media jsonb,
               likes int, comments int, shares int, liked boolean, saved boolean, follow text, foreign_words boolean, translation text)
language sql stable security definer set search_path = '' as $$
  select * from public.post_rows(array(
    select p.id from public.posts p
    where p.author_id = p_user and public.can_see_posts(p_user)
      and (p_before is null
        or (p.created_at, p.id) < (select b.created_at, b.id from public.posts b where b.id = p_before and b.author_id = p_user))
    order by p.created_at desc, p.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 60)));
$$;

-- Which posts come next on Home, best first. `p_skip` are the ones already on the screen.
--   1. New to me, from people I follow and myself: newest first, pushed up by likes, comments and shares, and by how
--      often I react to that person.
--   2. New to me, public posts by others: the same, with more for a language I understand and for a post that few
--      people have seen yet, so everyone's posts get a chance.
--   3. What I have already seen, newest first.
-- It looks at the 300 newest of each kind, which is plenty until there are thousands of posts a day.
create function public.home_feed(p_skip uuid[] default '{}', p_limit int default 11)
returns table (id uuid, suggested boolean, seen boolean)
language sql stable security definer set search_path = '' as $$
  with circle as (
    select auth.uid() as author
    union
    select f.followed_id from public.follows f where f.follower_id = auth.uid()
  ),
  liking as (
    select p.author_id, count(*) as n
    from (select l.post_id from public.post_likes l where l.user_id = auth.uid() and l.created_at > now() - interval '30 days'
          union all
          select c.post_id from public.post_comments c where c.author_id = auth.uid() and c.created_at > now() - interval '30 days') did
    join public.posts p on p.id = did.post_id
    group by p.author_id
  ),
  near as (
    select p.id, p.author_id, p.created_at, p.likes_n, p.comments_n, p.shares_n, p.views_n, v.post_id is not null as seen, false as suggested
    from public.posts p
    join circle c on c.author = p.author_id
    left join public.post_views v on v.post_id = p.id and v.user_id = auth.uid()
    where p.id <> all (coalesce(p_skip, '{}'))
    order by (v.post_id is not null), p.created_at desc
    limit 300
  ),
  far as (
    select p.id, p.author_id, p.created_at, p.likes_n, p.comments_n, p.shares_n, p.views_n, v.post_id is not null as seen, true as suggested
    from public.posts p
    left join public.post_views v on v.post_id = p.id and v.user_id = auth.uid()
    where p.created_at > now() - interval '60 days'
      and p.id <> all (coalesce(p_skip, '{}'))
      and not exists (select 1 from circle c where c.author = p.author_id)
      -- Never suggested: private accounts, people only found by number, and anyone I blocked or restricted.
      and not exists (select 1 from public.profile_private pp where pp.user_id = p.author_id and (pp.private_account or pp.number_only))
      and not exists (select 1 from public.restrictions r where r.restrictor_id = auth.uid() and r.restricted_id = p.author_id)
      and not public.is_blocked(auth.uid(), p.author_id)
    order by (v.post_id is not null), p.created_at desc
    limit 300
  ),
  scored as (
    select q.*,
           (1 + q.likes_n + 2 * q.comments_n + 3 * q.shares_n + 2 * least(coalesce(k.n, 0), 10))
             / power(extract(epoch from now() - q.created_at) / 3600 + 2, case when q.suggested then 0.9 else 1.3 end)
             * case when q.suggested and not public.no_shared_language(auth.uid(), q.author_id) then 1.6 else 1 end
             * case when q.suggested and q.views_n < 20 then 1.4 else 1 end as score
    from (select * from near union all select * from far) q
    left join liking k on k.author_id = q.author_id
  )
  select s.id, s.suggested, s.seen
  from scored s
  where auth.uid() is not null and public.can_see_posts(s.author_id)
  order by s.seen,
           case when s.seen then false else s.suggested end,
           case when s.seen then extract(epoch from s.created_at)::double precision else s.score::double precision end desc,
           s.id
  limit least(greatest(coalesce(p_limit, 11), 1), 40);
$$;

-- What I saved, latest first.
create function public.saved_posts(p_before uuid default null, p_limit int default 31) returns table (id uuid)
language sql stable security definer set search_path = '' as $$
  select s.post_id
  from public.post_saves s join public.posts p on p.id = s.post_id
  where s.user_id = auth.uid() and public.can_see_posts(p.author_id)
    and (p_before is null
      or (s.created_at, s.post_id) < (select b.created_at, b.post_id from public.post_saves b where b.user_id = auth.uid() and b.post_id = p_before))
  order by s.created_at desc, s.post_id desc
  limit least(greatest(coalesce(p_limit, 31), 1), 60);
$$;

-- What I can do with a post ---------------------------------------------------------------------------------------------------
create function public.may_use_post(p_post uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_author uuid;
begin
  select p.author_id into v_author from public.posts p where p.id = p_post;
  if v_author is null or not public.can_see_posts(v_author) then raise exception 'This post isn’t available.'; end if;
  return v_author;
end;
$$;

create function public.like_post(p_post uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_on then
    perform public.may_use_post(p_post);
    insert into public.post_likes (post_id, user_id) values (p_post, auth.uid()) on conflict do nothing;
  else
    delete from public.post_likes where post_id = p_post and user_id = auth.uid();
  end if;
end;
$$;

create function public.save_post(p_post uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_on then
    perform public.may_use_post(p_post);
    insert into public.post_saves (post_id, user_id) values (p_post, auth.uid()) on conflict do nothing;
  else
    delete from public.post_saves where post_id = p_post and user_id = auth.uid();
  end if;
end;
$$;

create function public.note_post_share(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.may_use_post(p_post);
  insert into public.post_shares (post_id, user_id) values (p_post, auth.uid()) on conflict do nothing;
end;
$$;

-- [{ "id": post, "ms": how long it was on the screen }], up to 50 at a time.
create function public.note_post_views(p_views jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or jsonb_typeof(p_views) <> 'array' or jsonb_array_length(p_views) > 50 then raise exception 'Not allowed'; end if;
  insert into public.post_views (post_id, user_id, ms)
  select p.id, auth.uid(), least(greatest(sum((v->>'ms')::numeric), 0), 600000)::bigint
  from jsonb_array_elements(p_views) v
  join public.posts p on p.id = (v->>'id')::uuid
  where public.can_see_posts(p.author_id)
  group by p.id
  on conflict (post_id, user_id) do update
    set times = public.post_views.times + 1, ms = public.post_views.ms + excluded.ms, last_at = now();
end;
$$;

-- Comments ---------------------------------------------------------------------------------------------------------------------
-- Comments on a post, newest first; or, with p_parent, the replies to one comment, oldest first. `p_after` is the last
-- one already shown. People blocked in either direction don't see each other's comments.
create function public.post_comment_list(p_post uuid, p_parent uuid default null, p_after uuid default null, p_limit int default 21)
returns table (id uuid, parent_id uuid, author_id uuid, name text, username text, avatar_path text, body text, created_at timestamptz,
               likes int, liked boolean, replies int, foreign_words boolean, translation text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.parent_id, c.author_id, a.display_name, a.username,
         case when public.photo_visible(a.id::text) then a.avatar_path end,
         c.body, c.created_at,
         (select count(*)::int from public.post_comment_likes l where l.comment_id = c.id),
         exists (select 1 from public.post_comment_likes l where l.comment_id = c.id and l.user_id = auth.uid()),
         (select count(*)::int from public.post_comments r where r.parent_id = c.id and not public.is_blocked(auth.uid(), r.author_id)),
         public.no_shared_language(auth.uid(), c.author_id),
         (select t.body from public.post_comment_translations t join public.profiles me on me.id = auth.uid()
           where t.comment_id = c.id and t.language = me.language::text)
  from public.post_comments c
  join public.profiles a on a.id = c.author_id
  join public.posts p on p.id = c.post_id
  left join public.post_comments z on z.id = p_after
  where c.post_id = p_post and c.parent_id is not distinct from p_parent
    and public.can_see_posts(p.author_id)
    and not public.is_blocked(auth.uid(), c.author_id)
    and (p_after is null
      or case when p_parent is null then (c.created_at, c.id) < (z.created_at, z.id) else (c.created_at, c.id) > (z.created_at, z.id) end)
  order by case when p_parent is null then c.created_at end desc, case when p_parent is null then c.id end desc, c.created_at, c.id
  limit least(greatest(coalesce(p_limit, 21), 1), 51);
$$;

create function public.add_post_comment(p_post uuid, p_text text, p_parent uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_author uuid := public.may_use_post(p_post);
  v_text   text := btrim(coalesce(p_text, ''));
  v_parent public.post_comments;
  v_id     uuid;
begin
  if v_text = '' then raise exception 'Write something first.'; end if;
  if char_length(v_text) > 1000 then raise exception 'A comment can have up to 1,000 characters.'; end if;
  if p_parent is not null then
    select * into v_parent from public.post_comments where id = p_parent and post_id = p_post;
    if not found or public.is_blocked(auth.uid(), v_parent.author_id) then raise exception 'That comment isn’t available any more.'; end if;
  end if;
  if (select count(*) from public.post_comments where author_id = auth.uid() and created_at > now() - interval '1 minute') >= 10
    or (select count(*) from public.post_comments where author_id = auth.uid() and created_at > now() - interval '1 day') >= 300 then
    raise exception 'You are commenting very fast. Wait a little.';
  end if;
  insert into public.post_comments (post_id, author_id, parent_id, body)
  values (p_post, auth.uid(), coalesce(v_parent.parent_id, v_parent.id), v_text)
  returning id into v_id;
  if v_author <> auth.uid() then perform public.ping_user(v_author); end if;
  return v_id;
end;
$$;

-- My own comment, or any comment on my post. Its replies go with it.
create function public.delete_post_comment(p_comment uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.post_comments c
  where c.id = p_comment
    and (c.author_id = auth.uid() or exists (select 1 from public.posts p where p.id = c.post_id and p.author_id = auth.uid()));
  if not found then raise exception 'That comment isn’t available any more.'; end if;
end;
$$;

create function public.like_post_comment(p_comment uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_comment public.post_comments;
begin
  if not p_on then
    delete from public.post_comment_likes where comment_id = p_comment and user_id = auth.uid();
    return;
  end if;
  select * into v_comment from public.post_comments where id = p_comment;
  if not found or public.is_blocked(auth.uid(), v_comment.author_id) then raise exception 'That comment isn’t available any more.'; end if;
  perform public.may_use_post(v_comment.post_id);
  insert into public.post_comment_likes (comment_id, user_id) values (p_comment, auth.uid()) on conflict do nothing;
end;
$$;

create function public.report_post_comment(p_comment uuid, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_comment public.post_comments;
begin
  select * into v_comment from public.post_comments where id = p_comment;
  if not found or v_comment.author_id = auth.uid() then raise exception 'You cannot report this comment.'; end if;
  perform public.may_use_post(v_comment.post_id);
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'scam', 'other') then raise exception 'Choose a reason.'; end if;
  if p_reason = 'other' and char_length(btrim(coalesce(p_note, ''))) = 0 then raise exception 'Please write what the problem is.'; end if;
  if (select count(*) from public.post_comment_reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have reported a lot today. Try again tomorrow.';
  end if;
  insert into public.post_comment_reports (reporter_id, comment_id, author_id, body, reason, note)
  values (auth.uid(), v_comment.id, v_comment.author_id, v_comment.body, p_reason, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (reporter_id, comment_id) do nothing;
end;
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
  order by created_at desc
  limit 100;
$$;

-- Notifications ----------------------------------------------------------------------------------------------------------------
-- New kinds: 'like' (one line per post: the latest person and how many others), 'comment' on my post, and 'reply' to my
-- comment on someone else's post.
drop function public.my_notifications();
create function public.my_notifications()
returns table (kind text, user_id uuid, display_name text, username text, avatar_path text,
               created_at timestamptz, i_follow boolean, is_new boolean, i_requested boolean,
               post_id uuid, others int, body text)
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
    select 'request'::text as kind, r.requester_id as who, r.created_at, null::uuid as post_id, 0 as others, null::text as body
      from public.follow_requests r where r.target_id = auth.uid()
    union all
    select 'follow', f.follower_id, f.created_at, null, 0, null
      from public.follows f where f.followed_id = auth.uid() and f.created_at > now() - interval '30 days'
    union all
    select 'accepted', a.accepter_id, a.created_at, null, 0, null
      from public.follow_accepts a
     where a.requester_id = auth.uid() and a.created_at > now() - interval '30 days'
       and exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = a.accepter_id)
    union all
    select 'like', k.user_id, k.created_at, k.post_id, k.people - 1, null from liked k where k.place = 1
    union all
    select case when p.author_id = auth.uid() then 'comment' else 'reply' end, c.author_id, c.created_at, c.post_id, 0, left(c.body, 120)
      from public.post_comments c
      join public.posts p on p.id = c.post_id
      left join public.post_comments up on up.id = c.parent_id
     where c.author_id <> auth.uid() and c.created_at > now() - interval '30 days'
       and (p.author_id = auth.uid() or (up.author_id = auth.uid() and public.can_see_posts(p.author_id)))
  )
  select i.kind, p.id, p.display_name, p.username,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         i.created_at,
         exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.followed_id = p.id),
         i.created_at > (select at from seen),
         exists (select 1 from public.follow_requests q where q.requester_id = auth.uid() and q.target_id = p.id),
         i.post_id, i.others, i.body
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
              and not public.is_blocked(auth.uid(), c.author_id));
$$;

-- AI --------------------------------------------------------------------------------------------------------------------------
-- The comments I may see out of these, for translating.
create function public.comments_by_id(p_ids uuid[]) returns table (id uuid, body text, translation text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.body,
         (select t.body from public.post_comment_translations t join public.profiles me on me.id = auth.uid()
           where t.comment_id = c.id and t.language = me.language::text)
  from public.post_comments c join public.posts p on p.id = c.post_id
  where c.id = any (p_ids) and public.can_see_posts(p.author_id) and not public.is_blocked(auth.uid(), c.author_id);
$$;

-- For the Edge Function only: takes up to p_want from today's allowance and says how many it got.
create function public.use_post_ai(p_user uuid, p_what text, p_limit int, p_want int default 1) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_day  date := (now() at time zone 'utc')::date;
  v_used int;
  v_got  int;
begin
  insert into public.post_ai_usage (user_id, day, what) values (p_user, v_day, p_what) on conflict do nothing;
  select used into v_used from public.post_ai_usage where user_id = p_user and day = v_day and what = p_what for update;
  v_got := least(greatest(p_want, 0), greatest(p_limit - v_used, 0));
  update public.post_ai_usage set used = used + v_got where user_id = p_user and day = v_day and what = p_what;
  return v_got;
end;
$$;
create function public.refund_post_ai(p_user uuid, p_what text, p_count int default 1) returns void
language sql security definer set search_path = '' as $$
  update public.post_ai_usage set used = greatest(used - p_count, 0)
  where user_id = p_user and day = (now() at time zone 'utc')::date and what = p_what;
$$;

-- Permissions -------------------------------------------------------------------------------------------------------------------
revoke execute on function public.count_on_post(), public.forget_post_words(), public.no_shared_language(uuid, uuid), public.may_use_post(uuid),
  public.post_rows(uuid[]), public.posts_of(uuid, uuid, int), public.home_feed(uuid[], int), public.saved_posts(uuid, int),
  public.like_post(uuid, boolean), public.save_post(uuid, boolean), public.note_post_share(uuid), public.note_post_views(jsonb),
  public.post_comment_list(uuid, uuid, uuid, int), public.add_post_comment(uuid, text, uuid), public.delete_post_comment(uuid),
  public.like_post_comment(uuid, boolean), public.report_post_comment(uuid, text, text), public.my_reports(), public.my_notifications(),
  public.notification_count(), public.comments_by_id(uuid[]), public.use_post_ai(uuid, text, int, int), public.refund_post_ai(uuid, text, int)
  from public, anon, authenticated;
grant execute on function
  public.post_rows(uuid[]), public.posts_of(uuid, uuid, int), public.home_feed(uuid[], int), public.saved_posts(uuid, int),
  public.like_post(uuid, boolean), public.save_post(uuid, boolean), public.note_post_share(uuid), public.note_post_views(jsonb),
  public.post_comment_list(uuid, uuid, uuid, int), public.add_post_comment(uuid, text, uuid), public.delete_post_comment(uuid),
  public.like_post_comment(uuid, boolean), public.report_post_comment(uuid, text, text), public.my_reports(), public.my_notifications(),
  public.notification_count(), public.comments_by_id(uuid[]) to authenticated;
grant execute on function public.use_post_ai(uuid, text, int, int), public.refund_post_ai(uuid, text, int) to service_role;
