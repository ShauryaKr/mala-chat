-- Profile v2: longer bio, who can see my photo, and opening another person's profile.

-- Bio: up to 150 characters, line breaks allowed.
alter table public.profiles drop constraint profiles_bio_check;
alter table public.profiles add constraint profiles_bio_check check (bio is null or char_length(bio) <= 150);

-- Who can see my photo: 'everyone' = chat partners and people in the same user-created communities,
-- 'chats' = only people I have a one-to-one chat with.
alter table public.profile_private
  add column photo_visibility text not null default 'everyone' check (photo_visibility in ('everyone', 'chats'));

create function public.photo_visible(owner text) returns boolean
language sql stable security definer set search_path = '' as $$
  select owner = auth.uid()::text
    or exists (select 1 from public.conversations c
        where auth.uid() in (c.user_a, c.user_b) and owner in (c.user_a::text, c.user_b::text))
    or (public.shares_community_text(owner)
        and coalesce((select p.photo_visibility from public.profile_private p where p.user_id::text = owner), 'everyone') = 'everyone');
$$;
revoke execute on function public.photo_visible(text) from public, anon;
grant execute on function public.photo_visible(text) to authenticated;

drop policy "see own and chat partner photos" on storage.objects;
create policy "see allowed photos" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.photo_visible((storage.foldername(name))[1]));

-- Another person's profile, for chat partners and people in the same user-created community.
-- Neighbourhood communities are anonymous, so they never open a profile.
create function public.person_profile(p_user uuid)
returns table (id uuid, display_name text, language text, bio text, avatar_path text, conversation_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.language::text, p.bio,
         case when public.photo_visible(p.id::text) then p.avatar_path end,
         (select c.id from public.conversations c
            where c.user_a = least(auth.uid(), p.id) and c.user_b = greatest(auth.uid(), p.id))
  from public.profiles p
  where p.id = p_user
    and (p.id = auth.uid()
      or exists (select 1 from public.conversations c
           where (c.user_a = auth.uid() and c.user_b = p.id) or (c.user_b = auth.uid() and c.user_a = p.id))
      or public.shares_community(p.id));
$$;
revoke execute on function public.person_profile(uuid) from public, anon;
grant execute on function public.person_profile(uuid) to authenticated;

-- In a one-to-one chat, who the other person is (to open their profile).
create function public.chat_person(p_conversation uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when c.user_a = auth.uid() then c.user_b else c.user_a end
  from public.conversations c
  where c.id = p_conversation and c.user_a is not null and auth.uid() in (c.user_a, c.user_b);
$$;
revoke execute on function public.chat_person(uuid) from public, anon;
grant execute on function public.chat_person(uuid) to authenticated;
