-- Link previews: when a message contains a link, the sender's app attaches what the site's page says
-- (title, picture, site name). The other person sees the card without their phone visiting the site.
alter table public.messages
  add column link_preview jsonb
  check (
    link_preview is null
    or (jsonb_typeof(link_preview) = 'object' and char_length(link_preview::text) <= 2000)
  );
grant insert (link_preview) on public.messages to authenticated;
