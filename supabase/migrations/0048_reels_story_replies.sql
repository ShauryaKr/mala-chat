-- The Reels page, and what people can do with a story: like it, reply to it and send an emoji.

-- Reels ------------------------------------------------------------------------------------------------------------------------
create index on public.posts (created_at desc, id desc) where kind = 'reel';

-- Which reels come next, best first. `p_skip` are the ones already there. Reels by people I follow (and mine) and public
-- ones by others are mixed: people I follow, languages I understand and reels few people have seen yet get more weight.
-- The ones I have already watched come last, newest first.
create function public.reels_feed(p_skip uuid[] default '{}', p_limit int default 9)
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
    where p.kind = 'reel' and p.id <> all (coalesce(p_skip, '{}'))
    order by (v.post_id is not null), p.created_at desc
    limit 300
  ),
  far as (
    select p.id, p.author_id, p.created_at, p.likes_n, p.comments_n, p.shares_n, p.views_n, v.post_id is not null as seen, true as suggested
    from public.posts p
    left join public.post_views v on v.post_id = p.id and v.user_id = auth.uid()
    where p.kind = 'reel' and p.created_at > now() - interval '90 days'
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
             / power(extract(epoch from now() - q.created_at) / 3600 + 2, 0.9)
             * case when q.suggested then 1 else 2 end
             * case when q.suggested and not public.no_shared_language(auth.uid(), q.author_id) then 1.6 else 1 end
             * case when q.suggested and q.views_n < 20 then 1.4 else 1 end as score
    from (select * from near union all select * from far) q
    left join liking k on k.author_id = q.author_id
  )
  select s.id, s.suggested, s.seen
  from scored s
  where auth.uid() is not null and public.can_see_posts(s.author_id)
  order by s.seen,
           case when s.seen then extract(epoch from s.created_at)::double precision else s.score::double precision end desc,
           s.id
  limit least(greatest(coalesce(p_limit, 9), 1), 40);
$$;

-- Likes on stories --------------------------------------------------------------------------------------------------------------
create table public.story_likes (
  story_id   uuid not null references public.stories(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);
alter table public.story_likes enable row level security;
revoke all on public.story_likes from anon, authenticated;
grant all on public.story_likes to service_role;

create function public.like_story(p_story uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if not p_on then
    delete from public.story_likes where story_id = p_story and user_id = auth.uid();
    return;
  end if;
  select s.author_id into v_author from public.stories s where s.id = p_story;
  if v_author is null or v_author = auth.uid() or not public.can_see_story(p_story) then raise exception 'This story isn’t available.'; end if;
  insert into public.story_likes (story_id, user_id) values (p_story, auth.uid()) on conflict do nothing;
  if found then perform public.ping_user(v_author); end if;
end;
$$;

-- Replies and emoji are normal messages in the chat with the person who shared it. The message remembers which story it was
-- about. Not a link to the story, so the message stays when the story is over.
alter table public.messages add column story_id uuid;

-- Sends a reply or an emoji to whoever shared the story, with the same rules as any message: a chat request if we don't
-- know each other, and "who can message me". Returns the chat.
create function public.send_story_reply(p_story uuid, p_text text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_author uuid;
  v_text   text := btrim(coalesce(p_text, ''));
  v_chat   uuid;
  v_conv   public.conversations;
begin
  select s.author_id into v_author from public.stories s where s.id = p_story;
  if v_author is null or v_author = auth.uid() or not public.can_see_story(p_story) then raise exception 'This story isn’t available.'; end if;
  if v_text = '' then raise exception 'Write something first.'; end if;
  if char_length(v_text) > 1000 then raise exception 'A reply can have up to 1,000 characters.'; end if;
  begin
    v_chat := public.start_conversation(v_author);
  exception when raise_exception then
    if sqlerrm = 'Not allowed' then raise exception 'You can’t message this person.'; end if;
    raise;
  end;
  select * into v_conv from public.conversations where id = v_chat;
  -- They asked me first: answering accepts it, as it does on their profile.
  if v_conv.status <> 'active' and v_conv.requested_by = v_author then
    perform public.respond_request(v_chat, 'accept');
  end if;
  if not public.can_send(v_chat) then raise exception 'You can send more after they accept your message request.'; end if;
  insert into public.messages (conversation_id, sender_id, kind, original_text, original_language, story_id)
  select v_chat, p.id, 'text', v_text, p.language, p_story from public.profiles p where p.id = auth.uid();
  return v_chat;
end;
$$;

-- Stories again, now with likes: whether I liked it, and for its author how many did.
drop function public.stories_of(uuid);
drop function public.story_rows(uuid[]);
create function public.story_rows(p_ids uuid[])
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, path text, thumb text,
               width int, height int, seconds numeric, fit text, background smallint, caption text, texts jsonb,
               audience text, created_at timestamptz, seen boolean, views int, foreign_words boolean, translation jsonb,
               liked boolean, likes int)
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
           where t.story_id = s.id and t.language = me.language::text),
         exists (select 1 from public.story_likes l where l.story_id = s.id and l.user_id = auth.uid()),
         case when s.author_id = auth.uid() then (select count(*)::int from public.story_likes l where l.story_id = s.id and not public.is_blocked(auth.uid(), l.user_id)) end
  from public.stories s join public.profiles a on a.id = s.author_id
  where s.id = any (p_ids) and public.can_see_story(s.id)
  order by s.created_at, s.id;
$$;

create function public.stories_of(p_user uuid)
returns table (id uuid, author_id uuid, name text, username text, avatar_path text, kind text, path text, thumb text,
               width int, height int, seconds numeric, fit text, background smallint, caption text, texts jsonb,
               audience text, created_at timestamptz, seen boolean, views int, foreign_words boolean, translation jsonb,
               liked boolean, likes int)
language sql stable security definer set search_path = '' as $$
  select * from public.story_rows(array(
    select s.id from public.stories s
    where s.author_id = p_user and s.audience <> 'sent' and s.created_at > now() - interval '24 hours'
    order by s.created_at desc limit 100));
$$;

-- Who saw my story, the ones who liked it first. Nobody else can ask.
drop function public.story_viewers(uuid);
create function public.story_viewers(p_story uuid)
returns table (user_id uuid, display_name text, username text, avatar_path text, seen_at timestamptz, liked boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, case when public.photo_visible(p.id::text) then p.avatar_path end, v.created_at, l.user_id is not null
  from public.story_views v
  join public.stories s on s.id = v.story_id and s.author_id = auth.uid()
  join public.profiles p on p.id = v.user_id
  left join public.story_likes l on l.story_id = v.story_id and l.user_id = v.user_id
  where v.story_id = p_story and not public.is_blocked(auth.uid(), p.id)
  order by l.user_id is null, v.created_at desc
  limit 500;
$$;

-- Notifications: one new kind, 'story_like'. One line per story: the latest person and how many others.
create or replace function public.my_notifications()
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
  liked_stories as (
    select l.story_id, l.user_id, l.created_at,
           row_number() over (partition by l.story_id order by l.created_at desc) as place,
           (count(*) over (partition by l.story_id))::int as people
    from public.story_likes l join public.stories s on s.id = l.story_id
    where s.author_id = auth.uid() and s.created_at > now() - interval '24 hours'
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
    union all
    select 'story_like', k.user_id, k.created_at, null, k.people - 1, null, k.story_id from liked_stories k where k.place = 1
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
            where n.user_id = auth.uid() and s.created_at > (select at from seen) and public.can_see_story(s.id))
       + (select count(distinct l.story_id)::int from public.story_likes l join public.stories s on s.id = l.story_id
            where s.author_id = auth.uid() and s.created_at > now() - interval '24 hours'
              and l.created_at > (select at from seen) and not public.is_blocked(auth.uid(), l.user_id));
$$;

-- Permissions -------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.reels_feed(uuid[], int),
  public.like_story(uuid, boolean),
  public.send_story_reply(uuid, text),
  public.story_rows(uuid[]),
  public.stories_of(uuid),
  public.story_viewers(uuid)
  from public, anon, authenticated;
grant execute on function
  public.reels_feed(uuid[], int),
  public.like_story(uuid, boolean),
  public.send_story_reply(uuid, text),
  public.story_rows(uuid[]),
  public.stories_of(uuid),
  public.story_viewers(uuid)
  to authenticated;
