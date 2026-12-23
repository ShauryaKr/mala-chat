-- The look each person picked in Settings > Appearance. 'system' = Dark or Light, whichever their device uses.
-- profile_private already lets people read and change only their own row.
alter table public.profile_private
  add column if not exists theme text not null default 'system'
  check (theme in ('system', 'dark', 'light', 'waves', 'beach', 'doodle', 'moon'));
