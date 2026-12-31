create table if not exists public.user_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  author text not null default '',
  cover_data_url text,
  chapters jsonb not null default '[]'::jsonb,
  total_chars integer not null default 0,
  current_chapter integer not null default 0,
  current_page integer not null default 0,
  read_pages jsonb not null default '{}'::jsonb,
  words_banked integer not null default 0,
  last_read_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_books_user_last_read_idx
on public.user_books (user_id, last_read_at desc);

grant select, insert, update, delete on table public.user_books to authenticated;

alter table public.user_books enable row level security;

drop policy if exists "user_books_select_own" on public.user_books;
drop policy if exists "user_books_insert_own" on public.user_books;
drop policy if exists "user_books_update_own" on public.user_books;
drop policy if exists "user_books_delete_own" on public.user_books;

create policy "user_books_select_own"
on public.user_books
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "user_books_insert_own"
on public.user_books
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "user_books_update_own"
on public.user_books
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "user_books_delete_own"
on public.user_books
for delete
to authenticated
using ((select auth.uid()) = user_id);
