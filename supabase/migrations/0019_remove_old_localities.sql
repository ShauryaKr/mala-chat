-- Removes the 6 hand-made Patna localities from the first Hyperlocal version (0016), and the
-- communities (with their messages and members) that were made from them. They have been replaced
-- by the hexagon areas of 0018. Rows without an area_cell are the old ones.
delete from public.conversations
 where locality_id in (select id from public.localities where area_cell is null);

delete from public.localities where area_cell is null;
