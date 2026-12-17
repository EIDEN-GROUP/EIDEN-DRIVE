-- The website boxes are photos / video / design / creative. Databases that ran
-- an early copy of 0027 refuse "photos" (site_folder_links_part_check,
-- site_publications_part_check). Re-state both checks. Safe to run twice.
alter table public.site_folder_links drop constraint if exists site_folder_links_part_check;
alter table public.site_folder_links
  add constraint site_folder_links_part_check check (part in ('photos', 'video', 'design', 'creative'));

alter table public.site_publications drop constraint if exists site_publications_part_check;
alter table public.site_publications
  add constraint site_publications_part_check check (part in ('photos', 'video', 'design', 'creative'));
