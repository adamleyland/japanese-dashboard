alter table public.user_books
  add column if not exists hero_backdrop_url text,
  add column if not exists hero_logo_url text;
