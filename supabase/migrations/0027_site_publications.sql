-- 0027: files published on the Eiden website (eiden-group.com project pages).
--
-- NOT APPLIED AUTOMATICALLY - review and apply during a maintenance window.
-- Do NOT apply against production without approval.
--
-- A member asks to publish a file into one box of one client's project page;
-- a manager or admin approves it (a manager's own request is approved at
-- once). Only approved rows are ever served publicly, through
-- /api/site/feed and /api/site/media/<id>. Removing a file from the website
-- deletes its row. Server-only access (service role) after the API's own
-- session checks - same pattern as tags and share_links.
do $$
begin
  if to_regclass('public.file_index') is null or to_regclass('public.profiles') is null then
    raise exception 'Site publications need the base schema first: public.profiles / public.file_index are missing. Run migrations 0001 ... 0026 first.';
  end if;
end $$;

create table if not exists public.site_publications (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.file_index(id) on delete cascade,
  client_slug text not null check (client_slug ~ '^[a-z0-9-]{1,60}$'),
  part text not null check (part in ('photos', 'video', 'design', 'creative')),
  caption text check (caption is null or char_length(caption) <= 140),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid references public.profiles(id) on delete set null,
  decided_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

-- One live request per file per box: asking twice is a no-op, not a duplicate.
create unique index if not exists site_publications_live_uidx
  on public.site_publications (file_id, client_slug, part)
  where status in ('pending', 'approved');
create index if not exists site_publications_feed_idx
  on public.site_publications (client_slug, status, decided_at);
create index if not exists site_publications_status_idx
  on public.site_publications (status, created_at desc);

alter table public.site_publications enable row level security;
revoke all on public.site_publications from anon, authenticated;

-- Linked folders: a manager ties a client's folder (e.g. Videos / Lunja Village)
-- to one box of that client's page. Every photo or video in it shows up on the
-- Website page as waiting; a manager still approves each file before it goes
-- live. Either a Workspace folder (folder_id) or an indexed Google folder row
-- (google_row_id, a file_index row with the folder mime).
create table if not exists public.site_folder_links (
  id uuid primary key default gen_random_uuid(),
  client_slug text not null check (client_slug ~ '^[a-z0-9-]{1,60}$'),
  part text not null check (part in ('photos', 'video', 'design', 'creative')),
  folder_id uuid references public.folders(id) on delete cascade,
  google_row_id uuid references public.file_index(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint site_folder_links_one_target check ((folder_id is null) <> (google_row_id is null))
);
create unique index if not exists site_folder_links_uidx
  on public.site_folder_links (client_slug, part, coalesce(folder_id, google_row_id));

alter table public.site_folder_links enable row level security;
revoke all on public.site_folder_links from anon, authenticated;
